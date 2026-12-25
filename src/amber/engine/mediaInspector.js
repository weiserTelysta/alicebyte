// Local media pre-flight inspector, duration reconciler, and ffmpeg stderr error classifier.
// Pure JS (zero DOM requirement) for full unit-testability.

import { formatSeconds } from './timeFormat.js'

export const LOCAL_VIDEO_ACCEPT =
  'video/*,image/gif,video/mp4,video/webm,video/quicktime,video/x-matroska,video/x-flv,video/x-msvideo,video/ogg,video/mp2t,.mp4,.m4v,.webm,.mov,.mkv,.flv,.avi,.ts,.m2ts,.ogv,.wmv,.gif'

export const MEMFS_FALLBACK_MAX_BYTES = 150 * 1024 * 1024
export const LARGE_FILE_HINT_BYTES = 300 * 1024 * 1024

const SUPPORTED_EXT_MAP = {
  mp4: { ext: 'mp4', tier: 'native', mime: 'video/mp4' },
  m4v: { ext: 'm4v', tier: 'native', mime: 'video/mp4' },
  mov: { ext: 'mov', tier: 'native', mime: 'video/quicktime' },
  webm: { ext: 'webm', tier: 'native', mime: 'video/webm' },
  gif: { ext: 'gif', tier: 'gif', mime: 'image/gif' },
  mkv: { ext: 'mkv', tier: 'transcode', mime: 'video/x-matroska' },
  flv: { ext: 'flv', tier: 'transcode', mime: 'video/x-flv' },
  avi: { ext: 'avi', tier: 'transcode', mime: 'video/x-msvideo' },
  ts: { ext: 'ts', tier: 'transcode', mime: 'video/mp2t' },
  m2ts: { ext: 'ts', tier: 'transcode', mime: 'video/mp2t' },
  ogv: { ext: 'ogv', tier: 'transcode', mime: 'video/ogg' },
  wmv: { ext: 'wmv', tier: 'transcode', mime: 'video/x-ms-wmv' },
  m4s: { ext: 'mp4', tier: 'native', mime: 'video/mp4' },
}

const AUDIO_ONLY_EXTS = new Set(['mp3', 'wav', 'flac', 'aac', 'm4a', 'ogg', 'opus', 'wma'])
const RMVB_EXTS = new Set(['rm', 'rmvb'])

function extractExt(fileName = '') {
  const m = /\.([a-zA-Z0-9]{1,6})$/.exec(String(fileName || '').trim())
  return m ? m[1].toLowerCase() : ''
}

function asciiAt(bytes, start, len) {
  if (!bytes || bytes.length < start + len) return ''
  let out = ''
  for (let i = 0; i < len; i++) out += String.fromCharCode(bytes[start + i])
  return out
}

function bytesStartWith(bytes, sig, offset = 0) {
  if (!bytes || bytes.length < offset + sig.length) return false
  for (let i = 0; i < sig.length; i++) {
    if (bytes[offset + i] !== sig[i]) return false
  }
  return true
}

/**
 * Inspect first ~64 bytes of a local File BEFORE booting ffmpeg.wasm.
 * Rejects empty files, static images, documents, audio-only files, RMVB, and encrypted caches instantly,
 * and derives the true container extension from magic bytes (even if the user renamed .mkv -> .mp4).
 */
