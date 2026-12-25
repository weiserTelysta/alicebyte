'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { reportClientError, setBridgeDiag } from '../shared/clientDiagnostics'
import { cyberAmberCopy } from '../site/content'
import { AnnouncementBar } from './AnnouncementBar'
import { CommunityGallery } from './CommunityGallery'
import { OutputDock } from './OutputDock'
import { PluginGuideModal } from './PluginGuideModal'
import { SegmentedTimeInput } from './SegmentedTimeInput'
import { fetchMediaRange, getPlayInfo, getVideoMeta, pingBridge, resolveB23 } from './engine/bridgeClient'
import {
  assembleDashClip,
  isDashSessionReusable,
  planMissingSegmentSpans,
  storeFetchedSpan,
} from './engine/dashCache'
import {
  encodeClipToGif,
  exportAnimatedClip,
  exportOriginalMp4Clip,
  probeMediaDuration,
  terminateEncoder,
} from './engine/gifEncoder'
import {
  LARGE_FILE_HINT_BYTES,
  LOCAL_VIDEO_ACCEPT,
  classifyEncodeError,
  formatMediaError,
  inspectLocalFileHeader,
  reconcileClipRange,
} from './engine/mediaInspector'
import {
  COMMUNITY_MAX_GIF_BYTES,
  COMPACT_SHARE_GIF_BYTES,
  LONG_CLIP_HINT_SECONDS,
  PRESETS,
  WECHAT_EMOJI_GIF_BYTES,
  estimateEncodeLoad,
  isInAppBrowserEnv,
  isMobileDeviceEnv,
  isMobileOrSafariEnv,
  pickCompactSharePreset,
  pickSaferUploadPreset,
  pickWechatEmojiPreset,
} from './engine/memoryGuard'
import { parseByteRange, parseSidxBox, resolveSliceByteRange } from './engine/sidxParser'
import { extractBilibiliInput, formatBytes, formatSeconds } from './engine/timeFormat'
import styles from './amber.module.css'

const MAX_NON_DASH_BYTES = 50 * 1024 * 1024
const CUSTOM_WIDTHS = [360, 480, 640, 720, 960]
const CUSTOM_FPS = [8, 10, 12, 15, 20, 24]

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

