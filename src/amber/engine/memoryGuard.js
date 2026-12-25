export const PRESETS = {
  meme: { id: 'meme', width: 480, fps: 10, bayerScale: 4, maxColors: 128 },
  amber: { id: 'amber', width: 640, fps: 12, bayerScale: 3, maxColors: 192 },
  hd: { id: 'hd', width: 720, fps: 20, bayerScale: 2, maxColors: 256 },
}

export const COMMUNITY_MAX_GIF_BYTES = 8 * 1024 * 1024 // 8 MiB hard community upload cap
export const COMPACT_SHARE_GIF_BYTES = 2 * 1024 * 1024 // 2 MiB chat / comment friendly size
export const WECHAT_EMOJI_GIF_BYTES = 1 * 1024 * 1024 // 1 MiB WeChat custom sticker cap
export const LONG_CLIP_HINT_SECONDS = 10

export function isMobileDeviceEnv() {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent || ''
  const isIPadOS = navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1
  if (/Android|iPhone|iPad|iPod|Mobile|HarmonyOS/i.test(ua) || isIPadOS) return true
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(max-width: 720px) and (pointer: coarse)').matches
  }
  return false
}

export function isInAppBrowserEnv() {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent || ''
  return /MicroMessenger|QQ\/|MQQBrowser.*TBS|Weibo|BiliApp|BytedanceWebview|Douyin/i.test(ua)
}

