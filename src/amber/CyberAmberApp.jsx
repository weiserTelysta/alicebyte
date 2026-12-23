'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { cyberAmberCopy } from '../site/content'
import { CommunityGallery } from './CommunityGallery'
import { OutputDock } from './OutputDock'
import { ParticleBackdrop } from './ParticleBackdrop'
import { PluginGuideModal } from './PluginGuideModal'
import { fetchMediaRange, getPlayInfo, getVideoMeta, pingBridge, resolveB23 } from './engine/bridgeClient'
import { encodeClipToGif, terminateEncoder } from './engine/gifEncoder'
import {
  LONG_CLIP_HINT_SECONDS,
  PRESETS,
  estimateEncodeLoad,
  isMobileOrSafariEnv,
  pickSaferUploadPreset,
} from './engine/memoryGuard'
import { parseByteRange, parseSidxBox, resolveSliceByteRange } from './engine/sidxParser'
import { extractBilibiliInput, parseTimeInput } from './engine/timeFormat'
import styles from './amber.module.css'

const MAX_NON_DASH_BYTES = 50 * 1024 * 1024

function pickBestAvcVideoStream(dashVideos) {
  if (!Array.isArray(dashVideos) || !dashVideos.length) return null
  // Prefer AVC / H.264 (codecid === 7) for fastest, lowest-RAM ffmpeg.wasm decoding.
  const avc = dashVideos.filter((v) => Number(v.codecid) === 7)
  const pool = avc.length ? avc : dashVideos
  // Prefer 720p–1080p (id 64 or 80) to keep byte range lean while sharp for GIF output.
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
  const [bridge, setBridge] = useState({ checked: false, connected: false, kind: null, version: null })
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

  const abortRef = useRef(null)
  const fileInputRef = useRef(null)
  const resultUrlRef = useRef(null)

  const checkBridge = useCallback(async () => {
    const status = await pingBridge(1100)
    setBridge({ checked: true, ...status })
    return status
  }, [])

  useEffect(() => {
    checkBridge()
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

    setNextResult({
      gifBlob: encoded.gifBlob,
      posterBlob: encoded.posterBlob,
      bytes: encoded.gifBytes.byteLength,
      width: encoded.width,
      height: encoded.height,
      fps: preset.fps,
      preset: preset.id,
      multiThread: encoded.multiThread,
      sourceMeta,
    })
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
      setErrorText('请填写正确的开始时间与结束时间（结束时间需大于开始时间）。')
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

      // Strictly select video-only DASH stream (`dash.video`); never fetch audio track for GIF.
      const dashVideo = pickBestAvcVideoStream(playInfo?.dash?.video)
      if (dashVideo && dashVideo.segmentBase?.initialization && dashVideo.segmentBase?.indexRange) {
        const mediaUrl = dashVideo.baseUrl || dashVideo.base_url
        const mediaToken = playInfo.mediaToken
        const initRange = parseByteRange(dashVideo.segmentBase.initialization)
        const idxRange = parseByteRange(dashVideo.segmentBase.indexRange)

        setStageText(copy.stageIndex)
        setProgress(10)

        // Fetch ~3KB initialization + sidx index in one contiguous Range when adjacent, else two
        let initBytes
        let idxBytes
        if (idxRange.start === initRange.end + 1) {
          const headBytes = await fetchMediaRange(
            { url: mediaUrl, start: initRange.start, end: idxRange.end, mediaToken },
            { signal: controller.signal }
          )
          const initLen = initRange.end - initRange.start + 1
          initBytes = headBytes.subarray(0, initLen)
          idxBytes = headBytes.subarray(initLen)
        } else {
          ;[initBytes, idxBytes] = await Promise.all([
            fetchMediaRange(
              { url: mediaUrl, start: initRange.start, end: initRange.end, mediaToken },
              { signal: controller.signal }
            ),
            fetchMediaRange(
              { url: mediaUrl, start: idxRange.start, end: idxRange.end, mediaToken },
              { signal: controller.signal }
            ),
          ])
        }

        const parsedSidx = parseSidxBox(idxBytes, idxRange.end)
        const slice = resolveSliceByteRange(parsedSidx.segments, parsedStart, parsedEnd)

        setStageText(copy.stageRange)
        setProgress(14)

        const segmentBytes = await fetchMediaRange(
          { url: mediaUrl, start: slice.byteStart, end: slice.byteEnd, mediaToken },
          { signal: controller.signal }
        )

        mergedBytes = new Uint8Array(initBytes.byteLength + segmentBytes.byteLength)
        mergedBytes.set(initBytes, 0)
        mergedBytes.set(segmentBytes, initBytes.byteLength)

        trimOffsetSec = slice.trimOffsetSec
        sliceDurationSec = slice.clipDurationSec
        segmentDurationSec = Math.max(slice.clipDurationSec, slice.segmentEndSec - slice.segmentStartSec)
      } else if (playInfo?.durl?.length) {
        // Explicit bounded fallback for legacy non-DASH videos
        const durl = playInfo.durl[0]
        const size = Number(durl.size) || 0
        const isMp4 = /mp4/i.test(String(playInfo.format || durl.url || ''))
        if (!isMp4 || !size || size > MAX_NON_DASH_BYTES) {
          throw new Error(
            '该早期视频仅提供非 DASH 流且体积超过 50 MB（或为 FLV 格式），为保护浏览器内存暂不支持直接截取。'
          )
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
        throw new Error('未能获取该视频的 DASH 视频轨（可能需要先在当前浏览器登录 B 站）。')
      }

      const sourceMeta = {
        bvid,
        cid: targetPart.cid,
        page: targetPart.page || pageNum,
        title: meta.title || bvid,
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
        setErrorText(err?.message || '切片或转码失败，请重试。')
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
      await runEncodePipeline({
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
      <ParticleBackdrop className={styles.backdrop} />

      <main className={`${styles.main} wrap`}>
        <section className={`${styles.hero} glass`} style={{ viewTransitionName: 'cyber-amber-card' }}>
          <span className="grain" aria-hidden="true"></span>

          <div className={styles.heroHead}>
            <span className={styles.kicker}>{copy.kicker}</span>
            <h1>{copy.title}</h1>
            <p className={styles.subtitle}>{copy.subtitle}</p>
          </div>

          <div className={styles.bridgeRow}>
            <button
              type="button"
              className={`${styles.bridgePill} ${bridge.connected ? styles.bridgeOk : styles.bridgeWarn}`}
              onClick={() => (bridge.connected ? checkBridge() : setInstallOpen(true))}
            >
              <i aria-hidden="true" />
              <span>
                {bridge.connected
                  ? bridge.kind === 'userscript'
                    ? copy.bridgeUserscript
                    : copy.bridgeConnected
                  : copy.bridgeMissing}
              </span>
              {!bridge.connected && <b>{copy.bridgeAction} →</b>}
            </button>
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

          <form
            className={styles.form}
            onSubmit={(e) => {
              e.preventDefault()
              executeBilibiliFlow(PRESETS[presetId] || PRESETS.amber, false)
            }}
          >
            <div className={styles.urlField}>
              <label htmlFor="amber-url">{copy.urlLabel}</label>
              <input
                id="amber-url"
                type="text"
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
            </div>

            {videoMeta?.pages?.length > 1 && (
              <div className={styles.partField}>
                <label htmlFor="amber-part">{copy.partLabel}</label>
                <select
                  id="amber-part"
                  value={selectedCid || ''}
                  onChange={(e) => setSelectedCid(Number(e.target.value))}
                >
                  {videoMeta.pages.map((p) => (
                    <option key={p.cid} value={p.cid}>
                      P{p.page} · {p.part}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className={styles.timeRow}>
              <div className={styles.timeField}>
                <label htmlFor="amber-start">{copy.startLabel}</label>
                <input
                  id="amber-start"
                  type="text"
                  value={startInput}
                  onChange={(e) => setStartInput(e.target.value)}
                  placeholder="00:10"
                />
              </div>
              <span className={styles.timeDash} aria-hidden="true">
                →
              </span>
              <div className={styles.timeField}>
                <label htmlFor="amber-end">{copy.endLabel}</label>
                <input
                  id="amber-end"
                  type="text"
                  value={endInput}
                  onChange={(e) => setEndInput(e.target.value)}
                  placeholder="00:15"
                />
              </div>
              <span className={styles.timeHint}>
                {clipDuration > 0 ? `${clipDuration.toFixed(1)}s` : copy.timeHint}
              </span>
            </div>

            {clipDuration > LONG_CLIP_HINT_SECONDS && (
              <p className={styles.softHint}>{copy.longClipNotice}</p>
            )}

            <div className={styles.presetBlock}>
              <span className={styles.fieldCaption}>{copy.presetLabel}</span>
              <div className={styles.presetGrid} role="radiogroup" aria-label={copy.presetLabel}>
                {copy.presets.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    role="radio"
                    aria-checked={presetId === p.id}
                    className={`${styles.presetCard} ${presetId === p.id ? styles.presetActive : ''}`}
                    onClick={() => setPresetId(p.id)}
                  >
                    <strong>{p.name}</strong>
                    <code>{p.spec}</code>
                    <small>{p.desc}</small>
                  </button>
                ))}
              </div>
            </div>

            {memoryPrompt && (
              <div className={styles.memoryGuard} role="alert">
                <div>
                  <strong>{copy.memoryWarnTitle}</strong>
                  <p>
                    预计峰值内存约 {memoryPrompt.load.estimatedMB} MB（共 {memoryPrompt.load.totalFrames}{' '}
                    帧）。建议降档以避免移动端或浏览器标签页崩溃。
                  </p>
                </div>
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

            <div className={styles.ctaRow}>
              <button type="submit" className={styles.forgeButton} disabled={busy}>
                <span>{busy ? copy.ctaWorking : copy.ctaGenerate}</span>
                {!busy && (
                  <svg className="icon" aria-hidden="true">
                    <use href="#arrow" />
                  </svg>
                )}
              </button>
              {busy && (
                <button type="button" className="button secondary" onClick={handleAbort}>
                  {copy.ctaCancel}
                </button>
              )}
            </div>

            {busy && (
              <div className={styles.progressWrap} aria-live="polite">
                <div className={styles.progressTrack}>
                  <div className={styles.progressFill} style={{ width: `${Math.max(4, progress)}%` }} />
                </div>
                <span>
                  {stageText} ({progress}%)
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
          onCompressForUpload={() => {
            if (!result || !clipBuffer) return
            const safer = pickSaferUploadPreset(result.preset, result.bytes)
            handleReencodeInPlace({
              trimOffsetSec: clipBuffer.trimOffsetSec,
              durationSec: clipBuffer.clipDurationSec,
              presetOverride: safer,
            })
          }}
        />

        <CommunityGallery
          copy={copy}
          uploadTriggerResult={uploadTriggerResult}
          onClearUploadTrigger={() => setUploadTriggerResult(null)}
        />

        <section className={`${styles.seoGuide} glass`} aria-labelledby="seo-guide-heading">
          <h2 id="seo-guide-heading">{copy.seoHeading}</h2>
          <dl className={styles.faqList}>
            {copy.seoItems.map((item) => (
              <div key={item.q}>
                <dt>{item.q}</dt>
                <dd>{item.a}</dd>
              </div>
            ))}
          </dl>
          <footer className={styles.immersiveFoot}>
            <small>{copy.footerPrivacy}</small>
            <small>© 2026 AliceByte</small>
          </footer>
        </section>
      </main>

      <PluginGuideModal
        open={installOpen}
        onClose={() => setInstallOpen(false)}
        onRecheck={checkBridge}
        copy={copy}
      />
    </div>
  )
}
