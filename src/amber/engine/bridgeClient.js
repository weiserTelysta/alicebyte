// Strict read-only semantic bridge client for cyber-amber-bridge (MV3 extension & Tampermonkey).
// Never requests arbitrary URLs — only explicit semantic commands validated by the bridge.

export const BRIDGE_CHANNEL = 'alicebyte:cyber-amber:v1'
export const BRIDGE_SOURCE_PAGE = 'alicebyte-page'
export const BRIDGE_SOURCE_EXT = 'cyber-amber-bridge'

let seq = 0

function sendCommand(action, payload = {}, { timeoutMs = 20000, signal } = {}) {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined') {
      reject(new Error('Bridge requires browser environment'))
      return
    }
    if (signal?.aborted) {
      reject(new DOMException('Bridge request aborted', 'AbortError'))
      return
    }
    const id = `ca_${Date.now()}_${++seq}`
    let settled = false

    const cleanup = () => {
      window.removeEventListener('message', onMessage)
      clearTimeout(timer)
      if (signal) signal.removeEventListener('abort', onAbort)
    }

    const onAbort = () => {
      if (settled) return
      settled = true
      cleanup()
      reject(new DOMException('Bridge request aborted', 'AbortError'))
    }

    const onMessage = (event) => {
      if (event.source !== window || event.origin !== window.location.origin) return
      const msg = event.data
      if (!msg || msg.channel !== BRIDGE_CHANNEL || msg.source !== BRIDGE_SOURCE_EXT || msg.id !== id) {
        return
      }
      if (settled) return
      settled = true
      cleanup()
      if (msg.ok) {
        resolve(msg.data)
      } else {
        const err = new Error(msg.error?.message || 'Bridge command failed')
        err.code = msg.error?.code || 'BRIDGE_ERROR'
        reject(err)
      }
    }

    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      cleanup()
      const err = new Error('Bridge request timed out')
      err.code = 'BRIDGE_TIMEOUT'
      reject(err)
    }, timeoutMs)

    if (signal) signal.addEventListener('abort', onAbort, { once: true })
    window.addEventListener('message', onMessage)

    window.postMessage(
      {
        channel: BRIDGE_CHANNEL,
        source: BRIDGE_SOURCE_PAGE,
        id,
        action,
        payload,
      },
      window.location.origin
    )
  })
}

export async function pingBridge(timeoutMs = 1200) {
  try {
    const data = await sendCommand('PING', {}, { timeoutMs })
    return {
      connected: true,
      version: data?.version || '1.0.0',
      kind: data?.kind || 'extension',
    }
  } catch {
    return { connected: false, version: null, kind: null }
  }
}

export function resolveB23(url, options) {
  return sendCommand('RESOLVE_B23', { url }, options)
}

export function getVideoMeta(bvid, options) {
  return sendCommand('GET_VIDEO_META', { bvid }, options)
}

export function getPlayInfo(bvid, cid, options) {
  return sendCommand('GET_PLAYINFO', { bvid, cid }, options)
}

export async function fetchMediaRange({ url, start, end, mediaToken }, options) {
  const data = await sendCommand(
    'FETCH_MEDIA_RANGE',
    { url, start, end, mediaToken },
    { timeoutMs: 45000, ...options }
  )
  if (data?.buffer instanceof ArrayBuffer) return new Uint8Array(data.buffer)
  if (data?.bytes instanceof Uint8Array) return data.bytes
  if (Array.isArray(data?.bytes)) return new Uint8Array(data.bytes)
  throw new Error('Malformed binary range payload from bridge')
}
