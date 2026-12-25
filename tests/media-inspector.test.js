import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  classifyEncodeError,
  formatMediaError,
  inspectLocalFileHeader,
  reconcileClipRange,
} from '../src/amber/engine/mediaInspector.js'

const enc = (str) => new TextEncoder().encode(str)

test('inspectLocalFileHeader detects containers by magic bytes even when renamed', () => {
  // MP4 ftyp
  const mp4 = new Uint8Array([0x00, 0x00, 0x00, 0x18, ...enc('ftypisom')])
  assert.deepEqual(inspectLocalFileHeader(mp4, 'clip.mp4', 1024), {
    ok: true,
    ext: 'mp4',
    tier: 'native',
    detectedMime: 'video/mp4',
  })

  // QuickTime MOV
  const mov = new Uint8Array([0x00, 0x00, 0x00, 0x14, ...enc('ftypqt  ')])
  assert.equal(inspectLocalFileHeader(mov, 'screen.mov', 2048).ext, 'mov')

  // MKV renamed as .mp4 -> corrected to mkv transcode tier!
  const mkv = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, ...enc('\x00\x00matroska')])
  const mkvRes = inspectLocalFileHeader(mkv, 'obs-renamed.mp4', 4096)
  assert.equal(mkvRes.ok, true)
  assert.equal(mkvRes.ext, 'mkv')
  assert.equal(mkvRes.tier, 'transcode')

  // WebM EBML
  const webm = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, ...enc('\x00\x00webm')])
  assert.equal(inspectLocalFileHeader(webm, 'clip.webm', 4096).ext, 'webm')

  // FLV, AVI, GIF, WMV, TS
  assert.equal(inspectLocalFileHeader(enc('FLV\x01\x05\x00'), 'old.flv', 512).ext, 'flv')
  assert.equal(inspectLocalFileHeader(enc('RIFF\x00\x00\x00\x00AVI '), 'a.avi', 512).ext, 'avi')
  assert.equal(inspectLocalFileHeader(enc('GIF89a\x02\x00'), 'big.gif', 512).tier, 'gif')
  assert.equal(
    inspectLocalFileHeader(new Uint8Array([0x30, 0x26, 0xb2, 0x75, 0x8e, 0x66, 0xcf, 0x11]), 'v.wmv', 512)
      .ext,
    'wmv'
  )
  assert.equal(inspectLocalFileHeader(new Uint8Array([0x47, 0x40, 0x00, 0x10]), 'live.ts', 512).ext, 'ts')
})

test('inspectLocalFileHeader rejects empty, images, audio, text masquerades, RMVB, and encrypted caches', () => {
  assert.equal(inspectLocalFileHeader(new Uint8Array(), 'a.mp4', 0).errorCode, 'EMPTY_FILE')
  assert.equal(
    inspectLocalFileHeader(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]), 'pic.png', 900)
      .errorCode,
    'NOT_A_VIDEO'
  )
  assert.equal(
    inspectLocalFileHeader(enc('hello world this is plain text masquerading as mp4'), 'fake.mp4', 100)
      .errorCode,
    'NOT_A_VIDEO'
  )
  assert.equal(inspectLocalFileHeader(enc('ID3\x04\x00\x00'), 'song.mp3', 1000).errorCode, 'AUDIO_ONLY')
  assert.equal(
    inspectLocalFileHeader(new Uint8Array([0x2e, 0x52, 0x4d, 0x46, 0x00]), 'old.rmvb', 1000).errorCode,
    'UNSUPPORTED_RMVB'
  )
  assert.equal(
    inspectLocalFileHeader(enc('000000000\x00\x00\x00\x18ftyp'), 'cache.m4s', 1000).errorCode,
    'ENCRYPTED_CACHE'
  )
})

test('reconcileClipRange auto-clamps default 00:10-00:15 on short clips and errors on explicit user overflow', () => {
  const auto = reconcileClipRange({
    startSec: 10,
    endSec: 15,
    mediaDurationSec: 6.2,
    userEditedTime: false,
  })
  assert.equal(auto.ok, true)
  assert.equal(auto.adjusted, true)
  assert.equal(auto.startSec, 0)
  assert.equal(auto.endSec, 5)

  const ultraShort = reconcileClipRange({
    startSec: 10,
    endSec: 15,
    mediaDurationSec: 3.4,
    userEditedTime: false,
  })
  assert.equal(ultraShort.ok, true)
  assert.equal(ultraShort.startSec, 0)
  assert.equal(ultraShort.endSec, 3.4)

  const manualOverflow = reconcileClipRange({
    startSec: 40,
    endSec: 45,
    mediaDurationSec: 12,
    userEditedTime: true,
  })
  assert.equal(manualOverflow.ok, false)
  assert.equal(manualOverflow.errorCode, 'START_OUT_OF_RANGE')
})

test('classifyEncodeError maps ffmpeg stderr diagnostics cleanly across locales', () => {
  assert.equal(
    classifyEncodeError(new Error('RuntimeError: memory access out of bounds')).code,
    'OUT_OF_MEMORY'
  )
  assert.equal(
    classifyEncodeError(new Error('code 1'), ['[mov,mp4] moov atom not found']).code,
    'MOOV_MISSING'
  )
  assert.equal(
    classifyEncodeError(new Error('code 1'), ['Output file does not contain any stream']).code,
    'NO_VIDEO_STREAM'
  )
  assert.equal(
    classifyEncodeError(new Error('code 1'), ['Output file is empty, nothing was encoded']).code,
    'START_OUT_OF_RANGE'
  )
  assert.equal(
    classifyEncodeError(new Error('code 1'), ['Invalid data found when processing input']).code,
    'UNSUPPORTED_CODEC'
  )
  assert.ok(
    formatMediaError('START_OUT_OF_RANGE', 'zh', { startSec: 40, mediaDurationSec: 12 }).includes('00:12')
  )
  assert.ok(formatMediaError('OUT_OF_MEMORY', 'en').includes('480p'))
  assert.ok(formatMediaError('UNSUPPORTED_RMVB', 'ja').includes('RMVB'))
})