export function inspectLocalFileHeader(headerBytes, fileName = '', fileSize = 0, mimeType = '') {
  const ext = extractExt(fileName)
  const size = Number(fileSize) || 0

  if (size <= 0) {
    return { ok: false, errorCode: 'EMPTY_FILE' }
  }

  const b = headerBytes instanceof Uint8Array ? headerBytes : new Uint8Array(headerBytes || [])

  // RealMedia (.rm / .rmvb) — not compiled in ffmpeg-core.wasm
  if (bytesStartWith(b, [0x2e, 0x52, 0x4d, 0x46]) || RMVB_EXTS.has(ext)) {
    return { ok: false, errorCode: 'UNSUPPORTED_RMVB' }
  }

  // Encrypted Bilibili PC cache header (nine ASCII '0' bytes prepended before ftyp)
  if (b.length >= 16 && asciiAt(b, 0, 9) === '000000000') {
    return { ok: false, errorCode: 'ENCRYPTED_CACHE' }
  }

  // Static images (PNG, JPEG, BMP, static WebP without ANIM)
  if (
    bytesStartWith(b, [0x89, 0x50, 0x4e, 0x47]) ||
    bytesStartWith(b, [0xff, 0xd8, 0xff]) ||
    bytesStartWith(b, [0x42, 0x4d])
  ) {
    return { ok: false, errorCode: 'NOT_A_VIDEO' }
  }
  if (asciiAt(b, 0, 4) === 'RIFF' && asciiAt(b, 8, 4) === 'WEBP') {
    return { ok: false, errorCode: 'NOT_A_VIDEO' }
  }

  // Common documents / archives (PDF, ZIP, HTML)
  const headText = asciiAt(b, 0, Math.min(b.length, 16)).trim().toLowerCase()
  if (
    asciiAt(b, 0, 4) === '%PDF' ||
    bytesStartWith(b, [0x50, 0x4b, 0x03, 0x04]) ||
    headText.startsWith('<!doctype') ||
    headText.startsWith('<html')
  ) {
    return { ok: false, errorCode: 'NOT_A_VIDEO' }
  }

  // Audio-only formats (MP3, FLAC, WAV, OGG/OPUS audio ext)
  if (
    asciiAt(b, 0, 3) === 'ID3' ||
    asciiAt(b, 0, 4) === 'fLaC' ||
    (asciiAt(b, 0, 4) === 'RIFF' && asciiAt(b, 8, 4) === 'WAVE') ||
    (b.length >= 2 && b[0] === 0xff && (b[1] & 0xe0) === 0xe0 && AUDIO_ONLY_EXTS.has(ext)) ||
    AUDIO_ONLY_EXTS.has(ext)
  ) {
    return { ok: false, errorCode: 'AUDIO_ONLY' }
  }

  // Standard video & GIF container detection by magic bytes
  // 1. GIF87a / GIF89a
  if (asciiAt(b, 0, 6) === 'GIF89a' || asciiAt(b, 0, 6) === 'GIF87a') {
    return { ok: true, ext: 'gif', tier: 'gif', detectedMime: 'image/gif' }
  }

  // 2. ISO BMFF (MP4 / M4V / MOV) — "ftyp" at offset 4
  if (asciiAt(b, 4, 4) === 'ftyp') {
    const brand = asciiAt(b, 8, 4)
    if (brand === 'qt  ' || ext === 'mov') {
      return { ok: true, ext: 'mov', tier: 'native', detectedMime: 'video/quicktime' }
    }
    return {
      ok: true,
      ext: ext === 'm4v' ? 'm4v' : 'mp4',
      tier: 'native',
      detectedMime: 'video/mp4',
    }
  }

  // 3. EBML (Matroska MKV / WebM) — 1A 45 DF A3
  if (bytesStartWith(b, [0x1a, 0x45, 0xdf, 0xa3])) {
    const asciiScan = asciiAt(b, 0, Math.min(b.length, 64)).toLowerCase()
    if (asciiScan.includes('webm') || (ext === 'webm' && !asciiScan.includes('matroska'))) {
      return { ok: true, ext: 'webm', tier: 'native', detectedMime: 'video/webm' }
    }
    return { ok: true, ext: 'mkv', tier: 'transcode', detectedMime: 'video/x-matroska' }
  }

  // 4. FLV
  if (asciiAt(b, 0, 3) === 'FLV') {
    return { ok: true, ext: 'flv', tier: 'transcode', detectedMime: 'video/x-flv' }
  }

  // 5. AVI
  if (asciiAt(b, 0, 4) === 'RIFF' && asciiAt(b, 8, 4) === 'AVI ') {
    return { ok: true, ext: 'avi', tier: 'transcode', detectedMime: 'video/x-msvideo' }
  }

  // 6. OGG Video
  if (asciiAt(b, 0, 4) === 'OggS') {
    return { ok: true, ext: 'ogv', tier: 'transcode', detectedMime: 'video/ogg' }
  }

  // 7. ASF / WMV
  if (bytesStartWith(b, [0x30, 0x26, 0xb2, 0x75, 0x8e, 0x66, 0xcf, 0x11])) {
    return { ok: true, ext: 'wmv', tier: 'transcode', detectedMime: 'video/x-ms-wmv' }
  }

  // 8. MPEG-TS / M2TS sync byte 0x47
  if (
    (ext === 'ts' || ext === 'm2ts' || mimeType === 'video/mp2t') &&
    ((b.length > 0 && b[0] === 0x47) || (b.length > 4 && b[4] === 0x47))
  ) {
    return { ok: true, ext: 'ts', tier: 'transcode', detectedMime: 'video/mp2t' }
  }

  // 9. Plain-text masquerade guard (e.g., renamed .txt -> .mp4)
  if (b.length >= 8) {
    let printable = 0
    const sampleLen = Math.min(b.length, 48)
    for (let i = 0; i < sampleLen; i++) {
      const ch = b[i]
      if ((ch >= 0x20 && ch <= 0x7e) || ch === 0x09 || ch === 0x0a || ch === 0x0d) printable++
    }
    if (printable === sampleLen) {
      return { ok: false, errorCode: 'NOT_A_VIDEO' }
    }
  }

  // 10. Whitelisted video extension fallback (e.g., raw MP4 fragment starting with moov/mdat)
  if (SUPPORTED_EXT_MAP[ext]) {
    const info = SUPPORTED_EXT_MAP[ext]
    return { ok: true, ext: info.ext, tier: info.tier, detectedMime: info.mime }
  }

  return { ok: false, errorCode: 'NOT_A_VIDEO' }
}

