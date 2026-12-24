'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { reportClientError, setBridgeDiag } from '../shared/clientDiagnostics'
import { cyberAmberCopy } from '../site/content'
import { CommunityGallery } from './CommunityGallery'
import { OutputDock } from './OutputDock'
import { PluginGuideModal } from './PluginGuideModal'
import { fetchMediaRange, getPlayInfo, getVideoMeta, pingBridge, resolveB23 } from './engine/bridgeClient'
import { encodeClipToGif, terminateEncoder } from './engine/gifEncoder'
import {
  COMMUNITY_MAX_GIF_BYTES,
  COMPACT_SHARE_GIF_BYTES,
  LONG_CLIP_HINT_SECONDS,
  PRESETS,
  estimateEncodeLoad,
  isMobileOrSafariEnv,
  pickCompactSharePreset,
  pickSaferUploadPreset,
} from './engine/memoryGuard'
import { parseByteRange, parseSidxBox, resolveSliceByteRange } from './engine/sidxParser'
import { extractBilibiliInput, parseTimeInput } from './engine/timeFormat'
import styles from './amber.module.css'

const MAX_NON_DASH_BYTES = 50 * 1024 * 1024

function pickBestAvcVideoStream(dashVideos) {
  if (!Array.isArray(dashVideos) || !dashVideos.length) return null
  const avc = dashVideos.filter((v) => Number(v.codecid) === 7)
  const pool = avc.length ? avc : dashVideos
  const ranked = [...pool].sort((a, b) => {
    const score = (item) => {
      const w = Number(item.width) || 0
      if (w >= 960 && w <= 1920) return 3000 - Math.abs(w - 1280)
      if (w > 0 && w < 960) return 2000 + w
      return 1000 - Math.abs(w - 1920)
    }
    return score(b) - score(a)
  })
  return ranked[0]
}

