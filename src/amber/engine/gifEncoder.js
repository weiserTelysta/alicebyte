// Local ffmpeg.wasm two-pass palette GIF encoder with:
// - Same-origin worker & JS loader (/vendor/ffmpeg/...) to avoid cross-origin Worker SecurityError
// - Cross-origin .wasm binary hosting (media.alicebyte.com/vendor/ffmpeg/...) with local dev fallback
// - Automatic multi-thread (SharedArrayBuffer) vs single-thread core selection
// - WORKERFS zero-copy streaming mount for local File handles (handles 500MB-2GB MKV/MOV without OOM)
// - Bounded stderr log capture for human-readable error classification
// - Explicit worker termination & object URL cleanup to prevent 32-bit WASM OOM leaks

import { FFmpeg } from '@ffmpeg/ffmpeg'
import { MEMFS_FALLBACK_MAX_BYTES } from './mediaInspector'

const DEFAULT_WASM_CDN = '/api/vendor/ffmpeg'
const WORK_MOUNT_DIR = '/work'

let activeInstance = null
let activeMode = null
let runsOnInstance = 0
let loadingPromise = null

function resolveWasmBase() {
  if (typeof window !== 'undefined') {
    const host = window.location.hostname
    if (host === '127.0.0.1' || host === 'localhost') {
      return `${window.location.origin}/vendor/ffmpeg`
    }
    const configured = process.env.NEXT_PUBLIC_FFMPEG_WASM_BASE || DEFAULT_WASM_CDN
    return configured.startsWith('/') ? `${window.location.origin}${configured}` : configured
  }
  return process.env.NEXT_PUBLIC_FFMPEG_WASM_BASE || DEFAULT_WASM_CDN
}

export function canUseMultiThread() {
  return (
    typeof window !== 'undefined' &&
    window.crossOriginIsolated === true &&
    typeof SharedArrayBuffer !== 'undefined'
  )
}

export function terminateEncoder() {
  loadingPromise = null
  if (activeInstance) {
    try {
      activeInstance.terminate()
    } catch {}
    activeInstance = null
    activeMode = null
    runsOnInstance = 0
  }
}

function awaitWithAbort(promise, signal) {
  if (!signal) return promise
  if (signal.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'))
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(new DOMException('Aborted', 'AbortError'))
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      (val) => {
        signal.removeEventListener('abort', onAbort)
        resolve(val)
      },
      (err) => {
        signal.removeEventListener('abort', onAbort)
        reject(err)
      }
    )
  })
}

async function ensureLoaded(onProgress, signal) {
  const wantMt = canUseMultiThread()
  const mode = wantMt ? 'mt' : 'st'

  // Recycle worker after 3 encodes to guarantee zero 32-bit WASM heap fragmentation.
  if (activeInstance && (activeMode !== mode || runsOnInstance >= 3)) {
    terminateEncoder()
  }
  if (activeInstance?.loaded) return { ffmpeg: activeInstance, multiThread: wantMt }

  // Never tie shared loadingPromise to a single caller's abort signal, so aborting Caller A never poisons Caller B.
  if (!loadingPromise) {
    loadingPromise = (async () => {
      const ffmpeg = new FFmpeg()
      const origin = window.location.origin
      const wasmBase = resolveWasmBase()

      onProgress?.({ stage: 'wasm', ratio: 0.08 })
      try {
        await ffmpeg.load({
          classWorkerURL: `${origin}/vendor/ffmpeg/worker.js`,
          coreURL: `${origin}/vendor/ffmpeg/${mode}/ffmpeg-core.js`,
          wasmURL: `${wasmBase}/${mode}/ffmpeg-core.wasm`,
        })
        activeInstance = ffmpeg
        activeMode = mode
        runsOnInstance = 0
        return { ffmpeg, multiThread: wantMt }
      } catch (err) {
        try {
          ffmpeg.terminate()
        } catch {}
        if (wantMt) {
          const fallback = new FFmpeg()
          try {
            await fallback.load({
              classWorkerURL: `${origin}/vendor/ffmpeg/worker.js`,
              coreURL: `${origin}/vendor/ffmpeg/st/ffmpeg-core.js`,
              wasmURL: `${wasmBase}/st/ffmpeg-core.wasm`,
            })
            activeInstance = fallback
            activeMode = 'st'
            runsOnInstance = 0
            return { ffmpeg: fallback, multiThread: false }
          } catch (fallbackErr) {
            try {
              fallback.terminate()
            } catch {}
            throw fallbackErr
          }
        }
        throw err
      }
    })().finally(() => {
      loadingPromise = null
    })
  }

  return awaitWithAbort(loadingPromise, signal)
}