/**
 * Reconcile requested [startSec, endSec] against the actual probed duration of a local file.
 * Prevents the #1 silent crash where default 00:10-00:15 fails on a 6-second clip.
 */
export function reconcileClipRange({ startSec, endSec, mediaDurationSec, userEditedTime = false }) {
  const safeStart = Math.max(0, Number(startSec) || 0)
  const safeEnd = Math.max(safeStart + 0.2, Number(endSec) || safeStart + 5)
  const dur = Number(mediaDurationSec)

  if (!Number.isFinite(dur) || dur <= 0) {
    return { ok: true, startSec: safeStart, endSec: safeEnd, adjusted: false }
  }

  if (safeStart >= dur - 0.1) {
    if (!userEditedTime) {
      const clampedEnd = Number(Math.min(5, Math.max(0.2, dur)).toFixed(1))
      return {
        ok: true,
        startSec: 0,
        endSec: clampedEnd,
        adjusted: true,
        reason: 'SHORT_VIDEO_CLAMPED',
        mediaDurationSec: dur,
      }
    }
    return {
      ok: false,
      errorCode: 'START_OUT_OF_RANGE',
      startSec: safeStart,
      mediaDurationSec: dur,
    }
  }

  if (safeEnd > dur + 0.05) {
    return {
      ok: true,
      startSec: safeStart,
      endSec: Number(Math.max(safeStart + 0.2, dur).toFixed(1)),
      adjusted: true,
      reason: 'END_CLAMPED',
      mediaDurationSec: dur,
    }
  }

  return { ok: true, startSec: safeStart, endSec: safeEnd, adjusted: false }
}

/**
 * Classify raw ffmpeg.wasm exceptions and stderr log lines into structured user-actionable codes.
 */