async function probeNativeVideoInfo(file) {
  if (typeof document === 'undefined') return { durationSec: null, aspectRatio: 16 / 9 }
  const url = URL.createObjectURL(file)
  try {
    return await new Promise((resolve) => {
      const video = document.createElement('video')
      video.preload = 'metadata'
      video.muted = true
      let settled = false
      const done = (val) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        video.removeAttribute('src')
        try {
          video.load()
        } catch {}
        resolve(val)
      }
      const timer = setTimeout(() => done({ durationSec: null, aspectRatio: 16 / 9 }), 2200)
      video.onloadedmetadata = () => {
        const d = Number(video.duration)
        const vw = Number(video.videoWidth) || 0
        const vh = Number(video.videoHeight) || 0
        const durationSec = Number.isFinite(d) && d > 0 && d < 86400 * 7 ? d : null
        // Because gifEncoder caps the long edge to `width`, effective output aspect ratio >= 1 (normalized)
        const aspectRatio = vw > 0 && vh > 0 ? Math.max(vw, vh) / Math.min(vw, vh) : 16 / 9
        done({ durationSec, aspectRatio })
      }
      video.onerror = () => done({ durationSec: null, aspectRatio: 16 / 9 })
      video.src = url
    })
  } finally {
    URL.revokeObjectURL(url)
  }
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
  const [startSec, setStartSec] = useState(10)
  const [endSec, setEndSec] = useState(15)
  const userEditedTimeRef = useRef(false)
  const [presetId, setPresetId] = useState('amber')
  const userPickedPresetRef = useRef(false)
  const [customWidth, setCustomWidth] = useState(640)
  const [customFps, setCustomFps] = useState(15)
  const [customOpen, setCustomOpen] = useState(false)
  const customWrapRef = useRef(null)

  const [isMobileUi, setIsMobileUi] = useState(false)
  const [inAppBrowser, setInAppBrowser] = useState(false)
  const [mobileBiliMode, setMobileBiliMode] = useState(false)

  const [localSource, setLocalSource] = useState(null)
  const [dragActive, setDragActive] = useState(false)
  const dragDepthRef = useRef(0)

  const [videoMeta, setVideoMeta] = useState(null)
  const [selectedCid, setSelectedCid] = useState(null)

  const [busy, setBusy] = useState(false)
  const [exportBusyFormat, setExportBusyFormat] = useState('')
  const [stageText, setStageText] = useState('')
  const [progress, setProgress] = useState(0)
  const [softNotice, setSoftNotice] = useState('')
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
  const dashSessionRef = useRef(null)

  const activePreset =
    presetId === 'custom'
      ? {
          id: 'custom',
          width: customWidth,
          fps: customFps,
          bayerScale: customFps >= 20 ? 2 : 3,
          maxColors: 256,
        }
      : PRESETS[presetId] || PRESETS.amber

  const checkBridge = useCallback(async () => {
    const status = await pingBridge(1100)
    setBridgeDiag(status)
    setBridge({ checked: true, ...status })
    return status
  }, [])

  useEffect(() => {
    const mobile = isMobileDeviceEnv()
    setIsMobileUi(mobile)
    setInAppBrowser(isInAppBrowserEnv())
    try {
      const saved = sessionStorage.getItem('amber_draft_v1')
      if (saved) {
        sessionStorage.removeItem('amber_draft_v1')
        const d = JSON.parse(saved)
        if (typeof d.urlInput === 'string' && d.urlInput) setUrlInput(d.urlInput)
        if (Number.isFinite(d.startSec)) {
          setStartSec(d.startSec)
          userEditedTimeRef.current = true
        }
        if (Number.isFinite(d.endSec)) {
          setEndSec(d.endSec)
          userEditedTimeRef.current = true
        }
        if (typeof d.presetId === 'string' && d.presetId) {
          setPresetId(d.presetId)
          userPickedPresetRef.current = true
        }
      }
    } catch {}
    if (mobile && !userPickedPresetRef.current) {
      setPresetId('meme')
    }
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

  useEffect(() => {
    if (!customOpen) return
    const onDocClick = (e) => {
      if (!customWrapRef.current?.contains(e.target)) setCustomOpen(false)
    }
    const onKey = (e) => {
      if (e.key === 'Escape') setCustomOpen(false)
    }
    document.addEventListener('click', onDocClick)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('click', onDocClick)
      document.removeEventListener('keydown', onKey)
    }
  }, [customOpen])

  const clipDuration = endSec > startSec ? endSec - startSec : 0

  function setNextResult(next) {
    if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current)
    const gifUrl = URL.createObjectURL(next.gifBlob)
    resultUrlRef.current = gifUrl
    setResult({ ...next, gifUrl })
  }

  const anyBusy = busy || Boolean(exportBusyFormat)

  function handleAbort() {
    abortRef.current?.abort()
    terminateEncoder()
    setBusy(false)
    setExportBusyFormat('')
    setStageText('')
    setProgress(0)
  }

  async function runEncodePipeline({
    mediaBytes = null,
    mediaFile = null,
    inputExt = 'mp4',
    trimOffsetSec,
    durationSec,
    preset,
    crop = null,
    sourceMeta,
    signal,
  }) {
    const encoded = await encodeClipToGif({
      mediaBytes,
      mediaFile,
      inputExt,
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

  async function executeLocalFlow(source, chosenPreset, bypassMemoryGuard = false, explicitRange = null) {
    if (!source?.file) {
      setBusy(false)
      return
    }
    setErrorText('')
    setMemoryPrompt(null)

    const reqStart = explicitRange ? explicitRange.startSec : startSec
    const reqEnd = explicitRange ? explicitRange.endSec : endSec
    if (!(reqEnd > reqStart)) {
      setBusy(false)
      setErrorText(copy.invalidTimeRange || '请填写正确的开始与结束时间。')
      return
    }

    const reconciled = reconcileClipRange({
      startSec: reqStart,
      endSec: reqEnd,
      mediaDurationSec: source.durationSec,
      userEditedTime: explicitRange ? false : userEditedTimeRef.current,
    })
    if (!reconciled.ok) {
      setBusy(false)
      setErrorText(formatMediaError(reconciled.errorCode, locale, reconciled))
      return
    }

    const finalStart = reconciled.startSec
    const finalEnd = reconciled.endSec
    const durationSec = finalEnd - finalStart

    if (reconciled.adjusted) {
      setStartSec(finalStart)
      setEndSec(finalEnd)
      if (reconciled.reason === 'SHORT_VIDEO_CLAMPED' || reconciled.reason === 'END_CLAMPED') {
        setSoftNotice(
          copy.shortClipClamped
            ? copy.shortClipClamped(
                formatSeconds(finalStart),
                formatSeconds(finalEnd),
                formatSeconds(reconciled.mediaDurationSec)
              )
            : `已自动将时间段校准为 ${formatSeconds(finalStart)} — ${formatSeconds(finalEnd)}（视频总长 ${formatSeconds(reconciled.mediaDurationSec)}）。`
        )
      }
    } else if (source.size >= LARGE_FILE_HINT_BYTES) {
      setSoftNotice(
        copy.largeLocalHint || '已启用零拷贝流式直读，大体积或高码率视频首次寻址可能需要数秒，请稍候。'
      )
    }

    if (!bypassMemoryGuard) {
      const load = estimateEncodeLoad({
        durationSec,
        width: chosenPreset.width,
        fps: chosenPreset.fps,
        aspectRatio: source.aspectRatio || 16 / 9,
        isMobileOrSafari: isMobileOrSafariEnv(),
      })
      if (load.risk === 'high') {
        setBusy(false)
        setMemoryPrompt({ load, chosenPreset, mode: 'local', localSource: source })
        return
      }
    }

    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setBusy(true)
    setProgress(8)

    try {
      const sourceMeta = {
        bvid: null,
        title: source.name.replace(/\.[^.]+$/, ''),
        startSec: finalStart,
        endSec: finalEnd,
      }
      setClipBuffer({
        file: source.file,
        bytes: null,
        inputExt: source.ext,
        mimeType: source.detectedMime,
        previewKind: source.tier === 'gif' ? 'gif' : 'video',
        trimOffsetSec: finalStart,
        clipDurationSec: durationSec,
        segmentDurationSec: source.durationSec || Math.max(finalEnd + 2, 10),
        sourceMeta,
      })
      await runEncodePipeline({
        mediaFile: source.file,
        inputExt: source.ext,
        trimOffsetSec: finalStart,
        durationSec,
        preset: chosenPreset,
        sourceMeta,
        signal: controller.signal,
      })
    } catch (err) {
      const classified = classifyEncodeError(err, err?.stderrLines)
      if (classified.code !== 'ABORTED') {
        setErrorText(
          formatMediaError(classified.code, locale, {
            startSec: finalStart,
            mediaDurationSec: source.durationSec,
          })
        )
        reportClientError({
          code: `LOCAL_${classified.code}`,
          message: err?.message || classified.code,
          stack: err?.stack,
          context: {
            ext: source.ext,
            tier: source.tier,
            preset: chosenPreset?.id || '',
          },
        })
      }
    } finally {
      if (abortRef.current === controller) setBusy(false)
    }
  }

  async function handleLocalFileSelected(file) {
    if (!file) return
    setErrorText('')
    setSoftNotice('')
    setMemoryPrompt(null)

    try {
      const headerBuf = await file.slice(0, 64).arrayBuffer()
      const inspected = inspectLocalFileHeader(new Uint8Array(headerBuf), file.name, file.size, file.type)
      if (!inspected.ok) {
        setErrorText(formatMediaError(inspected.errorCode, locale))
        return
      }

      abortRef.current?.abort()
      const probeController = new AbortController()
      abortRef.current = probeController
      setBusy(true)
      setProgress(4)
      setStageText(copy.stageProbing || copy.stageWasm)

      let durationSec = null
      let aspectRatio = 16 / 9
      if (inspected.tier === 'native') {
        const info = await probeNativeVideoInfo(file)
        durationSec = info.durationSec
        aspectRatio = info.aspectRatio
      }
      if (probeController.signal.aborted) {
        if (abortRef.current === probeController) setBusy(false)
        return
      }
      if (!durationSec) {
        durationSec = await probeMediaDuration(file, inspected.ext, probeController.signal)
      }
      if (probeController.signal.aborted) {
        if (abortRef.current === probeController) setBusy(false)
        return
      }

      const nextSource = {
        file,
        name: file.name,
        size: file.size,
        ext: inspected.ext,
        tier: inspected.tier,
        detectedMime: inspected.detectedMime,
        durationSec,
        aspectRatio,
      }
      setLocalSource(nextSource)
      setUrlInput('')
      setVideoMeta(null)
      setSelectedCid(null)
      dashSessionRef.current = null

      await executeLocalFlow(nextSource, activePreset, false)
    } catch (err) {
      if (abortRef.current?.signal?.aborted !== true) setBusy(false)
      const classified = classifyEncodeError(err, err?.stderrLines)
      if (classified.code !== 'ABORTED') {
        setErrorText(formatMediaError(classified.code, locale))
      }
    }
  }

  function handleLocalFileChange(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (file) handleLocalFileSelected(file)
  }

  async function executeBilibiliFlow(chosenPreset, bypassMemoryGuard = false) {
    setErrorText('')
    setSoftNotice('')
    setMemoryPrompt(null)

    const parsed = extractBilibiliInput(urlInput)
    if (!parsed) {
      setErrorText(copy.invalidUrlError || '请输入有效的 B 站视频链接、b23.tv 短链或 BV 号。')
      return
    }
    if (!(endSec > startSec)) {
      setErrorText(copy.invalidTimeRange || '请填写正确的开始与结束时间。')
      return
    }

    const durationSec = endSec - startSec
    if (!bypassMemoryGuard) {
      const load = estimateEncodeLoad({
        durationSec,
        width: chosenPreset.width,
        fps: chosenPreset.fps,
        isMobileOrSafari: isMobileOrSafariEnv(),
      })
      if (load.risk === 'high') {
        setMemoryPrompt({ load, chosenPreset, mode: 'bilibili' })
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
    setExportBusyFormat('')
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

      // Check reusable DASH session for the exact same (bvid, cid) before calling network APIs
      const prevSession = dashSessionRef.current
      const prevMeta = prevSession?.bvid === bvid ? prevSession.meta : null
      const explicitPage = parsed.page || null
      const prevChosenPage =
        (explicitPage ? prevMeta?.pages?.find((p) => p.page === explicitPage) : null) ||
        prevMeta?.pages?.find((p) => p.cid === selectedCid) ||
        prevMeta?.pages?.find((p) => p.page === pageNum) ||
        prevMeta?.pages?.[0]
      const targetCidHint = prevChosenPage?.cid || prevMeta?.cid || null
      let session =
        targetCidHint && isDashSessionReusable(prevSession, bvid, targetCidHint) ? prevSession : null

      let meta
      let cid
      let actualPage
      let resolvedTid = 0
      let resolvedTname = ''
      let resolvedTidV2 = 0
      let resolvedTnameV2 = ''
      let resolvedCategory = ''
      let clipBytes
      let trimOffsetSec = 0
      let sliceDurationSec = durationSec
      let segmentDurationSec = durationSec

      const loadFreshDashSession = async () => {
        setStageText(copy.stageResolving)
        setProgress(5)
        const freshMeta = await getVideoMeta(bvid, { signal: controller.signal })
        setVideoMeta(freshMeta)
        const chosenPage =
          (explicitPage ? freshMeta.pages?.find((p) => p.page === explicitPage) : null) ||
          freshMeta.pages?.find((p) => p.cid === selectedCid) ||
          freshMeta.pages?.find((p) => p.page === pageNum) ||
          freshMeta.pages?.[0]
        const freshCid = chosenPage?.cid || freshMeta.cid
        const freshPage = chosenPage?.page || 1
        setSelectedCid(freshCid)

        let tid = Number(freshMeta.tid) || 0
        let tname = String(freshMeta.tname || '')
        let tidV2 = Number(freshMeta.tidV2 ?? freshMeta.tid_v2) || 0
        let tnameV2 = String(freshMeta.tnameV2 ?? freshMeta.tname_v2 ?? '')
        let fallbackCat = ''
        if (!tid && !tidV2 && !tname && !tnameV2) {
          try {
            const r = await fetch(`/api/amber/bili-meta?bvid=${encodeURIComponent(bvid)}`, {
              signal: controller.signal,
            })
            if (r.ok) {
              const bm = await r.json()
              tid = Number(bm?.tid) || 0
              tname = String(bm?.tname || '')
              tidV2 = Number(bm?.tidV2 ?? bm?.tid_v2) || 0
              tnameV2 = String(bm?.tnameV2 ?? bm?.tname_v2 ?? '')
              fallbackCat = String(bm?.category || '')
            }
          } catch {}
        }

        const playInfo = await getPlayInfo(bvid, freshCid, { signal: controller.signal })
        const dashVideo = pickBestAvcVideoStream(playInfo?.dash?.video)
        if (dashVideo && dashVideo.segmentBase?.initialization && dashVideo.segmentBase?.indexRange) {
          const candidateUrls = [
            dashVideo.baseUrl || dashVideo.base_url,
            ...(Array.isArray(dashVideo.backupUrls) ? dashVideo.backupUrls : []),
          ].filter(Boolean)
          if (!candidateUrls.length) {
            throw new Error('未能获取该视频的 DASH 分段地址，请稍后重试。')
          }
          const mediaToken = playInfo.mediaToken
          const initRange = parseByteRange(dashVideo.segmentBase.initialization)
          const idxRange = parseByteRange(dashVideo.segmentBase.indexRange)
          let activeUrl = candidateUrls[0]

          const fetchRange = async (start, end) => {
            let lastErr
            const ordered = [activeUrl, ...candidateUrls.filter((u) => u !== activeUrl)]
            for (const url of ordered) {
              try {
                const bytes = await fetchMediaRange(
                  { url, start, end, mediaToken },
                  { signal: controller.signal }
                )
                activeUrl = url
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
            const headBytes = await fetchRange(initRange.start, idxRange.end)
            const initLen = initRange.end - initRange.start + 1
            initBytes = headBytes.subarray(0, initLen)
            idxBytes = headBytes.subarray(initLen)
          } else {
            ;[initBytes, idxBytes] = await Promise.all([
              fetchRange(initRange.start, initRange.end),
              fetchRange(idxRange.start, idxRange.end),
            ])
          }
          const parsedSidx = parseSidxBox(idxBytes, idxRange.end)
          const nextSession = {
            bvid,
            cid: freshCid,
            actualPage: freshPage,
            meta: freshMeta,
            resolvedTid: tid,
            resolvedTname: tname,
            resolvedTidV2: tidV2,
            resolvedTnameV2: tnameV2,
            resolvedCategory: fallbackCat,
            candidateUrls,
            activeUrl,
            mediaToken,
            initBytes: initBytes.slice(),
            parsedSidx,
            segments: new Map(),
            createdAt: Date.now(),
          }
          return { kind: 'dash', session: nextSession }
        }

        // Legacy non-DASH MP4 fallback
        dashSessionRef.current = null
        return {
          kind: 'durl',
          meta: freshMeta,
          cid: freshCid,
          actualPage: freshPage,
          playInfo,
          resolvedTid: tid,
          resolvedTname: tname,
          resolvedTidV2: tidV2,
          resolvedTnameV2: tnameV2,
          resolvedCategory: fallbackCat,
        }
      }

      const fetchDashSliceFromSession = async (activeSession) => {
        const slice = resolveSliceByteRange(activeSession.parsedSidx.segments, startSec, endSec)
        const missingSpans = planMissingSegmentSpans(
          activeSession.parsedSidx.segments,
          slice.firstIndex,
          slice.lastIndex,
          activeSession.segments
        )

        if (missingSpans.length === 0) {
          setStageText(copy.stageCacheHit || '复用本地分片，跳过重拉…')
          setProgress(18)
        } else {
          const hadAnyHit =
            missingSpans.reduce((sum, s) => sum + (s.lastIndex - s.firstIndex + 1), 0) <
            slice.segmentCount
          setStageText(hadAnyHit ? copy.stageCachePartial || '增量拉取新增片段…' : copy.stageRange)
          setProgress(16)
          for (const span of missingSpans) {
            let lastErr
            const ordered = [
              activeSession.activeUrl,
              ...activeSession.candidateUrls.filter((u) => u !== activeSession.activeUrl),
            ]
            let spanBytes = null
            for (const url of ordered) {
              try {
                spanBytes = await fetchMediaRange(
                  {
                    url,
                    start: span.byteStart,
                    end: span.byteEnd,
                    mediaToken: activeSession.mediaToken,
                  },
                  { signal: controller.signal }
                )
                activeSession.activeUrl = url
                break
              } catch (err) {
                if (err?.name === 'AbortError') throw err
                lastErr = err
              }
            }
            if (!spanBytes) throw lastErr
            storeFetchedSpan(activeSession.parsedSidx.segments, span, spanBytes, activeSession.segments, {
              anchorStart: slice.firstIndex,
              anchorEnd: slice.lastIndex,
            })
          }
        }

        return {
          clipBytes: assembleDashClip(
            activeSession.initBytes,
            slice.firstIndex,
            slice.lastIndex,
            activeSession.segments
          ),
          trimOffsetSec: slice.trimOffsetSec,
          sliceDurationSec: slice.clipDurationSec,
          segmentDurationSec: Math.max(
            slice.clipDurationSec,
            slice.segmentEndSec - slice.segmentStartSec
          ),
        }
      }

      if (session) {
        try {
          const assembled = await fetchDashSliceFromSession(session)
          meta = session.meta
          cid = session.cid
          actualPage = session.actualPage
          resolvedTid = session.resolvedTid
          resolvedTname = session.resolvedTname
          resolvedTidV2 = session.resolvedTidV2
          resolvedTnameV2 = session.resolvedTnameV2
          resolvedCategory = session.resolvedCategory
          clipBytes = assembled.clipBytes
          trimOffsetSec = assembled.trimOffsetSec
          sliceDurationSec = assembled.sliceDurationSec
          segmentDurationSec = assembled.segmentDurationSec
        } catch (cacheErr) {
          if (cacheErr?.name === 'AbortError') throw cacheErr
          // CDN signed URL or bridge mediaToken expired -> transparently rebuild session
          dashSessionRef.current = null
          session = null
        }
      }

      if (!session) {
        const fresh = await loadFreshDashSession()
        if (fresh.kind === 'dash') {
          const activeSession = fresh.session
          const assembled = await fetchDashSliceFromSession(activeSession)
          dashSessionRef.current = activeSession
          meta = activeSession.meta
          cid = activeSession.cid
          actualPage = activeSession.actualPage
          resolvedTid = activeSession.resolvedTid
          resolvedTname = activeSession.resolvedTname
          resolvedTidV2 = activeSession.resolvedTidV2
          resolvedTnameV2 = activeSession.resolvedTnameV2
          resolvedCategory = activeSession.resolvedCategory
          clipBytes = assembled.clipBytes
          trimOffsetSec = assembled.trimOffsetSec
          sliceDurationSec = assembled.sliceDurationSec
          segmentDurationSec = assembled.segmentDurationSec
        } else if (fresh.playInfo?.durl?.length) {
          meta = fresh.meta
          cid = fresh.cid
          actualPage = fresh.actualPage
          resolvedTid = fresh.resolvedTid
          resolvedTname = fresh.resolvedTname
          resolvedTidV2 = fresh.resolvedTidV2
          resolvedTnameV2 = fresh.resolvedTnameV2
          resolvedCategory = fresh.resolvedCategory
          const first = fresh.playInfo.durl[0]
          const size = Number(first?.size) || 0
          const isMp4 = /mp4/i.test(String(fresh.playInfo.format || first?.url || ''))
          if (!first?.url || !isMp4 || !size || size > MAX_NON_DASH_BYTES) {
            throw new Error('该老旧非 DASH 视频超过 50 MB 或非 MP4 格式，暂不支持按秒精准切片。')
          }
          setStageText(copy.stageRange)
          setProgress(16)
          clipBytes = await fetchMediaRange(
            { url: first.url, start: 0, end: size - 1, mediaToken: fresh.playInfo.mediaToken },
            { signal: controller.signal }
          )
          trimOffsetSec = startSec
          sliceDurationSec = durationSec
          segmentDurationSec = Math.max(endSec, (Number(first.length) || 0) / 1000)
        } else {
          throw new Error('未获取到 DASH 视频轨，请确认当前浏览器已登录 B 站。')
        }
      }

      const sourceMeta = {
        bvid,
        cid,
        page: actualPage,
        title: meta.title || bvid,
        tid: resolvedTid,
        tname: resolvedTname,
        tidV2: resolvedTidV2,
        tnameV2: resolvedTnameV2,
        fallbackCategory: resolvedCategory,
        startSec,
        endSec: startSec + sliceDurationSec,
      }
      setClipBuffer({
        file: null,
        bytes: clipBytes,
        inputExt: 'mp4',
        mimeType: 'video/mp4',
        previewKind: 'video',
        trimOffsetSec,
        clipDurationSec: sliceDurationSec,
        segmentDurationSec,
        crop: null,
        sourceMeta,
      })

      await runEncodePipeline({
        mediaBytes: clipBytes,
        inputExt: 'mp4',
        trimOffsetSec,
        durationSec: sliceDurationSec,
        preset: chosenPreset,
        sourceMeta,
        signal: controller.signal,
      })
    } catch (err) {
      const classified = classifyEncodeError(err, err?.stderrLines)
      if (classified.code !== 'ABORTED') {
        const msg =
          err?.stderrLines?.length > 0
            ? formatMediaError(classified.code, locale, { startSec })
            : err?.message || formatMediaError(classified.code, locale)
        setErrorText(msg)
        reportClientError({
          code: err?.code || classified.code || 'BILI_FLOW_FAILED',
          message: err?.message || 'Bilibili flow failed',
          stack: err?.stack,
          context: {
            bvid: parsed?.bvid || '',
            preset: chosenPreset?.id || '',
            stage: stageText || '',
          },
        })
      }
    } finally {
      if (abortRef.current === controller) setBusy(false)
    }
  }

  async function handleReencodeInPlace({ trimOffsetSec, durationSec, crop, presetOverride }) {
    if (!clipBuffer?.bytes && !clipBuffer?.file) return
    setErrorText('')
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setExportBusyFormat('')
    setBusy(true)
    setProgress(12)
    try {
      const preset = presetOverride || activePreset
      const trimDelta = trimOffsetSec - (clipBuffer.trimOffsetSec || 0)
      const nextStartSec = clipBuffer.file
        ? trimOffsetSec
        : Math.max(0, (clipBuffer.sourceMeta?.startSec || 0) + trimDelta)
      const nextSourceMeta = {
        ...clipBuffer.sourceMeta,
        startSec: nextStartSec,
        endSec: nextStartSec + durationSec,
      }
      const nextResult = await runEncodePipeline({
        mediaBytes: clipBuffer.bytes,
        mediaFile: clipBuffer.file,
        inputExt: clipBuffer.inputExt || 'mp4',
        trimOffsetSec,
        durationSec,
        preset,
        crop,
        sourceMeta: nextSourceMeta,
        signal: controller.signal,
      })
      setClipBuffer((prev) =>
        prev
          ? {
              ...prev,
              trimOffsetSec,
              clipDurationSec: durationSec,
              crop: crop || null,
              sourceMeta: nextSourceMeta,
            }
          : prev
      )
      return nextResult
    } catch (err) {
      const classified = classifyEncodeError(err, err?.stderrLines)
      if (classified.code !== 'ABORTED') {
        setErrorText(formatMediaError(classified.code, locale))
      }
      return null
    } finally {
      if (abortRef.current === controller) setBusy(false)
    }
  }

  async function handleAdaptiveCompress(limitBytes) {
    if (!result || (!clipBuffer?.bytes && !clipBuffer?.file)) return
    setErrorText('')
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setExportBusyFormat('')
    setBusy(true)
    setProgress(10)
    try {
      let cur = result
      for (let attempt = 0; attempt < 2; attempt++) {
        // gifEncoder scales by long edge; pass max(width, height) so 9:16 portrait videos aren't over-crushed
        const curLongEdge = Math.max(cur.width || 0, cur.height || 0) || 480
        const nextPreset =
          limitBytes === COMMUNITY_MAX_GIF_BYTES
            ? pickSaferUploadPreset({
                currentPresetId: cur.preset,
                currentWidth: curLongEdge,
                currentFps: cur.fps,
                currentMaxColors: cur.maxColors || 256,
                currentBayerScale: cur.bayerScale || 3,
                currentBytes: cur.bytes,
              })
            : limitBytes === WECHAT_EMOJI_GIF_BYTES
              ? pickWechatEmojiPreset({
                  currentWidth: curLongEdge,
                  currentFps: cur.fps,
                  currentMaxColors: cur.maxColors || 128,
                  currentBayerScale: cur.bayerScale || 4,
                  currentBytes: cur.bytes,
                })
              : pickCompactSharePreset({
                  currentWidth: curLongEdge,
                  currentFps: cur.fps,
                  currentMaxColors: cur.maxColors || 256,
                  currentBayerScale: cur.bayerScale || 3,
                  currentBytes: cur.bytes,
                })

        cur = await runEncodePipeline({
          mediaBytes: clipBuffer.bytes,
          mediaFile: clipBuffer.file,
          inputExt: clipBuffer.inputExt || 'mp4',
          trimOffsetSec: clipBuffer.trimOffsetSec,
          durationSec: clipBuffer.clipDurationSec,
          preset: nextPreset,
          crop: clipBuffer.crop || null,
          sourceMeta: clipBuffer.sourceMeta,
          signal: controller.signal,
        })
        if (cur.bytes <= limitBytes || nextPreset.atFloor) break
      }
    } catch (err) {
      const classified = classifyEncodeError(err, err?.stderrLines)
      if (classified.code !== 'ABORTED') {
        setErrorText(formatMediaError(classified.code, locale))
      }
    } finally {
      if (abortRef.current === controller) setBusy(false)
    }
  }

  function handleDownload() {
    if (!result?.gifUrl) return
    const a = document.createElement('a')
    a.href = result.gifUrl
    const rawName = result.sourceMeta?.bvid || result.sourceMeta?.title || 'cyber-amber'
    const safeName =
      String(rawName)
        .replace(/[\\/:*?"<>|]/g, '_')
        .slice(0, 80) || 'cyber-amber'
    a.download = `${safeName}.gif`
    document.body.appendChild(a)
    a.click()
    a.remove()
  }

  async function handleExportFormat(format) {
    if ((!clipBuffer?.bytes && !clipBuffer?.file) || busy || exportBusyFormat) return
    setErrorText('')
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setExportBusyFormat(format)
    try {
      const rawName = clipBuffer.sourceMeta?.bvid || clipBuffer.sourceMeta?.title || 'cyber-amber'
      const safeName =
        String(rawName)
          .replace(/[\\/:*?"<>|]/g, '_')
          .slice(0, 72) || 'cyber-amber'

      let blob
      let filename
      if (format === 'mp4') {
        const exported = await exportOriginalMp4Clip({
          mediaBytes: clipBuffer.bytes,
          mediaFile: clipBuffer.file,
          inputExt: clipBuffer.inputExt || 'mp4',
          trimOffsetSec: clipBuffer.trimOffsetSec,
          durationSec: clipBuffer.clipDurationSec,
          crop: clipBuffer.crop || null,
          signal: controller.signal,
        })
        blob = exported.mp4Blob
        filename = `${safeName}-source.mp4`
      } else {
        const longEdge = Math.max(result?.width || 0, result?.height || 0) || activePreset.width || 640
        const exported = await exportAnimatedClip({
          format,
          mediaBytes: clipBuffer.bytes,
          mediaFile: clipBuffer.file,
          inputExt: clipBuffer.inputExt || 'mp4',
          trimOffsetSec: clipBuffer.trimOffsetSec,
          durationSec: clipBuffer.clipDurationSec,
          width: longEdge,
          fps: result?.fps || activePreset.fps || 12,
          crop: clipBuffer.crop || null,
          signal: controller.signal,
        })
        blob = exported.blob
        filename = `${safeName}.${exported.ext}`
      }

      const objUrl = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = objUrl
      a.download = filename
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(objUrl), 15000)
    } catch (err) {
      const classified = classifyEncodeError(err, err?.stderrLines)
      if (classified.code !== 'ABORTED') {
        setErrorText(formatMediaError(classified.code, locale))
      }
    } finally {
      if (abortRef.current === controller) setExportBusyFormat('')
    }
  }

  function handleDragEnter(e) {
    if (!e.dataTransfer?.types?.includes('Files')) return
    e.preventDefault()
    dragDepthRef.current += 1
    setDragActive(true)
  }

  function handleDragOver(e) {
    if (!e.dataTransfer?.types?.includes('Files')) return
    e.preventDefault()
  }

  function handleDragLeave(e) {
    if (!e.dataTransfer?.types?.includes('Files')) return
    e.preventDefault()
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
    if (dragDepthRef.current === 0) setDragActive(false)
  }

  function handleDrop(e) {
    e.preventDefault()
    dragDepthRef.current = 0
    setDragActive(false)
    if (anyBusy) return
    const file = e.dataTransfer?.files?.[0]
    if (file) handleLocalFileSelected(file)
  }

  return (
    <div
      className={styles.root}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <main className={`${styles.main} wrap`}>
        <AnnouncementBar locale={locale} />
        <section
          className={`${styles.stage}${dragActive ? ` ${styles.stageDropActive}` : ''}`}
          style={{ viewTransitionName: 'cyber-amber-card' }}
        >
          <div className={styles.titleBlock}>
            <h1>{copy.title}</h1>
            <div className={styles.metaStrip}>
              {isMobileUi ? (
                <>
                  {mobileBiliMode && (
                    <>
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
                    </>
                  )}
                  <button
                    type="button"
                    className={styles.localLink}
                    onClick={() => setMobileBiliMode((v) => !v)}
                    disabled={anyBusy}
                  >
                    {mobileBiliMode
                      ? copy.mobileLocalBack || '相册制作'
                      : copy.mobileBiliToggle || 'BV 链接'}
                  </button>
                </>
              ) : (
                <>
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
                    disabled={anyBusy}
                  >
                    {copy.localFileToggle}
                  </button>
                </>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept={LOCAL_VIDEO_ACCEPT}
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
              setCustomOpen(false)
              if (localSource && !urlInput.trim()) {
                executeLocalFlow(localSource, activePreset, false)
              } else {
                executeBilibiliFlow(activePreset, false)
              }
            }}
          >
            {isMobileUi && !mobileBiliMode ? (
              <div className={styles.mobilePickBar}>
                {!localSource ? (
                  <>
                    <button
                      type="button"
                      className={styles.mobilePickTrigger}
                      onClick={() => fileInputRef.current?.click()}
                      disabled={anyBusy}
                    >
                      <span className={styles.mobilePickCopy}>
                        <strong>{copy.mobilePickTitle || '选择手机视频或录屏'}</strong>
                        <small>{copy.mobilePickDesc}</small>
                      </span>
                      <span className={styles.mobilePickBadge}>
                        {busy ? copy.ctaWorking : copy.mobilePickCta || '选择视频'}
                      </span>
                    </button>
                    {busy && (
                      <div className={styles.mobileReadyBar}>
                        <button type="button" className={styles.cancelBtn} onClick={handleAbort}>
                          {copy.ctaCancel}
                        </button>
                      </div>
                    )}
                  </>
                ) : (
                  <div className={styles.mobileReadyBar}>
                    <div className={styles.mobileSelectedInfo}>
                      <span className={styles.mobileSelectedName} title={localSource.name}>
                        {localSource.name}
                      </span>
                      <span className={styles.localSourceMeta}>
                        {localSource.ext.toUpperCase()}
                        {localSource.durationSec ? ` · ${formatSeconds(localSource.durationSec)}` : ''}
                        {` · ${formatBytes(localSource.size)}`}
                      </span>
                    </div>
                    <div className={styles.mobileReadyActions}>
                      <button
                        type="button"
                        className={styles.mobileSecondaryBtn}
                        onClick={() => fileInputRef.current?.click()}
                        disabled={anyBusy}
                      >
                        {copy.mobileChangeCta || '换一个'}
                      </button>
                      <button type="submit" className={styles.forgeButton} disabled={anyBusy}>
                        <span>{busy ? copy.ctaWorking : copy.ctaGenerate}</span>
                      </button>
                      {busy && (
                        <button type="button" className={styles.cancelBtn} onClick={handleAbort}>
                          {copy.ctaCancel}
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className={styles.commandRow}>
                <input
                  id="amber-url"
                  type="text"
                  aria-label={copy.urlLabel}
                  value={urlInput}
                  onChange={(e) => {
                    const val = e.target.value
                    setUrlInput(val)
                    setSelectedCid(null)
                    if (val.trim() && localSource) setLocalSource(null)
                    const info = extractBilibiliInput(val)
                    if (info?.startSec !== null && info?.startSec !== undefined) {
                      setStartSec(Math.floor(info.startSec))
                      setEndSec(Math.floor(info.startSec + 5))
                      userEditedTimeRef.current = true
                    }
                  }}
                  placeholder={copy.urlPlaceholder}
                  autoComplete="off"
                  spellCheck="false"
                />
                <button type="submit" className={styles.forgeButton} disabled={anyBusy}>
                  <span>{busy ? copy.ctaWorking : copy.ctaGenerate}</span>
                </button>
                {busy && (
                  <button type="button" className={styles.cancelBtn} onClick={handleAbort}>
                    {copy.ctaCancel}
                  </button>
                )}
              </div>
            )}

            {localSource && (!isMobileUi || mobileBiliMode) && (
              <div className={styles.localSourceChip}>
                <span className={styles.localSourceName} title={localSource.name}>
                  {localSource.name}
                </span>
                <span className={styles.localSourceMeta}>
                  {localSource.ext.toUpperCase()}
                  {localSource.durationSec ? ` · ${formatSeconds(localSource.durationSec)}` : ''}
                  {` · ${formatBytes(localSource.size)}`}
                </span>
                <button
                  type="button"
                  aria-label={copy.close}
                  onClick={() => {
                    setLocalSource(null)
                    setSoftNotice('')
                  }}
                >
                  ×
                </button>
              </div>
            )}

            <div className={styles.controlsRow}>
              <div className={styles.timeGroup}>
                <SegmentedTimeInput
                  id="amber-start"
                  label={copy.startLabel}
                  seconds={startSec}
                  disabled={busy}
                  className={styles.inlineField}
                  colonClassName={styles.timeColon}
                  segClassName={styles.timeSeg}
                  onChangeSeconds={(val) => {
                    userEditedTimeRef.current = true
                    setStartSec(val)
                  }}
                />
                <span className={styles.timeDash} aria-hidden="true">
                  —
                </span>
                <SegmentedTimeInput
                  id="amber-end"
                  label={copy.endLabel}
                  seconds={endSec}
                  disabled={busy}
                  className={styles.inlineField}
                  colonClassName={styles.timeColon}
                  segClassName={styles.timeSeg}
                  onChangeSeconds={(val) => {
                    userEditedTimeRef.current = true
                    setEndSec(val)
                  }}
                />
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

              <div className={styles.presetWrap} ref={customWrapRef}>
                <div className={styles.presetSwitch} role="radiogroup" aria-label={copy.presetLabel}>
                  {copy.presets.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      role="radio"
                      aria-checked={presetId === p.id}
                      className={presetId === p.id ? styles.presetActive : ''}
                      onClick={() => {
                        userPickedPresetRef.current = true
                        setPresetId(p.id)
                        setCustomOpen(false)
                      }}
                      title={p.spec}
                    >
                      {p.name}
                    </button>
                  ))}
                  <button
                    type="button"
                    role="radio"
                    aria-checked={presetId === 'custom'}
                    aria-expanded={customOpen}
                    className={presetId === 'custom' ? styles.presetActive : ''}
                    onClick={() => {
                      userPickedPresetRef.current = true
                      setPresetId('custom')
                      setCustomOpen((v) => !v)
                    }}
                    title={`${customWidth}px · ${customFps} fps`}
                  >
                    {presetId === 'custom'
                      ? `${customWidth}p·${customFps}`
                      : copy.presetCustom || '自定义'}
                  </button>
                </div>

                {customOpen && (
                  <div
                    className={styles.customPopover}
                    role="dialog"
                    aria-label={copy.presetCustom || '自定义参数'}
                  >
                    <div className={styles.customRow}>
                      <span>{copy.customWidthLabel || '清晰度'}</span>
                      <div className={styles.customChips}>
                        {CUSTOM_WIDTHS.map((w) => (
                          <button
                            key={w}
                            type="button"
                            className={customWidth === w ? styles.customChipActive : ''}
                            onClick={() => {
                              setPresetId('custom')
                              setCustomWidth(w)
                            }}
                          >
                            {w}p
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className={styles.customRow}>
                      <span>{copy.customFpsLabel || '帧率'}</span>
                      <div className={styles.customChips}>
                        {CUSTOM_FPS.map((f) => (
                          <button
                            key={f}
                            type="button"
                            className={customFps === f ? styles.customChipActive : ''}
                            onClick={() => {
                              setPresetId('custom')
                              setCustomFps(f)
                            }}
                          >
                            {f} fps
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {inAppBrowser && <p className={styles.inAppHint}>{copy.mobileInAppHint}</p>}
            {softNotice && <p className={styles.softHint}>{softNotice}</p>}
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
                      if (memoryPrompt.mode === 'local' && memoryPrompt.localSource) {
                        executeLocalFlow(memoryPrompt.localSource, PRESETS[safeId], true)
                      } else {
                        executeBilibiliFlow(PRESETS[safeId], true)
                      }
                    }}
                  >
                    {copy.memoryWarnDowngrade}
                  </button>
                  <button
                    type="button"
                    className="button secondary"
                    onClick={() => {
                      if (memoryPrompt.mode === 'local' && memoryPrompt.localSource) {
                        executeLocalFlow(memoryPrompt.localSource, memoryPrompt.chosenPreset, true)
                      } else {
                        executeBilibiliFlow(memoryPrompt.chosenPreset, true)
                      }
                    }}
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
          exportBusyFormat={exportBusyFormat}
          isMobileUi={isMobileUi}
          onDownload={handleDownload}
          onExportFormat={handleExportFormat}
          onReencode={(opts) => handleReencodeInPlace(opts)}
          onRequestUpload={() => result && setUploadTriggerResult(result)}
          onCompressForUpload={() => handleAdaptiveCompress(COMMUNITY_MAX_GIF_BYTES)}
          onCompressCompact={() => handleAdaptiveCompress(COMPACT_SHARE_GIF_BYTES)}
          onCompressWechat={() => handleAdaptiveCompress(WECHAT_EMOJI_GIF_BYTES)}
        />

        <CommunityGallery
          locale={locale}
          copy={copy}
          mode="preview"
          bridgeConnected={bridge.connected}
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
              {copy.seoSteps.map((step, i) => (
                <li key={step.title} className={styles.seoCol}>
                  <span className={styles.seoStepIndex} aria-hidden="true">
                    {String(i + 1).padStart(2, '0')}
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

          <div className={styles.faqCompact} role="list">
            {copy.seoItems.map((item, idx) => {
              const isOpen = openFaq.has(idx)
              return (
                <div
                  key={item.q}
                  role="listitem"
                  className={`${styles.faqItem}${isOpen ? ` ${styles.faqOpen}` : ''}`}
                >
                  <button
                    type="button"
                    className={styles.faqTrigger}
                    aria-expanded={isOpen}
                    aria-controls={`cyber-amber-faq-${idx}`}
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
                      width="13"
                      height="13"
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
                  <div id={`cyber-amber-faq-${idx}`} className={styles.faqPanel} aria-hidden={!isOpen}>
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
        onBeforeReload={() => {
          try {
            sessionStorage.setItem(
              'amber_draft_v1',
              JSON.stringify({ urlInput, startSec, endSec, presetId })
            )
          } catch {}
        }}
        copy={copy}
      />
    </div>
  )
}
