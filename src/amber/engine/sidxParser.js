// Pure JS ISO BMFF `sidx` (Segment Index Box) parser for Bilibili DASH (.m4s) streams.
// Supports both version 0 (32-bit) and version 1 (64-bit) sidx headers and computes exact
// relative ffmpeg `-ss` offsets to eliminate leading GOP waste frames.

const SIDX_TYPE = 0x73696478 // 'sidx'

export function parseByteRange(rangeStr) {
  const match = /^(\d+)-(\d+)$/.exec(String(rangeStr ?? '').trim())
  if (!match) throw new Error(`Invalid byte range: ${rangeStr}`)
  const start = Number(match[1])
  const end = Number(match[2])
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end < start) {
    throw new Error(`Invalid byte range bounds: ${rangeStr}`)
  }
  return { start, end }
}

/**
 * Parse the first `sidx` box within `buffer`.
 * @param {Uint8Array} buffer - Raw bytes returned for the stream's `indexRange`
 * @param {number} indexRangeEnd - Inclusive byte end of `indexRange` in the full media file
 */
export function parseSidxBox(buffer, indexRangeEnd) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

  let offset = 0
  let boxOffset = -1
  let boxSize = 0

  while (offset + 8 <= bytes.byteLength) {
    let size = view.getUint32(offset)
    const type = view.getUint32(offset + 4)
    let headerLen = 8
    if (size === 1) {
      if (offset + 16 > bytes.byteLength) break
      size = Number(view.getBigUint64(offset + 8))
      headerLen = 16
    } else if (size === 0) {
      size = bytes.byteLength - offset
    }
    if (size < headerLen || offset + size > bytes.byteLength) break
    if (type === SIDX_TYPE) {
      boxOffset = offset + headerLen
      boxSize = size - headerLen
      break
    }
    offset += size
  }

  if (boxOffset < 0) {
    throw new Error('Missing ISO BMFF sidx box in indexRange buffer')
  }

  let cursor = boxOffset
  const boxEnd = boxOffset + boxSize
  if (cursor + 12 > boxEnd) throw new Error('Truncated sidx box header')

  const version = view.getUint8(cursor)
  cursor += 4 // version (1) + flags (3)
  const referenceId = view.getUint32(cursor)
  cursor += 4
  const timescale = view.getUint32(cursor)
  cursor += 4
  if (!timescale) throw new Error('Invalid sidx timescale (0)')

  let earliestPresentationTime
  let firstOffset
  if (version === 0) {
    if (cursor + 8 > boxEnd) throw new Error('Truncated sidx v0 timing fields')
    earliestPresentationTime = view.getUint32(cursor)
    cursor += 4
    firstOffset = view.getUint32(cursor)
    cursor += 4
  } else if (version === 1) {
    if (cursor + 16 > boxEnd) throw new Error('Truncated sidx v1 timing fields')
    earliestPresentationTime = Number(view.getBigUint64(cursor))
    cursor += 8
    firstOffset = Number(view.getBigUint64(cursor))
    cursor += 8
  } else {
    throw new Error(`Unsupported sidx version: ${version}`)
  }

  if (cursor + 4 > boxEnd) throw new Error('Truncated sidx reference count')
  cursor += 2 // reserved (16-bit)
  const referenceCount = view.getUint16(cursor)
  cursor += 2

  const segments = []
  let currentByte = indexRangeEnd + 1 + firstOffset
  let currentTime = earliestPresentationTime

  for (let i = 0; i < referenceCount; i++) {
    if (cursor + 12 > boxEnd) throw new Error(`Truncated sidx entry #${i}`)
    const word0 = view.getUint32(cursor)
    const subsegmentDuration = view.getUint32(cursor + 4)
    const word2 = view.getUint32(cursor + 8)
    cursor += 12

    const referenceType = (word0 >>> 31) & 1
    const referencedSize = word0 & 0x7fffffff
    const startsWithSap = (word2 >>> 31) & 1

    const startSec = currentTime / timescale
    const durationSec = subsegmentDuration / timescale
    const endSec = (currentTime + subsegmentDuration) / timescale
    const byteStart = currentByte
    const byteEnd = currentByte + referencedSize - 1

    segments.push({
      index: i,
      referenceType,
      startsWithSap: Boolean(startsWithSap),
      byteStart,
      byteEnd,
      byteLength: referencedSize,
      startSec,
      endSec,
      durationSec,
    })

    currentByte += referencedSize
    currentTime += subsegmentDuration
  }

  const totalDurationSec = segments.length
    ? segments[segments.length - 1].endSec - segments[0].startSec
    : 0

  return {
    version,
    referenceId,
    timescale,
    earliestPresentationTime,
    firstOffset,
    totalDurationSec,
    segments,
  }
}

/**
 * Resolve exact byte range covering [startSec, endSec] plus the relative `-ss` trim offset
 * from the first fetched GOP keyframe segment.
 */
export function resolveSliceByteRange(segments, startSec, endSec) {
  if (!Array.isArray(segments) || !segments.length) {
    throw new Error('No sidx segments available')
  }
  const streamStart = segments[0].startSec
  const streamEnd = segments[segments.length - 1].endSec

  const clampedStart = Math.max(streamStart, Math.min(startSec, Math.max(streamStart, streamEnd - 0.1)))
  const clampedEnd = Math.max(clampedStart + 0.1, Math.min(endSec, streamEnd))

  let firstIdx = segments.findIndex((seg) => seg.endSec > clampedStart)
  if (firstIdx < 0) firstIdx = segments.length - 1

  let lastIdx = firstIdx
  for (let i = firstIdx; i < segments.length; i++) {
    lastIdx = i
    if (segments[i].endSec >= clampedEnd) break
  }

  const first = segments[firstIdx]
  const last = segments[lastIdx]
  const trimOffsetSec = Math.max(0, clampedStart - first.startSec)
  const clipDurationSec = Math.max(0.1, clampedEnd - clampedStart)

  return {
    firstIndex: firstIdx,
    lastIndex: lastIdx,
    segmentCount: lastIdx - firstIdx + 1,
    byteStart: first.byteStart,
    byteEnd: last.byteEnd,
    byteLength: last.byteEnd - first.byteStart + 1,
    segmentStartSec: first.startSec,
    segmentEndSec: last.endSec,
    requestedStartSec: clampedStart,
    requestedEndSec: clampedEnd,
    trimOffsetSec,
    clipDurationSec,
  }
}
