import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseByteRange, parseSidxBox, resolveSliceByteRange } from '../src/amber/engine/sidxParser.js'
import { extractBilibiliInput, parseTimeInput } from '../src/amber/engine/timeFormat.js'

function buildSyntheticSidxV0({ timescale = 1000, firstOffset = 0, segments }) {
  const boxSize = 32 + segments.length * 12
  const buf = new ArrayBuffer(boxSize)
  const view = new DataView(buf)
  view.setUint32(0, boxSize)
  view.setUint32(4, 0x73696478) // 'sidx'
  view.setUint8(8, 0) // version 0
  view.setUint32(12, 1) // referenceId
  view.setUint32(16, timescale)
  view.setUint32(20, 0) // earliestPresentationTime
  view.setUint32(24, firstOffset)
  view.setUint16(28, 0)
  view.setUint16(30, segments.length)
  let off = 32
  for (const seg of segments) {
    view.setUint32(off, seg.size & 0x7fffffff)
    view.setUint32(off + 4, seg.duration)
    view.setUint32(off + 8, 0x80000000) // startsWithSap = 1
    off += 12
  }
  return new Uint8Array(buf)
}

test('sidx v0 parser resolves exact byte range and relative GOP trimOffsetSec', () => {
  // 4 segments of 4s each (0-4, 4-8, 8-12, 12-16)
  const raw = buildSyntheticSidxV0({
    timescale: 1000,
    firstOffset: 0,
    segments: [
      { size: 500_000, duration: 4000 },
      { size: 600_000, duration: 4000 },
      { size: 550_000, duration: 4000 },
      { size: 480_000, duration: 4000 },
    ],
  })
  const parsed = parseSidxBox(raw, 2999)
  assert.equal(parsed.segments.length, 4)
  assert.equal(parsed.segments[0].byteStart, 3000)
  assert.equal(parsed.segments[0].byteEnd, 502_999)

  // User wants 5.5s -> 10.5s: spans segment 1 (4-8s) and segment 2 (8-12s)
  // Relative trimOffsetSec MUST be 5.5 - 4.0 = 1.5s!
  const slice = resolveSliceByteRange(parsed.segments, 5.5, 10.5)
  assert.equal(slice.firstIndex, 1)
  assert.equal(slice.lastIndex, 2)
  assert.equal(slice.byteStart, 503_000)
  assert.equal(slice.byteEnd, 503_000 + 600_000 + 550_000 - 1)
  assert.equal(slice.segmentStartSec, 4)
  assert.equal(slice.trimOffsetSec, 1.5)
  assert.equal(slice.clipDurationSec, 5.0)
})

test('Byte range & Bilibili URL/time parsers handle standard and edge formats', () => {
  assert.deepEqual(parseByteRange('0-987'), { start: 0, end: 987 })
  assert.throws(() => parseByteRange('900-100'))
  assert.equal(parseTimeInput('01:23.5'), 83.5)
  assert.equal(parseTimeInput('1:02:03'), 3723)
  assert.equal(parseTimeInput('42'), 42)
  assert.equal(parseTimeInput('01:75'), null)

  assert.deepEqual(extractBilibiliInput('https://www.bilibili.com/video/BV1xx411c7mD?p=3&t=65'), {
    kind: 'bvid',
    bvid: 'BV1xx411c7mD',
    page: 3,
    startSec: 65,
  })
  assert.deepEqual(extractBilibiliInput('https://b23.tv/abcXYZ1'), {
    kind: 'b23',
    url: 'https://b23.tv/abcXYZ1',
  })
})