export function classifyEncodeError(err, stderrLines = []) {
  if (err?.name === 'AbortError' || err?.code === 'ABORTED') {
    return { code: 'ABORTED' }
  }
  if (err?.code && typeof err.code === 'string' && !/^ERR_/.test(err.code)) {
    return { code: err.code }
  }

  const combined = `${err?.message || ''} ${(stderrLines || []).join('\n')}`

  if (
    /memory access out of bounds|out of memory|cannot enlarge memory|array buffer allocation failed|rangeerror/i.test(
      combined
    )
  ) {
    return { code: 'OUT_OF_MEMORY' }
  }
  if (/moov atom not found/i.test(combined)) {
    return { code: 'MOOV_MISSING' }
  }
  if (/does not contain any stream|matches no streams|stream specifier .* matches no/i.test(combined)) {
    return { code: 'NO_VIDEO_STREAM' }
  }
  if (/output file is empty|nothing was encoded|already at eof|invalid duration/i.test(combined)) {
    return { code: 'START_OUT_OF_RANGE' }
  }
  if (
    /unsupported codec|decoder .* not found|unknown decoder|invalid data found when processing input|encrypted|drm|could not find codec parameters/i.test(
      combined
    )
  ) {
    return { code: 'UNSUPPORTED_CODEC' }
  }
  if (/failed to import|webassembly|wasm|networkerror|failed to fetch/i.test(combined)) {
    return { code: 'WASM_LOAD_FAILED' }
  }
  return { code: 'ENCODE_FAILED' }
}