function sanitizeExt(ext = 'mp4') {
  const clean = String(ext || 'mp4')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
  return clean || 'mp4'
}

/**
 * Mount a local browser File via zero-copy WORKERFS (no full-file RAM copy!).
 * Falls back to MEMFS writeFile for files <= 150 MiB if WORKERFS is unavailable.
 */
async function attachInputSource(ffmpeg, { mediaFile, mediaBytes, inputExt = 'mp4', signal }) {
  const ext = sanitizeExt(inputExt)
  const safeName = `input.${ext}`

  if (mediaFile) {
    // Wrap File with a safe ASCII filename (zero-copy Blob reference per File spec)
    const safeFile = new File([mediaFile], safeName, {
      type: mediaFile.type || '',
      lastModified: mediaFile.lastModified || 0,
    })
    let mounted = false
    try {
      await ffmpeg.unmount(WORK_MOUNT_DIR).catch(() => {})
      await ffmpeg.createDir(WORK_MOUNT_DIR).catch(() => {})
      mounted = Boolean(await ffmpeg.mount('WORKERFS', { files: [safeFile] }, WORK_MOUNT_DIR))
    } catch {
      mounted = false
    }
    if (mounted) {
      return {
        inputPath: `${WORK_MOUNT_DIR}/${safeName}`,
        cleanup: async () => {
          try {
            await ffmpeg.unmount(WORK_MOUNT_DIR)
          } catch {}
        },
      }
    }
    // WORKERFS unavailable on this environment -> safe MEMFS fallback if within budget
    if (mediaFile.size > MEMFS_FALLBACK_MAX_BYTES) {
      const err = new Error('File exceeds MEMFS fallback cap when WORKERFS is unavailable')
      err.code = 'WORKERFS_TOO_LARGE'
      throw err
    }
    const bytes = new Uint8Array(await mediaFile.arrayBuffer())
    await ffmpeg.writeFile(safeName, bytes, { signal, transfer: false })
    return {
      inputPath: safeName,
      cleanup: async () => {
        try {
          await ffmpeg.deleteFile(safeName)
        } catch {}
      },
    }
  }

  // In-memory Bilibili DASH slice (always compact few MBs)
  await ffmpeg.writeFile(safeName, mediaBytes, { signal, transfer: false })
  return {
    inputPath: safeName,
    cleanup: async () => {
      try {
        await ffmpeg.deleteFile(safeName)
      } catch {}
    },
  }
}

/**
 * Fast duration probe via mounted WORKERFS + ffprobe for formats the browser <video> tag cannot inspect
 * natively (e.g., MKV, FLV, AVI, TS, WMV, GIF).
 */
export async function probeMediaDuration(mediaFile, inputExt = 'mkv', signal) {
  if (!mediaFile) return null
  const { ffmpeg } = await ensureLoaded(null, signal)
  const logLines = []
  const logHandler = ({ message }) => {
    if (message) logLines.push(String(message))
  }
  ffmpeg.on('log', logHandler)
  let attached = null
  try {
    attached = await attachInputSource(ffmpeg, { mediaFile, inputExt, signal })
    const outPath = 'probe.txt'
    try {
      const code = await ffmpeg.ffprobe(
        [
          '-v',
          'error',
          '-show_entries',
          'format=duration',
          '-of',
          'default=noprint_wrappers=1:nokey=1',
          attached.inputPath,
          '-o',
          outPath,
        ],
        8000,
        { signal }
      )
      if (code === 0) {
        const raw = await ffmpeg.readFile(outPath, 'utf8', { signal }).catch(() => '')
        const parsed = Number(String(raw || '').trim())
        await ffmpeg.deleteFile(outPath).catch(() => {})
        if (Number.isFinite(parsed) && parsed > 0) return parsed
      }
    } catch (probeErr) {
      if (signal?.aborted || probeErr?.name === 'AbortError') {
        terminateEncoder()
        throw probeErr
      }
      if (/timeout|timed out/i.test(String(probeErr?.message || ''))) {
        terminateEncoder()
        return null
      }
    }

    // Fallback: parse `Duration: HH:MM:SS.xx` from `ffmpeg -i` log output
    logLines.length = 0
    try {
      await ffmpeg.exec(['-i', attached.inputPath], 6000, { signal })
    } catch (execErr) {
      if (signal?.aborted || execErr?.name === 'AbortError') {
        terminateEncoder()
        throw execErr
      }
      if (/timeout|timed out/i.test(String(execErr?.message || ''))) {
        terminateEncoder()
        return null
      }
    }
    const joined = logLines.join('\n')
    const dm = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(joined)
    if (dm) {
      const secs = Number(dm[1]) * 3600 + Number(dm[2]) * 60 + Number(dm[3])
      if (Number.isFinite(secs) && secs > 0) return secs
    }
    return null
  } catch (err) {
    if (signal?.aborted || err?.name === 'AbortError') {
      terminateEncoder()
      throw err
    }
    return null
  } finally {
    ffmpeg.off('log', logHandler)
    if (activeInstance === ffmpeg && attached) {
      await attached.cleanup()
    }
  }
}

