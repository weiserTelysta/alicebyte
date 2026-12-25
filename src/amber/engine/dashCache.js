// In-memory DASH video session & segment byte pool cache for Cyber Amber.
// Eliminates redundant getVideoMeta/getPlayInfo/sidx/Range requests when adjusting timestamps
// on the same Bilibili video (both subset narrows like 40-50 -> 42-47 and window expansions
// like 40-45 -> 40-50 or 35-45).

export const DASH_SESSION_TTL_MS = 15 * 60 * 1000
export const DASH_SEGMENT_CACHE_MAX_BYTES = 32 * 1024 * 1024

/**
 * Given parsed sidx `segments`, target `[firstIndex, lastIndex]`, and a Map<index, Uint8Array>,
 * groups contiguous uncached segments into minimal HTTP Range fetch spans.
 */
export function planMissingSegmentSpans(segments, firstIndex, lastIndex, cachedSegments) {
  const spans = []
  let runStart = -1

  for (let i = firstIndex; i <= lastIndex; i++) {
    const hit = cachedSegments?.has(i)
    if (!hit && runStart < 0) {
      runStart = i
    } else if (hit && runStart >= 0) {
      spans.push({
        firstIndex: runStart,
        lastIndex: i - 1,
        byteStart: segments[runStart].byteStart,
        byteEnd: segments[i - 1].byteEnd,
      })
      runStart = -1
    }
  }
  if (runStart >= 0) {
    spans.push({
      firstIndex: runStart,
      lastIndex,
      byteStart: segments[runStart].byteStart,
      byteEnd: segments[lastIndex].byteEnd,
    })
  }
  return spans
}

/**
 * Splits a fetched contiguous byte span into per-segment Uint8Array views and inserts them into
 * `cachedSegments`, evicting segments farthest from `[anchorStart, anchorEnd]` if total cached
 * bytes exceed `maxBytes`.
 */
export function storeFetchedSpan(
  segments,
  span,
  bytes,
  cachedSegments,
  {
    anchorStart = span.firstIndex,
    anchorEnd = span.lastIndex,
    maxBytes = DASH_SEGMENT_CACHE_MAX_BYTES,
  } = {}
) {
  let expectedLen = 0
  for (let i = span.firstIndex; i <= span.lastIndex; i++) {
    expectedLen += segments[i].byteLength
  }
  if (!bytes || bytes.byteLength !== expectedLen) {
    throw new Error(
      `Unexpected DASH span byte length: got ${bytes?.byteLength ?? 0}, expected ${expectedLen}`
    )
  }

  let offset = 0
  for (let i = span.firstIndex; i <= span.lastIndex; i++) {
    const segLen = segments[i].byteLength
    cachedSegments.set(i, bytes.slice(offset, offset + segLen))
    offset += segLen
  }

  let totalBytes = 0
  for (const buf of cachedSegments.values()) totalBytes += buf.byteLength
  if (totalBytes <= maxBytes) return totalBytes

  const anchorMid = (anchorStart + anchorEnd) / 2
  const evictable = [...cachedSegments.keys()]
    .filter((idx) => idx < anchorStart || idx > anchorEnd)
    .sort((a, b) => Math.abs(b - anchorMid) - Math.abs(a - anchorMid))

  for (const idx of evictable) {
    if (totalBytes <= maxBytes) break
    const removed = cachedSegments.get(idx)
    if (removed) {
      totalBytes -= removed.byteLength
      cachedSegments.delete(idx)
    }
  }
  return totalBytes
}

/**
 * Assemble `initBytes + seg[firstIndex] + ... + seg[lastIndex]` into a standalone playable fMP4 clip.
 */
export function assembleDashClip(initBytes, firstIndex, lastIndex, cachedSegments) {
  let totalLen = initBytes.byteLength
  for (let i = firstIndex; i <= lastIndex; i++) {
    const seg = cachedSegments.get(i)
    if (!seg) throw new Error(`Missing cached DASH segment #${i}`)
    totalLen += seg.byteLength
  }
  const out = new Uint8Array(totalLen)
  out.set(initBytes, 0)
  let cursor = initBytes.byteLength
  for (let i = firstIndex; i <= lastIndex; i++) {
    const seg = cachedSegments.get(i)
    out.set(seg, cursor)
    cursor += seg.byteLength
  }
  return out
}

export function isDashSessionReusable(session, bvid, cid, now = Date.now()) {
  if (!session) return false
  if (session.bvid !== bvid || session.cid !== cid) return false
  if (!session.initBytes || !session.parsedSidx?.segments?.length) return false
  return now - session.createdAt < DASH_SESSION_TTL_MS
}
