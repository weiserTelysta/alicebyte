import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  COMMUNITY_MAX_GIF_BYTES,
  PRESETS,
  WECHAT_EMOJI_GIF_BYTES,
  estimateEncodeLoad,
  isMobileOrSafariEnv,
  pickSaferUploadPreset,
  pickWechatEmojiPreset,
} from '../src/amber/engine/memoryGuard.js'

test('Memory soft guardrail flags heavy 720p@20fps long clips without blocking short clips', () => {
  const shortAmber = estimateEncodeLoad({ durationSec: 5, width: 640, fps: 12, isMobileOrSafari: false })
  assert.equal(shortAmber.risk, 'safe')

  const longHdDesktop = estimateEncodeLoad({
    durationSec: 45,
    width: 720,
    fps: 20,
    isMobileOrSafari: false,
  })
  assert.equal(longHdDesktop.risk, 'high')
  assert.equal(longHdDesktop.suggestedPreset, 'meme')

  const mediumMobile = estimateEncodeLoad({
    durationSec: 18,
    width: 720,
    fps: 20,
    isMobileOrSafari: true,
  })
  assert.equal(mediumMobile.risk, 'high')
})

test('Safer upload preset steps down progressively for >8MB GIFs and never plateaus above floor', () => {
  assert.equal(pickSaferUploadPreset('hd', COMMUNITY_MAX_GIF_BYTES + 1000).id, 'amber')
  assert.equal(pickSaferUploadPreset('amber', COMMUNITY_MAX_GIF_BYTES + 1000).id, 'meme')
  assert.equal(pickSaferUploadPreset('meme', COMMUNITY_MAX_GIF_BYTES + 1000).id, 'custom')

  // Simulate a stubborn high-entropy fighting-game clip that stays > 8 MB across multiple passes:
  // every single pass MUST strictly decrease width, fps, or maxColors until reaching the 160px/5fps/48-color floor.
  let state = {
    currentPresetId: 'custom',
    currentWidth: 384,
    currentFps: 8,
    currentMaxColors: 128,
    currentBayerScale: 4,
    currentBytes: 9.6 * 1024 * 1024,
  }
  for (let step = 0; step < 5; step++) {
    const next = pickSaferUploadPreset(state)
    const shrunk =
      next.width < state.currentWidth ||
      next.fps < state.currentFps ||
      next.maxColors < state.currentMaxColors ||
      next.bayerScale > state.currentBayerScale
    assert.ok(shrunk || next.atFloor, `Compression plateaued on step ${step}`)
    state = {
      currentPresetId: next.id,
      currentWidth: next.width,
      currentFps: next.fps,
      currentMaxColors: next.maxColors,
      currentBayerScale: next.bayerScale,
      currentBytes: 8.8 * 1024 * 1024,
    }
    if (next.atFloor) break
  }
  assert.equal(PRESETS.meme.maxColors, 128)
  assert.equal(PRESETS.meme.bayerScale, 4)
  assert.equal(PRESETS.amber.maxColors, 192)
  assert.equal(PRESETS.hd.maxColors, 256)
  assert.equal(PRESETS.hd.bayerScale, 2)

  const wechatStep = pickWechatEmojiPreset({
    currentWidth: 480,
    currentFps: 10,
    currentMaxColors: 128,
    currentBayerScale: 4,
    currentBytes: WECHAT_EMOJI_GIF_BYTES * 1.8,
  })
  assert.ok(wechatStep.width < 480 || wechatStep.maxColors < 128 || wechatStep.fps < 10)
})

test('iPadOS desktop user agents are treated as mobile', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  try {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        platform: 'MacIntel',
        maxTouchPoints: 5,
      },
    })
    assert.equal(isMobileOrSafariEnv(), true)

    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        platform: 'MacIntel',
        maxTouchPoints: 0,
      },
    })
    assert.equal(isMobileOrSafariEnv(), false)
  } finally {
    if (original) Object.defineProperty(globalThis, 'navigator', original)
  }
})
