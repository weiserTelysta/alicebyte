import assert from 'node:assert/strict'
import test from 'node:test'
import {
  DASH_SESSION_TTL_MS,
  assembleDashClip,
  isDashSessionReusable,
  planMissingSegmentSpans,
  storeFetchedSpan,
} from '../src/amber/engine/dashCache.js'

const fakeSegments = [
  { index: 0, byteStart: 100, byteEnd: 199, byteLength: 100, startSec: 30, endSec: 35 },
  { index: 1, byteStart: 200, byteEnd: 299, byteLength: 100, startSec: 35, endSec: 40 },
  { index: 2, byteStart: 300, byteEnd: 399, byteLength: 100, startSec: 40, endSec: 45 },
  { index: 3, byteStart: 400, byteEnd: 499, byteLength: 100, startSec: 45, endSec: 50 },
  { index: 4, byteStart: 500, byteEnd: 599, byteLength: 100, startSec: 50, endSec: 55 },
]

function makeBytes(len, fill) {
  return new Uint8Array(len).fill(fill)
}

test('DASH cache reuses subset ranges with zero fetches and merges incremental head/tail expansions', () => {
  const cached = new Map()
  const initBytes = makeBytes(32, 0xaa)

  // Initial 40-45s -> needs segment [2]
  const firstSpans = planMissingSegmentSpans(fakeSegments, 2, 2, cached)
  assert.deepEqual(firstSpans, [{ firstIndex: 2, lastIndex: 2, byteStart: 300, byteEnd: 399 }])
  storeFetchedSpan(fakeSegments, firstSpans[0], makeBytes(100, 0x22), cached)

  // Expand tail: 40-50s -> needs segments [2..3]; only segment [3] should be fetched!
  const tailSpans = planMissingSegmentSpans(fakeSegments, 2, 3, cached)
  assert.deepEqual(tailSpans, [{ firstIndex: 3, lastIndex: 3, byteStart: 400, byteEnd: 499 }])
  storeFetchedSpan(fakeSegments, tailSpans[0], makeBytes(100, 0x33), cached)

  // Narrow subset: 42-47s -> needs segments [2..3]; ZERO network fetches!
  const subsetSpans = planMissingSegmentSpans(fakeSegments, 2, 3, cached)
  assert.deepEqual(subsetSpans, [])

  // Expand head: 35-45s -> needs segments [1..2]; only segment [1] should be fetched!
  const headSpans = planMissingSegmentSpans(fakeSegments, 1, 2, cached)
  assert.deepEqual(headSpans, [{ firstIndex: 1, lastIndex: 1, byteStart: 200, byteEnd: 299 }])
  storeFetchedSpan(fakeSegments, headSpans[0], makeBytes(100, 0x11), cached)

  // Assemble init + seg[1] + seg[2]
  const assembled = assembleDashClip(initBytes, 1, 2, cached)
  assert.equal(assembled.byteLength, 32 + 100 + 100)
  assert.equal(assembled[0], 0xaa)
  assert.equal(assembled[32], 0x11)
  assert.equal(assembled[132], 0x22)
})

test('DASH cache evicts farthest segments when cap is exceeded and validates session TTL/identity', () => {
  const cached = new Map()
  // Store 0, 1, 2 with tight 250-byte cap anchored on [2..2] -> seg 0 must be evicted first
  storeFetchedSpan(fakeSegments, { firstIndex: 0, lastIndex: 1 }, makeBytes(200, 1), cached, {
    anchorStart: 0,
    anchorEnd: 1,
    maxBytes: 250,
  })
  storeFetchedSpan(fakeSegments, { firstIndex: 2, lastIndex: 2 }, makeBytes(100, 2), cached, {
    anchorStart: 2,
    anchorEnd: 2,
    maxBytes: 250,
  })
  assert.equal(cached.has(0), false)
  assert.equal(cached.has(1), true)
  assert.equal(cached.has(2), true)

  const session = {
    bvid: 'BV1KMNq6cE7m',
    cid: 12345,
    initBytes: makeBytes(16, 1),
    parsedSidx: { segments: fakeSegments },
    createdAt: 1_000_000,
  }
  assert.equal(isDashSessionReusable(session, 'BV1KMNq6cE7m', 12345, 1_000_000 + 1000), true)
  assert.equal(isDashSessionReusable(session, 'BV1KMNq6cE7m', 99999, 1_000_000 + 1000), false)
  assert.equal(
    isDashSessionReusable(session, 'BV1KMNq6cE7m', 12345, 1_000_000 + DASH_SESSION_TTL_MS + 1),
    false
  )
})

test('DASH cache rejects mismatched byte-range payloads without mutating cached segments', () => {
  const cached = new Map()
  // Oversized HTTP 200 payload instead of exact 100-byte range must throw and leave cache clean
  assert.throws(
    () => storeFetchedSpan(fakeSegments, { firstIndex: 2, lastIndex: 2 }, makeBytes(250, 0xff), cached),
    /Unexpected DASH span byte length/
  )
  assert.equal(cached.size, 0)

  // Undersized truncated payload must also throw without partial writes
  assert.throws(
    () => storeFetchedSpan(fakeSegments, { firstIndex: 1, lastIndex: 2 }, makeBytes(150, 0xaa), cached),
    /Unexpected DASH span byte length/
  )
  assert.equal(cached.size, 0)
})