async function extractFirstFrameWebp(gifBlob) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null
  const url = URL.createObjectURL(gifBlob)
  try {
    const img = new Image()
    img.decoding = 'async'
    await new Promise((resolve, reject) => {
      img.onload = resolve
      img.onerror = reject
      img.src = url
    })
    const width = img.naturalWidth || 640
    const height = img.naturalHeight || 360
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    ctx.drawImage(img, 0, 0, width, height)
    let posterBlob = await new Promise((resolve) =>
      canvas.toBlob((blob) => resolve(blob), 'image/webp', 0.84)
    )
    // Safari / iOS WebKit lacks WebP canvas encoding and silently returns image/png; fall back to compact JPEG <= 300 KB
    if (!posterBlob || posterBlob.type !== 'image/webp') {
      let jpegBlob = await new Promise((resolve) =>
        canvas.toBlob((blob) => resolve(blob), 'image/jpeg', 0.84)
      )
      if (jpegBlob && jpegBlob.size > 280 * 1024) {
        const smaller = await new Promise((resolve) =>
          canvas.toBlob((blob) => resolve(blob), 'image/jpeg', 0.7)
        )
        if (smaller) jpegBlob = smaller
      }
      if (jpegBlob) posterBlob = jpegBlob
    }
    return { posterBlob, width, height }
  } catch {
    return null
  } finally {
    URL.revokeObjectURL(url)
  }
}

/**
 * Encode an in-memory MP4/M4S clip OR a zero-copy WORKERFS local File into a 2-pass palette GIF + WebP poster.
 */
