export const PRESETS = {
  meme: { id: 'meme', width: 480, fps: 10, bayerScale: 3 },
  amber: { id: 'amber', width: 640, fps: 12, bayerScale: 3 },
  hd: { id: 'hd', width: 720, fps: 20, bayerScale: 2 },
}

export const COMMUNITY_MAX_GIF_BYTES = 8 * 1024 * 1024 // 8 MiB hard community upload cap
export const COMPACT_SHARE_GIF_BYTES = 2 * 1024 * 1024 // 2 MiB chat / comment friendly size
export const LONG_CLIP_HINT_SECONDS = 10

export function isMobileOrSafariEnv() {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent || ''
  // iPadOS 13+ requests desktop sites with a macOS user agent and no "Mobile"
  // token, so touch support is the only reliable way to spot an iPad.
  const isIPadOS = navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1
  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || isIPadOS
  const isSafari = /Safari/i.test(ua) && !/Chrome|Chromium|Edg|OPR|Firefox/i.test(ua)
  return isMobile || isSafari
}

/**
 * Estimate 32-bit ffmpeg.wasm memory workload without imposing a hard local duration cutoff.
 * Returns a soft guardrail warning when pixel-frame budget approaches browser OOM limits.
 */
export function estimateEncodeLoad({
  durationSec,
  width,
  fps,
  aspectRatio = 16 / 9,
  isMobileOrSafari = false,
}) {
  const safeDuration = Math.max(0.1, Number(durationSec) || 0.1)
  const safeWidth = Math.max(120, Number(width) || 640)
  const safeFps = Math.max(1, Number(fps) || 12)
  const height = Math.round(safeWidth / Math.max(0.5, aspectRatio))
  const totalFrames = Math.ceil(safeDuration * safeFps)
  const pixelFrames = totalFrames * safeWidth * height

  // Empirical memory model for 2-pass palettegen/paletteuse in 32-bit WASM:
  // base runtime (~70 MB) + decode/filter ring buffers + palette histogram scratch
  const estimatedMB = Math.round(75 + (pixelFrames / 1e6) * 2.1)
  const warnLimit = isMobileOrSafari ? 4.5e7 : 1.5e8
  const highLimit = isMobileOrSafari ? 7.5e7 : 2.6e8

  let risk = 'safe'
  let suggestedPreset = null
  if (pixelFrames >= highLimit) {
    risk = 'high'
    suggestedPreset = safeWidth > 480 || safeFps > 10 ? 'meme' : 'meme'
  } else if (pixelFrames >= warnLimit) {
    risk = 'warn'
    suggestedPreset = safeWidth >= 720 || safeFps >= 20 ? 'amber' : 'meme'
  }

  return {
    risk,
    estimatedMB,
    pixelFrames,
    totalFrames,
    suggestedPreset,
  }
}

export function pickSaferUploadPreset(currentPresetId, currentBytes) {
  if (currentPresetId === 'hd') {
    return currentBytes > COMMUNITY_MAX_GIF_BYTES * 2 ? PRESETS.meme : PRESETS.amber
  }
  if (currentPresetId === 'amber') {
    return PRESETS.meme
  }
  return { id: 'custom', width: 384, fps: 8, bayerScale: 4, maxColors: 128 }
}

/**
 * Estimate compact encoding settings to shrink an existing GIF under a target byte budget (e.g. 2 MB).
 */
export function pickCompactSharePreset({
  currentWidth = 480,
  currentFps = 10,
  currentBytes = 4 * 1024 * 1024,
  targetBytes = Math.round(1.85 * 1024 * 1024),
}) {
  const ratio = Math.max(0.18, Math.min(0.85, targetBytes / Math.max(1, currentBytes)))
  // Reducing colors 256->128 saves ~22% and bayer_scale=4->5 saves ~8%; let width & fps cover the rest
  const residual = Math.min(1, ratio / 0.72)
  const fpsScale = residual < 0.5 ? 0.75 : 0.85
  const nextFps = Math.max(6, Math.min(10, Math.round(currentFps * fpsScale)))
  const widthScale = Math.sqrt(Math.max(0.2, residual / (nextFps / Math.max(1, currentFps))))
  const rawWidth = Math.round((currentWidth * widthScale) / 16) * 16
  const nextWidth = Math.max(240, Math.min(480, rawWidth))
  return {
    id: 'custom',
    width: nextWidth,
    fps: nextFps,
    bayerScale: ratio < 0.45 ? 5 : 4,
    maxColors: ratio < 0.45 ? 96 : 128,
  }
}