export function CyberAmberApp({ locale }) {
  const copy = cyberAmberCopy[locale]
  const [bridge, setBridge] = useState({
    checked: false,
    connected: false,
    kind: null,
    version: null,
  })
  const [installOpen, setInstallOpen] = useState(false)

  const [urlInput, setUrlInput] = useState('')
  const [startInput, setStartInput] = useState('00:10')
  const [endInput, setEndInput] = useState('00:15')
  const [presetId, setPresetId] = useState('amber')
  const [videoMeta, setVideoMeta] = useState(null)
  const [selectedCid, setSelectedCid] = useState(null)

  const [busy, setBusy] = useState(false)
  const [stageText, setStageText] = useState('')
  const [progress, setProgress] = useState(0)
  const [errorText, setErrorText] = useState('')
  const [memoryPrompt, setMemoryPrompt] = useState(null)

  const [clipBuffer, setClipBuffer] = useState(null)
  const [result, setResult] = useState(null)
  const [uploadTriggerResult, setUploadTriggerResult] = useState(null)
  const [zoneSubmitContext, setZoneSubmitContext] = useState(null)
  const [openFaq, setOpenFaq] = useState(() => new Set())

  const abortRef = useRef(null)
  const fileInputRef = useRef(null)
  const resultUrlRef = useRef(null)

  const checkBridge = useCallback(async () => {
    const status = await pingBridge(1100)
    setBridgeDiag(status)
    setBridge({ checked: true, ...status })
    return status
  }, [])

  useEffect(() => {
    checkBridge()
    const params = new URLSearchParams(window.location.search)
    const zSlug = (params.get('zone') || '').trim().toLowerCase()
    const zCat = (params.get('category') || '').trim()
    const zTag = (params.get('tag') || '').trim().replace(/^#+/, '')
    if (/^[a-z0-9-]{2,32}$/.test(zSlug)) {
      setZoneSubmitContext({ zoneSlug: zSlug, category: zCat, tag: zTag })
    }
    const onFocus = () => checkBridge()
    window.addEventListener('focus', onFocus)
    return () => {
      window.removeEventListener('focus', onFocus)
      abortRef.current?.abort()
      terminateEncoder()
      if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current)
    }
  }, [checkBridge])

  const parsedStart = parseTimeInput(startInput)
  const parsedEnd = parseTimeInput(endInput)
  const clipDuration =
    parsedStart !== null && parsedEnd !== null && parsedEnd > parsedStart ? parsedEnd - parsedStart : 0

  function setNextResult(next) {
    if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current)
    const gifUrl = URL.createObjectURL(next.gifBlob)
    resultUrlRef.current = gifUrl
    setResult({ ...next, gifUrl })
  }

  function handleAbort() {
    abortRef.current?.abort()
    terminateEncoder()
    setBusy(false)
    setStageText('')
    setProgress(0)
  }

  async function runEncodePipeline({
    mediaBytes,
    trimOffsetSec,
    durationSec,
    preset,
    crop = null,
    sourceMeta,
    signal,
  }) {
    const encoded = await encodeClipToGif({
      mediaBytes,
      trimOffsetSec,
      durationSec,
      width: preset.width,
      fps: preset.fps,
      bayerScale: preset.bayerScale,
      maxColors: preset.maxColors || 256,
      crop,
      signal,
      onProgress: ({ stage, ratio }) => {
        setProgress(Math.round(ratio * 100))
        if (stage === 'wasm') setStageText(copy.stageWasm)
        else if (stage === 'palette') setStageText(copy.stagePalette)
        else if (stage === 'encode') setStageText(copy.stageEncode)
        else if (stage === 'done') setStageText(copy.stageDone)
      },
    })

    const nextResult = {
      gifBlob: encoded.gifBlob,
      posterBlob: encoded.posterBlob,
      bytes: encoded.gifBytes.byteLength,
      width: encoded.width,
      height: encoded.height,
      fps: preset.fps,
      maxColors: preset.maxColors || 256,
      bayerScale: preset.bayerScale || 3,
      preset: preset.id,
      multiThread: encoded.multiThread,
      sourceMeta,
    }
    setNextResult(nextResult)
    return nextResult
  }

  async function executeBilibiliFlow(chosenPreset, bypassMemoryGuard = false) {
    setErrorText('')
    setMemoryPrompt(null)

    const parsed = extractBilibiliInput(urlInput)
    if (!parsed) {
      setErrorText('请输入有效的 B 站视频链接、b23.tv 短链或 BV 号。')
      return
    }
    if (parsedStart === null || parsedEnd === null || parsedEnd <= parsedStart) {
      setErrorText('请填写正确的开始与结束时间。')
      return
    }

    const durationSec = parsedEnd - parsedStart
    if (!bypassMemoryGuard) {
      const load = estimateEncodeLoad({
        durationSec,
        width: chosenPreset.width,
        fps: chosenPreset.fps,
        isMobileOrSafari: isMobileOrSafariEnv(),
      })
      if (load.risk === 'high') {
        setMemoryPrompt({ load, chosenPreset })
        return
      }
    }

    const liveBridge = bridge.connected ? bridge : await checkBridge()
    if (!liveBridge.connected) {
      setInstallOpen(true)
      return
    }

    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setBusy(true)
    setProgress(4)

    try {
      setStageText(copy.stageResolving)
      let bvid = parsed.bvid
      let pageNum = parsed.page || 1

      if (parsed.kind === 'b23') {
        const resolved = await resolveB23(parsed.url, { signal: controller.signal })
        const extracted = extractBilibiliInput(resolved?.finalUrl || resolved?.bvid || '')
        if (!extracted?.bvid) throw new Error('未能从 b23.tv 短链解析出 BV 号。')
        bvid = extracted.bvid
        if (extracted.page) pageNum = extracted.page
      }

      const meta = await getVideoMeta(bvid, { signal: controller.signal })
      if (!meta.tid && !meta.tname) {
        try {
          const fb = await fetch(`/api/amber/bili-meta?bvid=${encodeURIComponent(bvid)}`, {
            signal: controller.signal,
          })
          if (fb.ok) {
            const fbData = await fb.json()
            meta.tid = Number(fbData.tid) || 0
            meta.tname = fbData.tname || ''
          }
        } catch {}
      }
      setVideoMeta(meta)
      const pages = Array.isArray(meta.pages) ? meta.pages : []
      const targetPart =
        pages.find((p) => Number(p.cid) === Number(selectedCid)) ||
        pages.find((p) => Number(p.page) === pageNum) ||
        pages[0]
      if (!targetPart?.cid) throw new Error('未能获取到该视频的分 P 编号（cid）。')
      setSelectedCid(targetPart.cid)

      const playInfo = await getPlayInfo(bvid, targetPart.cid, { signal: controller.signal })

      let mergedBytes
      let trimOffsetSec = 0
      let sliceDurationSec = durationSec
      let segmentDurationSec = durationSec

      const dashVideo = pickBestAvcVideoStream(playInfo?.dash?.video)
      if (dashVideo && dashVideo.segmentBase?.initialization && dashVideo.segmentBase?.indexRange) {
        const candidateUrls = [
          dashVideo.baseUrl || dashVideo.base_url,
          ...(Array.isArray(dashVideo.backupUrls) ? dashVideo.backupUrls : []),
        ].filter(Boolean)
        let mediaUrl = candidateUrls[0]
        const mediaToken = playInfo.mediaToken
        const initRange = parseByteRange(dashVideo.segmentBase.initialization)
        const idxRange = parseByteRange(dashVideo.segmentBase.indexRange)

        const fetchRangeWithFallback = async (start, end) => {
          let lastErr
          const ordered = [mediaUrl, ...candidateUrls.filter((u) => u !== mediaUrl)]
          for (const url of ordered) {
            try {
              const bytes = await fetchMediaRange(
                { url, start, end, mediaToken },
                { signal: controller.signal }
              )
              mediaUrl = url
              return bytes
            } catch (err) {
              if (err?.name === 'AbortError') throw err
              lastErr = err
            }
          }
          throw lastErr
        }

        setStageText(copy.stageIndex)
        setProgress(10)

        let initBytes
        let idxBytes
        if (idxRange.start === initRange.end + 1) {
          const headBytes = await fetchRangeWithFallback(initRange.start, idxRange.end)
          const initLen = initRange.end - initRange.start + 1
          initBytes = headBytes.subarray(0, initLen)
          idxBytes = headBytes.subarray(initLen)
        } else {
          ;[initBytes, idxBytes] = await Promise.all([
            fetchRangeWithFallback(initRange.start, initRange.end),
            fetchRangeWithFallback(idxRange.start, idxRange.end),
          ])
        }

        const parsedSidx = parseSidxBox(idxBytes, idxRange.end)
        const slice = resolveSliceByteRange(parsedSidx.segments, parsedStart, parsedEnd)

        setStageText(copy.stageRange)
        setProgress(14)

        const segmentBytes = await fetchRangeWithFallback(slice.byteStart, slice.byteEnd)

        mergedBytes = new Uint8Array(initBytes.byteLength + segmentBytes.byteLength)
        mergedBytes.set(initBytes, 0)
        mergedBytes.set(segmentBytes, initBytes.byteLength)

        trimOffsetSec = slice.trimOffsetSec
        sliceDurationSec = slice.clipDurationSec
        segmentDurationSec = Math.max(slice.clipDurationSec, slice.segmentEndSec - slice.segmentStartSec)
      } else if (playInfo?.durl?.length) {
        const durl = playInfo.durl[0]
        const size = Number(durl.size) || 0
        const isMp4 = /mp4/i.test(String(playInfo.format || durl.url || ''))
        if (!isMp4 || !size || size > MAX_NON_DASH_BYTES) {
          throw new Error('该早期非 DASH 视频超过 50 MB 或为 FLV 格式，暂不支持截取。')
        }
        setStageText(copy.stageRange)
        mergedBytes = await fetchMediaRange(
          { url: durl.url, start: 0, end: size - 1, mediaToken: playInfo.mediaToken },
          { signal: controller.signal }
        )
        trimOffsetSec = parsedStart
        sliceDurationSec = durationSec
        segmentDurationSec = Math.max(parsedEnd, (Number(durl.length) || 0) / 1000)
      } else {
        throw new Error('未获取到 DASH 视频轨，请确认当前浏览器已登录 B 站。')
      }

      const sourceMeta = {
        bvid,
        cid: targetPart.cid,
        page: targetPart.page || pageNum,
        title: meta.title || bvid,
        tid: Number(meta.tid) || 0,
        tname: meta.tname || '',
        startSec: parsedStart,
        endSec: parsedEnd,
      }

      setClipBuffer({
        bytes: mergedBytes,
        trimOffsetSec,
        clipDurationSec: sliceDurationSec,
        segmentDurationSec,
        sourceMeta,
      })

      await runEncodePipeline({
        mediaBytes: mergedBytes,
        trimOffsetSec,
        durationSec: sliceDurationSec,
        preset: chosenPreset,
        sourceMeta,
        signal: controller.signal,
      })
    } catch (err) {
      if (err?.name !== 'AbortError') {
        const msg = err?.message || '切片或转码失败，请重试。'
        setErrorText(msg)
        reportClientError({
          source: /ffmpeg|wasm|编码|encode|memory/i.test(msg) ? 'encode' : 'slice',
          code: err?.code || 'PIPELINE_FAILED',
          message: msg,
          stack: err?.stack || '',
          context: {
            bvid: parsed?.bvid || '',
            preset: chosenPreset?.id || '',
            stage: stageText || '',
          },
        })
      }
    } finally {
      setBusy(false)
    }
  }

  async function handleLocalFileChange(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setErrorText('')
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setBusy(true)
    setProgress(8)

    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const start = parsedStart ?? 0
      const dur = clipDuration > 0 ? clipDuration : 5
      const sourceMeta = {
        bvid: null,
        title: file.name.replace(/\.[^.]+$/, ''),
        startSec: start,
        endSec: start + dur,
      }
      setClipBuffer({
        bytes,
        trimOffsetSec: start,
        clipDurationSec: dur,
        segmentDurationSec: Math.max(start + dur + 2, 10),
        sourceMeta,
      })
      await runEncodePipeline({
        mediaBytes: bytes,
        trimOffsetSec: start,
        durationSec: dur,
        preset: PRESETS[presetId] || PRESETS.amber,
        sourceMeta,
        signal: controller.signal,
      })
    } catch (err) {
      if (err?.name !== 'AbortError') setErrorText(err?.message || '本地转码失败。')
    } finally {
      setBusy(false)
    }
  }

  async function handleReencodeInPlace({ trimOffsetSec, durationSec, crop, presetOverride }) {
    if (!clipBuffer?.bytes) return
    setErrorText('')
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setBusy(true)
    setProgress(12)
    try {
      const preset = presetOverride || PRESETS[presetId] || PRESETS.amber
      return await runEncodePipeline({
        mediaBytes: clipBuffer.bytes,
        trimOffsetSec,
        durationSec,
        preset,
        crop,
        sourceMeta: {
          ...clipBuffer.sourceMeta,
          endSec: (clipBuffer.sourceMeta?.startSec || 0) + durationSec,
        },
        signal: controller.signal,
      })
    } catch (err) {
      if (err?.name !== 'AbortError') setErrorText(err?.message || '重新压制失败。')
      return null
    } finally {
      setBusy(false)
    }
  }

  async function handleAdaptiveCompress(limitBytes) {
    if (!result || !clipBuffer?.bytes) return
    setErrorText('')
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setBusy(true)
    setProgress(10)
    try {
      let cur = result
      // Up to 2 closed-loop passes so a single click reliably converges below 8 MB (or 2 MB)
      for (let attempt = 0; attempt < 2; attempt++) {
        const nextPreset =
          limitBytes === COMMUNITY_MAX_GIF_BYTES
            ? pickSaferUploadPreset({
                currentPresetId: cur.preset,
                currentWidth: cur.width,
                currentFps: cur.fps,
                currentMaxColors: cur.maxColors || 256,
                currentBayerScale: cur.bayerScale || 3,
                currentBytes: cur.bytes,
              })
            : pickCompactSharePreset({
                currentWidth: cur.width,
                currentFps: cur.fps,
                currentMaxColors: cur.maxColors || 256,
                currentBayerScale: cur.bayerScale || 3,
                currentBytes: cur.bytes,
              })

        cur = await runEncodePipeline({
          mediaBytes: clipBuffer.bytes,
          trimOffsetSec: clipBuffer.trimOffsetSec,
          durationSec: clipBuffer.clipDurationSec,
          preset: nextPreset,
          sourceMeta: clipBuffer.sourceMeta,
          signal: controller.signal,
        })
        if (cur.bytes <= limitBytes || nextPreset.atFloor) break
      }
    } catch (err) {
      if (err?.name !== 'AbortError') setErrorText(err?.message || '重新压制失败。')
    } finally {
      setBusy(false)
    }
  }

  function handleDownload() {
    if (!result?.gifUrl) return
    const a = document.createElement('a')
    a.href = result.gifUrl
    const name = result.sourceMeta?.bvid || result.sourceMeta?.title || 'cyber-amber'
    a.download = `${name}.gif`
    a.click()
  }

  return (
    <div className={styles.root}>
      <main className={`${styles.main} wrap`}>
        <section className={styles.stage} style={{ viewTransitionName: 'cyber-amber-card' }}>
          <div className={styles.titleBlock}>
            <h1>{copy.title}</h1>
            <div className={styles.metaStrip}>
              <button
                type="button"
                className={`${styles.bridgeText} ${bridge.connected ? styles.bridgeOk : styles.bridgeWarn}`}
                onClick={() => (bridge.connected ? checkBridge() : setInstallOpen(true))}
              >
                <i aria-hidden="true" />
                <span>
                  {bridge.connected
                    ? bridge.kind === 'userscript'
                      ? copy.bridgeUserscript
                      : copy.bridgeConnected
                    : copy.bridgeAction}
                </span>
              </button>
              <span className={styles.sep} aria-hidden="true">
                /
              </span>
              <button
                type="button"
                className={styles.localLink}
                onClick={() => fileInputRef.current?.click()}
                disabled={busy}
              >
                {copy.localFileToggle}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="video/mp4,video/webm,video/quicktime"
                hidden
                onChange={handleLocalFileChange}
              />
            </div>
            {zoneSubmitContext?.zoneSlug && (
              <div className={styles.zoneContextChip}>
                <span>#{zoneSubmitContext.tag || zoneSubmitContext.zoneSlug}</span>
                <button
                  type="button"
                  aria-label="Clear zone target"
                  onClick={() => setZoneSubmitContext(null)}
                >
                  ×
                </button>
              </div>
            )}
          </div>

          <form
            className={styles.workbench}
            onSubmit={(e) => {
              e.preventDefault()
              executeBilibiliFlow(PRESETS[presetId] || PRESETS.amber, false)
            }}
          >
            <div className={styles.commandRow}>
              <input
                id="amber-url"
                type="text"
                aria-label={copy.urlLabel}
                value={urlInput}
                onChange={(e) => {
                  setUrlInput(e.target.value)
                  const info = extractBilibiliInput(e.target.value)
                  if (info?.startSec !== null && info?.startSec !== undefined) {
                    setStartInput(String(Math.floor(info.startSec)))
                    setEndInput(String(Math.floor(info.startSec + 5)))
                  }
                }}
                placeholder={copy.urlPlaceholder}
                autoComplete="off"
                spellCheck="false"
              />
              <button type="submit" className={styles.forgeButton} disabled={busy}>
                <span>{busy ? copy.ctaWorking : copy.ctaGenerate}</span>
              </button>
              {busy && (
                <button type="button" className={styles.cancelBtn} onClick={handleAbort}>
                  {copy.ctaCancel}
                </button>
              )}
            </div>

            <div className={styles.controlsRow}>
              <div className={styles.timeGroup}>
                <label className={styles.inlineField}>
                  <span>{copy.startLabel}</span>
                  <input
                    id="amber-start"
                    type="text"
                    value={startInput}
                    onChange={(e) => setStartInput(e.target.value)}
                    placeholder="00:10"
                  />
                </label>
                <span className={styles.timeDash} aria-hidden="true">
                  —
                </span>
                <label className={styles.inlineField}>
                  <span>{copy.endLabel}</span>
                  <input
                    id="amber-end"
                    type="text"
                    value={endInput}
                    onChange={(e) => setEndInput(e.target.value)}
                    placeholder="00:15"
                  />
                </label>
                {clipDuration > 0 && <span className={styles.durTag}>{clipDuration.toFixed(1)}s</span>}
              </div>

              {videoMeta?.pages?.length > 1 && (
                <select
                  id="amber-part"
                  aria-label={copy.partLabel}
                  className={styles.partSelect}
                  value={selectedCid || ''}
                  onChange={(e) => setSelectedCid(Number(e.target.value))}
                >
                  {videoMeta.pages.map((p) => (
                    <option key={p.cid} value={p.cid}>
                      P{p.page} · {p.part}
                    </option>
                  ))}
                </select>
              )}

              <div className={styles.presetSwitch} role="radiogroup" aria-label={copy.presetLabel}>
                {copy.presets.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    role="radio"
                    aria-checked={presetId === p.id}
                    className={presetId === p.id ? styles.presetActive : ''}
                    onClick={() => setPresetId(p.id)}
                    title={p.spec}
                  >
                    {p.name}
                  </button>
                ))}
              </div>
            </div>

            {clipDuration > LONG_CLIP_HINT_SECONDS && (
              <p className={styles.softHint}>{copy.longClipNotice}</p>
            )}

            {memoryPrompt && (
              <div className={styles.memoryGuard} role="alert">
                <span>
                  {copy.memoryWarnTitle}（~{memoryPrompt.load.estimatedMB} MB）
                </span>
                <div className={styles.memoryActions}>
                  <button
                    type="button"
                    className="button primary"
                    onClick={() => {
                      const safeId = memoryPrompt.load.suggestedPreset || 'meme'
                      setPresetId(safeId)
                      executeBilibiliFlow(PRESETS[safeId], true)
                    }}
                  >
                    {copy.memoryWarnDowngrade}
                  </button>
                  <button
                    type="button"
                    className="button secondary"
                    onClick={() => executeBilibiliFlow(memoryPrompt.chosenPreset, true)}
                  >
                    {copy.memoryWarnContinue}
                  </button>
                </div>
              </div>
            )}

            {errorText && (
              <p className={styles.errorBox} role="alert">
                {errorText}
              </p>
            )}

            {busy && (
              <div className={styles.progressWrap} aria-live="polite">
                <div className={styles.progressTrack}>
                  <div className={styles.progressFill} style={{ width: `${Math.max(4, progress)}%` }} />
                </div>
                <span>
                  {stageText} · {progress}%
                </span>
              </div>
            )}
          </form>
        </section>

        <OutputDock
          copy={copy}
          result={result}
          clipBuffer={clipBuffer}
          busy={busy}
          onDownload={handleDownload}
          onReencode={(opts) => handleReencodeInPlace(opts)}
          onRequestUpload={() => result && setUploadTriggerResult(result)}
          onCompressForUpload={() => handleAdaptiveCompress(COMMUNITY_MAX_GIF_BYTES)}
          onCompressCompact={() => handleAdaptiveCompress(COMPACT_SHARE_GIF_BYTES)}
        />

        <CommunityGallery
          locale={locale}
          copy={copy}
          mode="preview"
          uploadTriggerResult={uploadTriggerResult}
          defaultSubmissionContext={zoneSubmitContext}
          onClearUploadTrigger={() => setUploadTriggerResult(null)}
        />

        <section className={styles.seoFooter} aria-labelledby="amber-guide-heading">
          <div className={styles.seoGuide}>
            <div className={styles.seoIntroBlock}>
              <h2 id="amber-guide-heading" className={styles.seoTitle}>
                {copy.seoHeading}
              </h2>
              <p className={styles.seoLead}>{copy.seoIntro}</p>
            </div>
            <ol className={styles.seoCols} aria-label={copy.seoStepsHeading}>
              {copy.seoSteps.map((step, idx) => (
                <li key={step.title} className={styles.seoCol}>
                  <span className={styles.seoStepIndex} aria-hidden="true">
                    0{idx + 1}
                  </span>
                  <h3>{step.title}</h3>
                  <p>{step.desc}</p>
                </li>
              ))}
            </ol>
            <ul
              className={`${styles.seoCols} ${styles.seoFeatureCols}`}
              aria-label={copy.seoFeaturesHeading}
            >
              {copy.seoFeatures.map((feat) => (
                <li key={feat.title} className={styles.seoCol}>
                  <h3>{feat.title}</h3>
                  <p>{feat.desc}</p>
                </li>
              ))}
            </ul>
          </div>

          <div className={styles.faqCompact}>
            {copy.seoItems.map((item, idx) => {
              const isOpen = openFaq.has(idx)
              return (
                <div key={item.q} className={styles.faqItem + (isOpen ? ' ' + styles.faqOpen : '')}>
                  <button
                    type="button"
                    className={styles.faqTrigger}
                    aria-expanded={isOpen}
                    onClick={() =>
                      setOpenFaq((prev) => {
                        const next = new Set(prev)
                        if (next.has(idx)) next.delete(idx)
                        else next.add(idx)
                        return next
                      })
                    }
                  >
                    <span>{item.q}</span>
                    <svg
                      className={styles.faqPlus}
                      width="14"
                      height="14"
                      viewBox="0 0 14 14"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.4"
                      strokeLinecap="round"
                      aria-hidden="true"
                    >
                      <path d="M7 2.5v9M2.5 7h9" />
                    </svg>
                  </button>
                  <div className={styles.faqPanel}>
                    <div className={styles.faqPanelInner}>
                      <p>{item.a}</p>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
          <footer className={styles.immersiveFoot}>
            <small>{copy.footerPrivacy}</small>
            <small className={styles.footRight}>
              <span>© 2026 AliceByte</span>
            </small>
          </footer>
        </section>
      </main>

      <PluginGuideModal
        locale={locale}
        open={installOpen}
        onClose={() => setInstallOpen(false)}
        onRecheck={checkBridge}
        copy={copy}
      />
    </div>
  )
}
