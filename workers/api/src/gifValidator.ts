import { HttpError } from './http'

export const MAX_GIF_BYTES = 8 * 1024 * 1024 // 8 MiB
export const MAX_POSTER_BYTES = 512 * 1024 // 512 KiB (accommodates Safari JPEG/PNG fallback posters)
export const MAX_DIMENSION = 1280
export const MAX_CANVAS_PIXELS = 1280 * 720 // 921,600 px
export const MAX_FRAMES = 600
export const MAX_DURATION_MS = 35_000

export interface ValidatedGif {
  width: number
  height: number
  frameCount: number
  durationMs: number
  bytes: number
}

/**
 * Pure binary-header GIF validator: parses Logical Screen Descriptor and walks block lengths
 * WITHOUT decoding any LZW pixel bitmaps (O(1) memory, safe inside 128 MiB Cloudflare Workers).
 */
export function validateGifBinary(input: Uint8Array): ValidatedGif {
  if (!(input instanceof Uint8Array) || input.byteLength < 14) {
    throw new HttpError(400, '无效的 GIF 文件。', 'GIF_INVALID')
  }
  if (input.byteLength > MAX_GIF_BYTES) {
    throw new HttpError(413, 'GIF 体积超过 8 MB 社区投稿上限。', 'GIF_TOO_LARGE')
  }

  // Magic header: GIF87a or GIF89a
  const magic = String.fromCharCode(input[0], input[1], input[2], input[3], input[4], input[5])
  if (magic !== 'GIF87a' && magic !== 'GIF89a') {
    throw new HttpError(400, '文件头不是合法的 GIF 格式（拒绝伪装文件）。', 'GIF_BAD_MAGIC')
  }

  const width = input[6] | (input[7] << 8)
  const height = input[8] | (input[9] << 8)
  if (
    width <= 0 ||
    height <= 0 ||
    width > MAX_DIMENSION ||
    height > MAX_DIMENSION ||
    width * height > MAX_CANVAS_PIXELS
  ) {
    throw new HttpError(400, 'GIF 分辨率超出安全限制（最大 1280×720）。', 'GIF_DIMENSIONS_INVALID')
  }

  const packed = input[10]
  let pos = 13
  if (packed & 0x80) {
    const gctSize = 3 * (1 << ((packed & 0x07) + 1))
    pos += gctSize
    if (pos >= input.byteLength) {
      throw new HttpError(400, 'GIF 调色板数据被截断。', 'GIF_TRUNCATED')
    }
  }

  function skipSubBlocks() {
    while (pos < input.byteLength) {
      const subLen = input[pos++]
      if (subLen === 0) return
      pos += subLen
      if (pos > input.byteLength) {
        throw new HttpError(400, 'GIF 子块结构损坏。', 'GIF_TRUNCATED')
      }
    }
    throw new HttpError(400, 'GIF 缺少子块结束标记。', 'GIF_TRUNCATED')
  }

  let frameCount = 0
  let durationMs = 0
  let pendingDelayMs = 100
  let sawTrailer = false

  while (pos < input.byteLength) {
    const introducer = input[pos++]
    if (introducer === 0x3b) {
      sawTrailer = true
      break
    }
    if (introducer === 0x21) {
      // Extension block
      if (pos >= input.byteLength) throw new HttpError(400, 'GIF 扩展块损坏。', 'GIF_TRUNCATED')
      const label = input[pos++]
      if (label === 0xf9) {
        // Graphic Control Extension (delay in 1/100s)
        if (pos + 5 >= input.byteLength) {
          throw new HttpError(400, 'GIF 帧控制扩展损坏。', 'GIF_TRUNCATED')
        }
        const blockSize = input[pos++]
        if (blockSize !== 4) throw new HttpError(400, 'GIF 帧控制块长度异常。', 'GIF_INVALID')
        const delayCs = input[pos + 1] | (input[pos + 2] << 8)
        pendingDelayMs = delayCs > 0 ? delayCs * 10 : 100
        pos += 4
        if (input[pos++] !== 0x00) {
          throw new HttpError(400, 'GIF 帧控制块缺少终止符。', 'GIF_INVALID')
        }
      } else {
        skipSubBlocks()
      }
      continue
    }
    if (introducer === 0x2c) {
      // Image Descriptor (9 bytes)
      if (pos + 9 >= input.byteLength) {
        throw new HttpError(400, 'GIF 图像描述块损坏。', 'GIF_TRUNCATED')
      }
      const left = input[pos] | (input[pos + 1] << 8)
      const top = input[pos + 2] | (input[pos + 3] << 8)
      const fw = input[pos + 4] | (input[pos + 5] << 8)
      const fh = input[pos + 6] | (input[pos + 7] << 8)
      const imgPacked = input[pos + 8]
      pos += 9

      if (fw <= 0 || fh <= 0 || left + fw > width || top + fh > height) {
        throw new HttpError(400, 'GIF 子帧越界或尺寸非法。', 'GIF_FRAME_BOUNDS')
      }
      if (imgPacked & 0x80) {
        const lctSize = 3 * (1 << ((imgPacked & 0x07) + 1))
        pos += lctSize
        if (pos >= input.byteLength) {
          throw new HttpError(400, 'GIF 局部调色板损坏。', 'GIF_TRUNCATED')
        }
      }
      // LZW Minimum Code Size (1 byte, valid range 2..12) + sub-blocks (zero decompression!)
      const lzwMin = input[pos++]
      if (lzwMin < 2 || lzwMin > 12) {
        throw new HttpError(400, 'GIF LZW 参数非法。', 'GIF_BAD_LZW')
      }
      skipSubBlocks()

      frameCount++
      durationMs += pendingDelayMs
      pendingDelayMs = 100
      if (frameCount > MAX_FRAMES) {
        throw new HttpError(400, `GIF 帧数超过上限（最多 ${MAX_FRAMES} 帧）。`, 'GIF_TOO_MANY_FRAMES')
      }
      if (durationMs > MAX_DURATION_MS) {
        throw new HttpError(400, '投稿 GIF 时长超出社区上限（最长 35 秒）。', 'GIF_TOO_LONG')
      }
      continue
    }
    throw new HttpError(400, 'GIF 包含未知块标识。', 'GIF_INVALID_BLOCK')
  }

  if (!sawTrailer || frameCount < 1) {
    throw new HttpError(400, 'GIF 结构不完整或无有效画面帧。', 'GIF_INCOMPLETE')
  }
  // Reject polyglot payloads appended after GIF trailer (allow at most 8 harmless trailing zero bytes)
  if (input.byteLength - pos > 8) {
    throw new HttpError(400, 'GIF 尾部包含异常附加数据。', 'GIF_TRAILING_DATA')
  }

  return {
    width,
    height,
    frameCount,
    durationMs,
    bytes: input.byteLength,
  }
}

