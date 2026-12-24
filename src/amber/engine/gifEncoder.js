// Local ffmpeg.wasm two-pass palette GIF encoder with:
// - Same-origin worker & JS loader (/vendor/ffmpeg/...) to avoid cross-origin Worker SecurityError
// - Cross-origin .wasm binary hosting (media.alicebyte.com/vendor/ffmpeg/...) with local dev fallback
// - Automatic multi-thread (SharedArrayBuffer) vs single-thread core selection
// - Explicit worker termination & object URL cleanup to prevent 32-bit WASM OOM leaks

import { FFmpeg } from '@ffmpeg/ffmpeg'

const DEFAULT_WASM_CDN = '/api/vendor/ffmpeg'

let activeInstance = null
let activeMode = null
let runsOnInstance = 0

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
  if (activeInstance) {
    try {
      activeInstance.terminate()
    } catch {}
    activeInstance = null
    activeMode = null
    runsOnInstance = 0
  }
}

async function ensureLoaded(onProgress, signal) {
  const wantMt = canUseMultiThread()
  const mode = wantMt ? 'mt' : 'st'

  // Recycle worker after 3 encodes to guarantee zero 32-bit WASM heap fragmentation.
  if (activeInstance && (activeMode !== mode || runsOnInstance >= 3)) {
    terminateEncoder()
  }
  if (activeInstance?.loaded) return { ffmpeg: activeInstance, multiThread: wantMt }

  const ffmpeg = new FFmpeg()
  const origin = window.location.origin
  const wasmBase = resolveWasmBase()

  onProgress?.({ stage: 'wasm', ratio: 0.08 })
  try {
    await ffmpeg.load(
      {
        classWorkerURL: `${origin}/vendor/ffmpeg/worker.js`,
        coreURL: `${origin}/vendor/ffmpeg/${mode}/ffmpeg-core.js`,
        wasmURL: `${wasmBase}/${mode}/ffmpeg-core.wasm`,
      },
      { signal }
    )
    activeInstance = ffmpeg
    activeMode = mode
    runsOnInstance = 0
    return { ffmpeg, multiThread: wantMt }
  } catch (err) {
    try {
      ffmpeg.terminate()
    } catch {}
    // Fallback from multi-thread to single-thread automatically if mt fails
    if (wantMt && err?.name !== 'AbortError') {
      const fallback = new FFmpeg()
      await fallback.load(
        {
          classWorkerURL: `${origin}/vendor/ffmpeg/worker.js`,
          coreURL: `${origin}/vendor/ffmpeg/st/ffmpeg-core.js`,
          wasmURL: `${wasmBase}/st/ffmpeg-core.wasm`,
        },
        { signal }
      )
      activeInstance = fallback
      activeMode = 'st'
      runsOnInstance = 0
      return { ffmpeg: fallback, multiThread: false }
    }
    throw err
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
    const posterBlob = await new Promise((resolve) =>
      canvas.toBlob((blob) => resolve(blob), 'image/webp', 0.84)
    )
    return { posterBlob, width, height }
  } catch {
    return null
  } finally {
    URL.revokeObjectURL(url)
  }
}

/**
 * Encode an in-memory MP4/M4S clip into a 2-pass palette GIF + first-frame WebP poster.
 */
export async function encodeClipToGif({
  mediaBytes,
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
  const inputName = 'clip.mp4'
  const paletteName = 'palette.png'
  const outputName = 'output.gif'

  const filters = []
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
  filters.push(`scale=${width}:-1:flags=lanczos`)
  const baseFilter = filters.join(',')

  const ssArgs = [
    '-ss',
    Math.max(0, trimOffsetSec).toFixed(3),
    '-t',
    Math.max(0.1, durationSec).toFixed(3),
  ]

  let currentPass = 1
  const progressHandler = ({ progress }) => {
    const clamped = Math.max(0, Math.min(1, Number(progress) || 0))
    if (currentPass === 1) {
      onProgress?.({ stage: 'palette', ratio: 0.15 + clamped * 0.35 })
    } else {
      onProgress?.({ stage: 'encode', ratio: 0.5 + clamped * 0.45 })
    }
  }
  ffmpeg.on('progress', progressHandler)

  try {
    // Pass transfer: false so caller retains the in-memory MP4 slice for instant re-trim/re-crop!
    await ffmpeg.writeFile(inputName, mediaBytes, { signal, transfer: false })

    // Pass 1: Extract bespoke 256-color palette weighted toward motion (stats_mode=diff)
    currentPass = 1
    onProgress?.({ stage: 'palette', ratio: 0.15 })
    const p1Code = await ffmpeg.exec(
      [
        ...ssArgs,
        '-i',
        inputName,
        '-an',
        '-vf',
        `${baseFilter},palettegen=max_colors=${Math.max(32, Math.min(256, Number(maxColors) || 256))}:stats_mode=diff`,
        '-y',
        paletteName,
      ],
      -1,
      { signal }
    )
    if (p1Code !== 0) throw new Error(`Palette generation failed (code ${p1Code})`)

    // Pass 2: Apply palette (switches to dither=none at extreme compression bayerScale >= 6 to cut LZW noise)
    currentPass = 2
    onProgress?.({ stage: 'encode', ratio: 0.52 })
    const paletteUseExpr =
      Number(bayerScale) >= 6
        ? 'paletteuse=dither=none'
        : `paletteuse=dither=bayer:bayer_scale=${bayerScale}`
    const p2Code = await ffmpeg.exec(
      [
        ...ssArgs,
        '-i',
        inputName,
        '-i',
        paletteName,
        '-an',
        '-lavfi',
        `${baseFilter}[x];[x][1:v]${paletteUseExpr}`,
        '-y',
        outputName,
      ],
      -1,
      { signal }
    )
    if (p2Code !== 0) throw new Error(`GIF encoding failed (code ${p2Code})`)

    const gifData = await ffmpeg.readFile(outputName, 'binary', { signal })
    const gifBytes = gifData instanceof Uint8Array ? gifData : new Uint8Array(gifData)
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
    // Always terminate WASM worker on abort or runtime error to immediately reclaim memory.
    terminateEncoder()
    throw err
  } finally {
    ffmpeg.off('progress', progressHandler)
    if (activeInstance?.loaded) {
      for (const f of [inputName, paletteName, outputName]) {
        try {
          await activeInstance.deleteFile(f)
        } catch {}
      }
    }
  }
}
