import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  COMMUNITY_MAX_GIF_BYTES,
  estimateEncodeLoad,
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