const MESSAGES = {
  zh: {
    EMPTY_FILE: '所选文件为空（0 字节），请重新选择有效的视频文件。',
    NOT_A_VIDEO:
      '该文件不是有效的视频或动图格式。支持 MP4 / WebM / MOV / MKV / FLV / AVI / TS / WMV / GIF。',
    AUDIO_ONLY: '检测到纯音频文件，未包含视频画面，无法生成 GIF。',
    UNSUPPORTED_RMVB: '浏览器本地引擎暂不支持老旧 RM / RMVB 专有格式，建议先转为标准 H.264 MP4 后重试。',
    ENCRYPTED_CACHE:
      '检测到客户端加密缓存头，无法直接解码；请直接粘贴 B 站原视频链接或使用标准未加密视频文件。',
    START_OUT_OF_RANGE: ({ startSec, mediaDurationSec }) =>
      mediaDurationSec
        ? `开始时间（${formatSeconds(startSec || 0)}）超出了该视频总时长（${formatSeconds(mediaDurationSec)}），请调小起止时间。`
        : '所选时间段超出了视频总时长，请调整起止时间后重试。',
    NO_VIDEO_STREAM: '未在该文件中检测到有效视频画面（可能是纯音频文件或静帧损坏）。',
    MOOV_MISSING: '该 MP4/MOV 文件索引头（moov）缺失或未下载完整，无法读取画面，请换一份完整文件。',
    UNSUPPORTED_CODEC:
      '当前文件的封装或编码暂不支持浏览器软解（如加密流或罕见专有编码），建议先转为标准 H.264 MP4。',
    OUT_OF_MEMORY:
      '浏览器本地内存不足：当前片段分辨率偏高或时长偏长，建议切到 480p、降低帧率或缩短时长后重试。',
    WORKERFS_TOO_LARGE:
      '当前浏览器不支持大文件流式直读，且文件超过 150 MB 内存安全线，建议换用 Chrome / Edge 桌面端或先裁短视频。',
    WASM_LOAD_FAILED: '本地转码引擎加载失败，请检查网络连接后刷新页面重试。',
    ENCODE_FAILED:
      '本地转码未成功：请确认起止时间在视频时长范围内，或尝试换一个标准 MP4 / MKV / WebM 文件。',
  },
  en: {
    EMPTY_FILE: 'The selected file is empty (0 bytes). Please choose a valid video file.',
    NOT_A_VIDEO:
      'Not a supported video or GIF file. Supports MP4, WebM, MOV, MKV, FLV, AVI, TS, WMV, and GIF.',
    AUDIO_ONLY: 'Audio-only file detected — no video frames available to encode into a GIF.',
    UNSUPPORTED_RMVB:
      'Legacy RM/RMVB format is not compiled into the browser engine. Convert to standard H.264 MP4 first.',
    ENCRYPTED_CACHE:
      'Encrypted client cache header detected. Paste the original Bilibili URL or use a standard unencrypted video.',
    START_OUT_OF_RANGE: ({ startSec, mediaDurationSec }) =>
      mediaDurationSec
        ? `Start time (${formatSeconds(startSec || 0)}) exceeds video duration (${formatSeconds(mediaDurationSec)}). Please adjust the range.`
        : 'Selected time range exceeds the video duration. Please adjust start/end times.',
    NO_VIDEO_STREAM: 'No valid video stream found in this file (audio-only or corrupted track).',
    MOOV_MISSING: 'This MP4/MOV file is missing its moov index atom (incomplete download or recording).',
    UNSUPPORTED_CODEC:
      'This codec or container cannot be decoded in the browser. Convert to standard H.264 MP4 and try again.',
    OUT_OF_MEMORY: 'Browser memory limit reached. Try 480p, a lower FPS, or a shorter clip duration.',
    WORKERFS_TOO_LARGE:
      'Your browser cannot stream-mount files over 150 MB without copying to RAM. Try desktop Chrome/Edge or a shorter clip.',
    WASM_LOAD_FAILED: 'Failed to load the local encoder engine. Check your connection and reload.',
    ENCODE_FAILED:
      'Local encoding failed. Check that the time range fits inside the video or try a standard MP4 / MKV / WebM file.',
  },
  ja: {
    EMPTY_FILE: '選択されたファイルが空（0 バイト）です。有効な動画ファイルを選んでください。',
    NOT_A_VIDEO:
      '対応していないファイル形式です。MP4 / WebM / MOV / MKV / FLV / AVI / TS / WMV / GIF に対応しています。',
    AUDIO_ONLY: '音声のみのファイルのため、GIF を生成できません。',
    UNSUPPORTED_RMVB:
      'RM / RMVB 形式はブラウザ内エンジン非対応です。標準の H.264 MP4 に変換してからお試しください。',
    ENCRYPTED_CACHE:
      '暗号化されたキャッシュ形式のため復号できません。Bilibili の元動画 URL を貼り付けるか、標準の動画ファイルをご利用ください。',
    START_OUT_OF_RANGE: ({ startSec, mediaDurationSec }) =>
      mediaDurationSec
        ? `開始時刻（${formatSeconds(startSec || 0)}）が動画の総尺（${formatSeconds(mediaDurationSec)}）を超えています。範囲を調整してください。`
        : '指定した時間範囲が動画の長さを超えています。開始・終了時刻を調整してください。',
    NO_VIDEO_STREAM: '有効な映像トラックが見つかりませんでした（音声のみ、または破損ファイル）。',
    MOOV_MISSING:
      'MP4/MOV のインデックス情報（moov）が欠損しています。ダウンロード未完了の可能性があります。',
    UNSUPPORTED_CODEC:
      'このコーデックまたはコンテナはブラウザ内でデコードできません。標準の H.264 MP4 に変換してお試しください。',
    OUT_OF_MEMORY: 'ブラウザのメモリ上限に達しました。480p・低 FPS・短めの尺に変更してお試しください。',
    WORKERFS_TOO_LARGE:
      'このブラウザでは 150 MB 超のストリーミング読み込みに非対応です。デスクトップ版 Chrome / Edge をご利用ください。',
    WASM_LOAD_FAILED:
      'ローカル変換エンジンの読み込みに失敗しました。通信環境を確認し再読み込みしてください。',
    ENCODE_FAILED:
      'ローカル変換に失敗しました。時間範囲やファイル形式（MP4 / MKV / WebM）をご確認ください。',
  },
}

export function formatMediaError(code, locale = 'zh', extra = {}) {
  const dict = MESSAGES[locale] || MESSAGES.zh
  const entry = dict[code] || dict.ENCODE_FAILED
  return typeof entry === 'function' ? entry(extra) : entry
}
