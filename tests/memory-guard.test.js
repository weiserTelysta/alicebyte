import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  COMMUNITY_MAX_GIF_BYTES,
  estimateEncodeLoad,
  isMobileOrSafariEnv,
  pickSaferUploadPreset,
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

test('Safer upload preset steps down progressively for >8MB GIFs', () => {
  assert.equal(pickSaferUploadPreset('hd', COMMUNITY_MAX_GIF_BYTES + 1000).id, 'amber')
  assert.equal(pickSaferUploadPreset('amber', COMMUNITY_MAX_GIF_BYTES + 1000).id, 'meme')
  assert.equal(pickSaferUploadPreset('meme', COMMUNITY_MAX_GIF_BYTES + 1000).id, 'custom')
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