export async function encodeClipToGif({
  mediaBytes = null,
  mediaFile = null,
  inputExt = 'mp4',
  trimOffsetSec = 0,
  durationSec = 5,
  width = 640,
  fps = 12,
  bayerScale = 3,
  maxColors = 256,
  crop = null, // { x, y, w, h } normalized 0..1
  signal,
  onProgress,
}) {
  const { ffmpeg, multiThread } = await ensureLoaded(onProgress, signal)
  const ext = sanitizeExt(inputExt)
  const paletteName = 'palette.png'
  const outputName = 'output.gif'

  const safeOffset = Math.max(0, Number(trimOffsetSec) || 0)
  const safeDur = Math.max(0.1, Number(durationSec) || 5)
  const isGifInput = ext === 'gif'

  const filters = []
  // GIF has no keyframe index; trim inside the filtergraph so Pass 2 never applies -ss/-t to palette.png
  if (isGifInput) {
    filters.push(
      `trim=start=${safeOffset.toFixed(3)}:duration=${safeDur.toFixed(3)}`,
      'setpts=PTS-STARTPTS'
    )
  }
  if (
    crop &&
    crop.w > 0.05 &&
    crop.h > 0.05 &&
    (crop.x > 0.005 || crop.y > 0.005 || crop.w < 0.995 || crop.h < 0.995)
  ) {
    const cw = Math.max(0.05, Math.min(1, crop.w)).toFixed(4)
    const ch = Math.max(0.05, Math.min(1, crop.h)).toFixed(4)
    const cx = Math.max(0, Math.min(1 - Number(cw), crop.x)).toFixed(4)
    const cy = Math.max(0, Math.min(1 - Number(ch), crop.y)).toFixed(4)
    filters.push(`crop=iw*${cw}:ih*${ch}:iw*${cx}:ih*${cy}`)
  }
  filters.push(`fps=${fps}`)
  // Long-edge cap prevents 9:16 portrait mobile recordings from exploding to 480x853 (3x pixels) and avoids upscaling
  filters.push(
    `scale='min(${width},iw)':'min(${width},ih)':force_original_aspect_ratio=decrease:flags=lanczos`
  )
  const baseFilter = filters.join(',')

  const buildInputArgs = (inputPath) =>
    isGifInput ? ['-i', inputPath] : ['-ss', safeOffset.toFixed(3), '-i', inputPath]
  const outDurArgs = isGifInput ? [] : ['-t', safeDur.toFixed(3)]

  const stderrLines = []
  const logHandler = ({ message }) => {
    if (!message) return
    stderrLines.push(String(message))
    if (stderrLines.length > 40) stderrLines.shift()
  }

  let currentPass = 1
  const progressHandler = ({ progress }) => {
    const clamped = Math.max(0, Math.min(1, Number(progress) || 0))
    if (currentPass === 1) {
      onProgress?.({ stage: 'palette', ratio: 0.15 + clamped * 0.35 })
    } else {
      onProgress?.({ stage: 'encode', ratio: 0.5 + clamped * 0.45 })
    }
  }
  ffmpeg.on('log', logHandler)
  ffmpeg.on('progress', progressHandler)

  let attached = null
  try {
    attached = await attachInputSource(ffmpeg, { mediaFile, mediaBytes, inputExt: ext, signal })
    const inArgs = buildInputArgs(attached.inputPath)

    // Pass 1: Extract bespoke palette weighted toward motion (stats_mode=diff)
    currentPass = 1
    onProgress?.({ stage: 'palette', ratio: 0.15 })
    const p1Code = await ffmpeg.exec(
      [
        ...inArgs,
        ...outDurArgs,
        '-an',
        '-vf',
        `${baseFilter},palettegen=max_colors=${Math.max(32, Math.min(256, Number(maxColors) || 256))}:stats_mode=diff`,
        '-y',
        paletteName,
      ],
      -1,
      { signal }
    )
    if (p1Code !== 0) {
      const err = new Error(`Palette generation failed (code ${p1Code})`)
      err.stderrLines = [...stderrLines]
      throw err
    }

    // Pass 2: Apply palette (switches to dither=none at extreme compression bayerScale >= 6 to cut LZW noise)
    currentPass = 2
    onProgress?.({ stage: 'encode', ratio: 0.52 })
    const paletteUseExpr =
      Number(bayerScale) >= 6
        ? 'paletteuse=dither=none'
        : `paletteuse=dither=bayer:bayer_scale=${bayerScale}`
    const p2Code = await ffmpeg.exec(
      [
        ...inArgs,
        '-i',
        paletteName,
        ...outDurArgs,
        '-an',
        '-lavfi',
        `[0:v]${baseFilter}[x];[x][1:v]${paletteUseExpr}`,
        '-y',
        outputName,
      ],
      -1,
      { signal }
    )
    if (p2Code !== 0) {
      const err = new Error(`GIF encoding failed (code ${p2Code})`)
      err.stderrLines = [...stderrLines]
      throw err
    }

    const gifData = await ffmpeg.readFile(outputName, 'binary', { signal })
    const gifBytes = gifData instanceof Uint8Array ? gifData : new Uint8Array(gifData)
    if (gifBytes.byteLength < 32) {
      const err = new Error('Output file is empty')
      err.code = 'START_OUT_OF_RANGE'
      err.stderrLines = [...stderrLines]
      throw err
    }
    const gifBlob = new Blob([gifBytes], { type: 'image/gif' })
    const posterInfo = await extractFirstFrameWebp(gifBlob)

    runsOnInstance += 1
    onProgress?.({ stage: 'done', ratio: 1 })

    return {
      gifBlob,
      gifBytes,
      posterBlob: posterInfo?.posterBlob || null,
      width: posterInfo?.width || width,
      height: posterInfo?.height || Math.round((width * 9) / 16),
      multiThread,
    }
  } catch (err) {
    if (err && !err.stderrLines && stderrLines.length) {
      err.stderrLines = [...stderrLines]
    }
    terminateEncoder()
    throw err
  } finally {
    ffmpeg.off('log', logHandler)
    ffmpeg.off('progress', progressHandler)
    if (activeInstance === ffmpeg) {
      if (attached) await attached.cleanup()
      for (const f of [paletteName, outputName]) {
        try {
          await ffmpeg.deleteFile(f)
        } catch {}
      }
    }
  }
}