export function isMobileOrSafariEnv() {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent || ''
  const isSafari = /Safari/i.test(ua) && !/Chrome|Chromium|Edg|OPR|Firefox/i.test(ua)
  return isMobileDeviceEnv() || isSafari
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

  const estimatedMB = Math.round(75 + (pixelFrames / 1e6) * 2.1)
  const warnLimit = isMobileOrSafari ? 4.5e7 : 1.5e8
  const highLimit = isMobileOrSafari ? 7.5e7 : 2.6e8

  let risk = 'safe'
  let suggestedPreset = null
  if (pixelFrames >= highLimit) {
    risk = 'high'
    suggestedPreset = 'meme'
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

/**
 * Closed-loop monotonic compression solver that ALWAYS steps down parameters
 * proportionally to `targetBytes / currentBytes`, preventing any compression plateau
 * above 8 MiB (or 2 MiB) on long or high-motion clips.
 */
export function solveAdaptiveGifPreset({
  currentWidth = 480,
  currentFps = 10,
  currentMaxColors = 256,
  currentBayerScale = 3,
  currentBytes = 10 * 1024 * 1024,
  targetBytes = Math.round(7.4 * 1024 * 1024),
}) {
  const curW = Math.max(160, Number(currentWidth) || 480)
  const curF = Math.max(5, Number(currentFps) || 10)
  const curC = Math.max(48, Number(currentMaxColors) || 256)
  const curB = Math.max(2, Number(currentBayerScale) || 3)

  const rawRatio = targetBytes / Math.max(1, Number(currentBytes) || targetBytes * 1.4)
  const ratio = Math.max(0.14, Math.min(0.82, rawRatio))

  // Palette & dithering savings first (preserves spatial sharpness as much as possible)
  let nextColors = curC
  let nextBayer = curB
  let colorGain = 1.0

  if (curC > 128 && ratio < 0.78) {
    nextColors = ratio < 0.42 ? 96 : 128
    nextBayer = Math.max(curB, 4)
    colorGain = nextColors === 96 ? 0.68 : 0.76
  } else if (curC > 80 && ratio < 0.75) {
    nextColors = ratio < 0.45 ? 64 : 80
    nextBayer = Math.max(curB, 5)
    colorGain = 0.78
  } else if (curC > 48) {
    nextColors = 48
    nextBayer = 6 // 6 = dither=none (eliminates Bayer pattern LZW entropy!)
    colorGain = 0.74
  } else {
    nextColors = 48
    nextBayer = 6
    colorGain = 0.92
  }

  const remainingRatio = Math.min(0.88, ratio / colorGain)
  const fpsFactor = remainingRatio < 0.45 ? 0.72 : remainingRatio < 0.7 ? 0.82 : 0.9
  let nextFps = Math.max(5, Math.round(curF * fpsFactor))
  if (nextFps >= curF && curF > 5 && remainingRatio < 0.85) {
    nextFps = curF - 1
  }

  const actualFpsGain = nextFps / curF
  // GIF LZW bytes scale roughly with width^1.65 (area^0.825)
  const widthFactor = Math.pow(Math.max(0.18, remainingRatio / Math.max(0.35, actualFpsGain)), 1 / 1.65)
  let nextWidth = Math.max(160, Math.round((curW * widthFactor) / 16) * 16)

  // Guarantee strict monotonic progress on every single invocation until absolute floor
  if (nextWidth >= curW && nextFps >= curF && nextColors >= curC && nextBayer <= curB && curW > 160) {
    nextWidth = Math.max(160, curW - 32)
  }

  return {
    id: 'custom',
    width: nextWidth,
    fps: nextFps,
    bayerScale: nextBayer,
    maxColors: nextColors,
    atFloor: nextWidth <= 160 && nextFps <= 5 && nextColors <= 48 && nextBayer >= 6,
  }
}

export function pickSaferUploadPreset(presetOrOptions, currentBytesArg) {
  // Backward-compatible signature: pickSaferUploadPreset('hd', bytes)
  if (typeof presetOrOptions === 'string' || !presetOrOptions) {
    const presetId = presetOrOptions || 'amber'
    const bytes = Number(currentBytesArg) || 10 * 1024 * 1024
    if (presetId === 'hd') {
      return bytes > COMMUNITY_MAX_GIF_BYTES * 2 ? PRESETS.meme : PRESETS.amber
    }
    if (presetId === 'amber' && bytes <= COMMUNITY_MAX_GIF_BYTES * 1.45) {
      return PRESETS.meme
    }
    const base = PRESETS[presetId] || { width: 384, fps: 8, maxColors: 128, bayerScale: 4 }
    return solveAdaptiveGifPreset({
      currentWidth: base.width,
      currentFps: base.fps,
      currentMaxColors: base.maxColors || 256,
      currentBayerScale: base.bayerScale || 3,
      currentBytes: bytes,
      targetBytes: Math.round(7.4 * 1024 * 1024),
    })
  }

  const {
    currentPresetId,
    currentWidth = 480,
    currentFps = 10,
    currentMaxColors = 256,
    currentBayerScale = 3,
    currentBytes = 10 * 1024 * 1024,
    targetBytes = Math.round(7.4 * 1024 * 1024),
  } = presetOrOptions

  if (currentPresetId === 'hd' && currentBytes <= COMMUNITY_MAX_GIF_BYTES * 1.45) {
    return PRESETS.amber
  }
  if (currentPresetId === 'amber' && currentBytes <= COMMUNITY_MAX_GIF_BYTES * 1.35) {
    return PRESETS.meme
  }
  return solveAdaptiveGifPreset({
    currentWidth,
    currentFps,
    currentMaxColors,
    currentBayerScale,
    currentBytes,
    targetBytes,
  })
}

export function pickCompactSharePreset({
  currentWidth = 480,
  currentFps = 10,
  currentMaxColors = 256,
  currentBayerScale = 3,
  currentBytes = 4 * 1024 * 1024,
  targetBytes = Math.round(1.85 * 1024 * 1024),
}) {
  return solveAdaptiveGifPreset({
    currentWidth,
    currentFps,
    currentMaxColors,
    currentBayerScale,
    currentBytes,
    targetBytes,
  })
}

export function pickWechatEmojiPreset({
  currentWidth = 480,
  currentFps = 10,
  currentMaxColors = 128,
  currentBayerScale = 4,
  currentBytes = 2 * 1024 * 1024,
  targetBytes = Math.round(0.9 * 1024 * 1024),
}) {
  return solveAdaptiveGifPreset({
    currentWidth,
    currentFps,
    currentMaxColors,
    currentBayerScale,
    currentBytes,
    targetBytes,
  })
}