export interface ValidatedPoster {
  bytes: number
  ext: 'webp' | 'png' | 'jpg'
  contentType: 'image/webp' | 'image/png' | 'image/jpeg'
}

export function validatePosterBinary(input: Uint8Array): ValidatedPoster {
  if (!(input instanceof Uint8Array) || input.byteLength < 16) {
    throw new HttpError(400, '无效的封面文件。', 'POSTER_INVALID')
  }
  if (input.byteLength > MAX_POSTER_BYTES) {
    throw new HttpError(413, '封面体积过大（上限 512 KB）。', 'POSTER_TOO_LARGE')
  }
  const riff = String.fromCharCode(input[0], input[1], input[2], input[3])
  const webp = String.fromCharCode(input[8], input[9], input[10], input[11])
  if (riff === 'RIFF' && webp === 'WEBP') {
    return { bytes: input.byteLength, ext: 'webp', contentType: 'image/webp' }
  }
  if (
    input[0] === 0x89 &&
    input[1] === 0x50 &&
    input[2] === 0x4e &&
    input[3] === 0x47 &&
    input[4] === 0x0d &&
    input[5] === 0x0a &&
    input[6] === 0x1a &&
    input[7] === 0x0a
  ) {
    return { bytes: input.byteLength, ext: 'png', contentType: 'image/png' }
  }
  if (input[0] === 0xff && input[1] === 0xd8 && input[2] === 0xff) {
    return { bytes: input.byteLength, ext: 'jpg', contentType: 'image/jpeg' }
  }
  throw new HttpError(400, '封面仅支持 WebP / PNG / JPEG 格式。', 'POSTER_BAD_MAGIC')
}

export function validateWebpBinary(input: Uint8Array): number {
  const info = validatePosterBinary(input)
  if (info.ext !== 'webp') {
    throw new HttpError(400, '封面不是合法的 WebP 格式。', 'POSTER_BAD_MAGIC')
  }
  return info.bytes
}