const STREAM_COPY_MP4_EXTS = new Set(['mp4', 'm4v', 'mov', 'mkv', 'flv', 'ts', 'm4s'])

/**
 * Export the exact clip at 100% original video resolution as an MP4 file.
 * - Uses zero-reencode stream copy (`-c copy -movflags +faststart`) whenever no crop is active
 *   and the container codec is MP4-compatible (~0.2s, zero quality loss, near-zero memory).
 * - Automatically falls back to visually lossless original-resolution `libx264` (`-crf 18`)
 *   when the user applied a crop or the source is WebM / OGV / AVI / WMV / GIF.
 */
export async function exportOriginalMp4Clip({
  mediaBytes = null,
  mediaFile = null,
  inputExt = 'mp4',
  trimOffsetSec = 0,
  durationSec = 5,
  crop = null,
  signal,
  onProgress,
}) {
  const { ffmpeg } = await ensureLoaded(onProgress, signal)
  const ext = sanitizeExt(inputExt)
  const outName = 'source_clip.mp4'
  const safeOffset = Math.max(0, Number(trimOffsetSec) || 0)
  const safeDur = Math.max(0.1, Number(durationSec) || 5)
  const hasCrop = Boolean(
    crop &&
    crop.w > 0.05 &&
    crop.h > 0.05 &&
    (crop.x > 0.005 || crop.y > 0.005 || crop.w < 0.995 || crop.h < 0.995)
  )

  const stderrLines = []
  const logHandler = ({ message }) => {
    if (!message) return
    stderrLines.push(String(message))
    if (stderrLines.length > 40) stderrLines.shift()
  }
  const progressHandler = ({ progress }) => {
    const clamped = Math.max(0, Math.min(1, Number(progress) || 0))
    onProgress?.({ stage: 'mp4', ratio: 0.15 + clamped * 0.8 })
  }
  ffmpeg.on('log', logHandler)
  ffmpeg.on('progress', progressHandler)

  let attached = null
  try {
    attached = await attachInputSource(ffmpeg, { mediaFile, mediaBytes, inputExt: ext, signal })
    const inPath = attached.inputPath
    let done = false

    const readValidOutput = async () => {
      const data = await ffmpeg.readFile(outName, 'binary', { signal }).catch(() => null)
      if (!data) return null
      const bytes = data instanceof Uint8Array ? data : new Uint8Array(data)
      return bytes.byteLength >= 512 ? bytes : null
    }

    onProgress?.({ stage: 'mp4', ratio: 0.2 })

    // Tier 1 & 2: Zero-reencode lossless stream copy (keeps 100% original resolution, FPS, and color)
    if (!hasCrop && STREAM_COPY_MP4_EXTS.has(ext)) {
      const attempts = mediaFile
        ? [
            // Preserve original video + audio track if MP4-compatible
            [
              '-ss',
              safeOffset.toFixed(3),
              '-i',
              inPath,
              '-t',
              safeDur.toFixed(3),
              '-c',
              'copy',
              '-movflags',
              '+faststart',
              '-avoid_negative_ts',
              'make_zero',
              '-y',
              outName,
            ],
            // Lossless video copy + AAC audio transcode (e.g. MKV with Opus/FLAC audio)
            [
              '-ss',
              safeOffset.toFixed(3),
              '-i',
              inPath,
              '-t',
              safeDur.toFixed(3),
              '-c:v',
              'copy',
              '-c:a',
              'aac',
              '-b:a',
              '128k',
              '-movflags',
              '+faststart',
              '-avoid_negative_ts',
              'make_zero',
              '-y',
              outName,
            ],
            // Lossless video-only copy fallback
            [
              '-ss',
              safeOffset.toFixed(3),
              '-i',
              inPath,
              '-t',
              safeDur.toFixed(3),
              '-c:v',
              'copy',
              '-an',
              '-movflags',
              '+faststart',
              '-avoid_negative_ts',
              'make_zero',
              '-y',
              outName,
            ],
          ]
        : [
            // Bilibili DASH slice is already video-only H.264/HEVC MP4 stream
            [
              '-ss',
              safeOffset.toFixed(3),
              '-i',
              inPath,
              '-t',
              safeDur.toFixed(3),
              '-c:v',
              'copy',
              '-an',
              '-movflags',
              '+faststart',
              '-avoid_negative_ts',
              'make_zero',
              '-y',
              outName,
            ],
          ]

      for (const args of attempts) {
        const code = await ffmpeg.exec(args, -1, { signal })
        if (code === 0) {
          const bytes = await readValidOutput()
          if (bytes) {
            done = true
            runsOnInstance += 1
            onProgress?.({ stage: 'done', ratio: 1 })
            return {
              mp4Blob: new Blob([bytes], { type: 'video/mp4' }),
              bytes: bytes.byteLength,
              losslessCopy: true,
            }
          }
        }
        await ffmpeg.deleteFile(outName).catch(() => {})
      }
    }

    // Tier 3: Original-resolution visually lossless H.264 encode (for cropped clips or WebM/OGV/AVI/WMV/GIF)
    if (!done) {
      const filters = []
      if (ext === 'gif') {
        filters.push(
          `trim=start=${safeOffset.toFixed(3)}:duration=${safeDur.toFixed(3)}`,
          'setpts=PTS-STARTPTS'
        )
      }
      if (hasCrop) {
        const cw = Math.max(0.05, Math.min(1, crop.w)).toFixed(4)
        const ch = Math.max(0.05, Math.min(1, crop.h)).toFixed(4)
        const cx = Math.max(0, Math.min(1 - Number(cw), crop.x)).toFixed(4)
        const cy = Math.max(0, Math.min(1 - Number(ch), crop.y)).toFixed(4)
        filters.push(`crop=iw*${cw}:ih*${ch}:iw*${cx}:ih*${cy}`)
      }
      // H.264 yuv420p requires even dimensions without scaling down original resolution
      filters.push('scale=trunc(iw/2)*2:trunc(ih/2)*2')

      const args = [
        ...(ext === 'gif'
          ? ['-i', inPath]
          : ['-ss', safeOffset.toFixed(3), '-i', inPath, '-t', safeDur.toFixed(3)]),
        '-vf',
        filters.join(','),
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-crf',
        '18',
        '-pix_fmt',
        'yuv420p',
        ...(mediaFile && ext !== 'gif' ? ['-c:a', 'aac', '-b:a', '128k'] : ['-an']),
        '-movflags',
        '+faststart',
        '-y',
        outName,
      ]
      const code = await ffmpeg.exec(args, -1, { signal })
      if (code !== 0) {
        const err = new Error(`Original MP4 export failed (code ${code})`)
        err.stderrLines = [...stderrLines]
        throw err
      }
      const bytes = await readValidOutput()
      if (!bytes) {
        const err = new Error('Output MP4 is empty')
        err.code = 'START_OUT_OF_RANGE'
        err.stderrLines = [...stderrLines]
        throw err
      }
      runsOnInstance += 1
      onProgress?.({ stage: 'done', ratio: 1 })
      return {
        mp4Blob: new Blob([bytes], { type: 'video/mp4' }),
        bytes: bytes.byteLength,
        losslessCopy: false,
      }
    }
  } catch (err) {
    if (err && !err.stderrLines && stderrLines.length) {
      err.stderrLines = [...stderrLines]
    }
    terminateEncoder()
    throw err
  } finally {
    ffmpeg.off('log', logHandler)
    ffmpeg.off('progress', progressHandler)
    if (activeInstance === ffmpeg) {
      if (attached) await attached.cleanup()
      await ffmpeg.deleteFile(outName).catch(() => {})
    }
  }
}

/**
 * Export an animated WebP (libwebp_anim) or APNG clip from the same source slice using
 * the already-bundled @ffmpeg/core WASM encoders (zero extra WASM bundle download).
 */
export async function exportAnimatedClip({
  format = 'webp',
  mediaBytes,
  mediaFile,
  inputExt = 'mp4',
  trimOffsetSec = 0,
  durationSec = 5,
  width = 640,
  fps = 12,
  crop = null,
  signal,
  onProgress,
}) {
  const isApng = format === 'apng'
  const outName = isApng ? 'clip.apng' : 'clip.webp'
  const mimeType = isApng ? 'image/apng' : 'image/webp'
  const { ffmpeg } = await ensureLoaded(onProgress, signal)
  const ext = sanitizeExt(inputExt)
  const safeOffset = Math.max(0, Number(trimOffsetSec) || 0)
  const safeDur = Math.max(0.1, Number(durationSec) || 5)
  const safeWidth = Math.max(160, Math.min(960, Math.round(Number(width) || 640)))
  const safeFps = Math.max(5, Math.min(24, Math.round(Number(fps) || 12)))
  const hasCrop = Boolean(
    crop &&
    crop.w > 0.05 &&
    crop.h > 0.05 &&
    (crop.x > 0.005 || crop.y > 0.005 || crop.w < 0.995 || crop.h < 0.995)
  )

  const stderrLines = []
  const logHandler = ({ message }) => {
    if (!message) return
    stderrLines.push(String(message))
    if (stderrLines.length > 40) stderrLines.shift()
  }
  const progressHandler = ({ progress }) => {
    const clamped = Math.max(0, Math.min(1, Number(progress) || 0))
    onProgress?.({ stage: format, ratio: 0.15 + clamped * 0.8 })
  }
  ffmpeg.on('log', logHandler)
  ffmpeg.on('progress', progressHandler)

  let attached = null
  try {
    attached = await attachInputSource(ffmpeg, { mediaFile, mediaBytes, inputExt: ext, signal })
    const inPath = attached.inputPath

    const filters = []
    if (ext === 'gif') {
      filters.push(
        `trim=start=${safeOffset.toFixed(3)}:duration=${safeDur.toFixed(3)}`,
        'setpts=PTS-STARTPTS'
      )
    }
    if (hasCrop) {
      const cw = Math.max(0.05, Math.min(1, crop.w)).toFixed(4)
      const ch = Math.max(0.05, Math.min(1, crop.h)).toFixed(4)
      const cx = Math.max(0, Math.min(1 - Number(cw), crop.x)).toFixed(4)
      const cy = Math.max(0, Math.min(1 - Number(ch), crop.y)).toFixed(4)
      filters.push(`crop=iw*${cw}:ih*${ch}:iw*${cx}:ih*${cy}`)
    }
    filters.push(
      `fps=${safeFps}`,
      `scale='if(gte(iw,ih),min(${safeWidth},iw),-2)':'if(gte(iw,ih),-2,min(${safeWidth},ih))':flags=lanczos`
    )

    const codecArgs = isApng
      ? ['-f', 'apng', '-plays', '0', '-pred', 'mixed']
      : ['-c:v', 'libwebp_anim', '-lossless', '0', '-q:v', '78', '-compression_level', '4', '-loop', '0']

    const args = [
      ...(ext === 'gif'
        ? ['-i', inPath]
        : ['-ss', safeOffset.toFixed(3), '-i', inPath, '-t', safeDur.toFixed(3)]),
      '-vf',
      filters.join(','),
      '-an',
      ...codecArgs,
      '-y',
      outName,
    ]
    const code = await ffmpeg.exec(args, -1, { signal })
    if (code !== 0) {
      const err = new Error(`Animated ${format.toUpperCase()} export failed (code ${code})`)
      err.stderrLines = [...stderrLines]
      throw err
    }
    const data = await ffmpeg.readFile(outName, 'binary', { signal }).catch(() => null)
    const bytes = data ? (data instanceof Uint8Array ? data : new Uint8Array(data)) : null
    if (!bytes || bytes.byteLength < 64) {
      const err = new Error(`Output ${format.toUpperCase()} is empty`)
      err.code = 'START_OUT_OF_RANGE'
      err.stderrLines = [...stderrLines]
      throw err
    }
    runsOnInstance += 1
    onProgress?.({ stage: 'done', ratio: 1 })
    return {
      blob: new Blob([bytes], { type: mimeType }),
      bytes: bytes.byteLength,
      ext: isApng ? 'apng' : 'webp',
    }
  } catch (err) {
    if (err && !err.stderrLines && stderrLines.length) {
      err.stderrLines = [...stderrLines]
    }
    terminateEncoder()
    throw err
  } finally {
    ffmpeg.off('log', logHandler)
    ffmpeg.off('progress', progressHandler)
    if (activeInstance === ffmpeg) {
      if (attached) await attached.cleanup()
      await ffmpeg.deleteFile(outName).catch(() => {})
    }
  }
}
