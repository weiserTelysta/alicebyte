export function parseTimeInput(raw) {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) return raw
  const text = String(raw ?? '').trim()
  if (!text) return null
  if (/^\d+(?:\.\d+)?$/.test(text)) {
    const num = Number(text)
    return Number.isFinite(num) && num >= 0 ? num : null
  }
  const parts = text.split(':')
  if (parts.length < 2 || parts.length > 3) return null
  const numbers = parts.map((p) => (/^\d+(?:\.\d+)?$/.test(p.trim()) ? Number(p.trim()) : NaN))
  if (numbers.some((n) => !Number.isFinite(n) || n < 0)) return null
  if (parts.length === 2) {
    const [m, s] = numbers
    if (s >= 60) return null
    return m * 60 + s
  }
  const [h, m, s] = numbers
  if (m >= 60 || s >= 60) return null
  return h * 3600 + m * 60 + s
}

export function formatSeconds(sec, withTenths = false) {
  const safe = Math.max(0, Number(sec) || 0)
  const scaled = withTenths ? Math.round(safe * 10) / 10 : Math.floor(safe)
  const hours = Math.floor(scaled / 3600)
  const mins = Math.floor((scaled % 3600) / 60)
  const rem = scaled - hours * 3600 - mins * 60
  const secStr = withTenths ? rem.toFixed(1).padStart(4, '0') : String(Math.floor(rem)).padStart(2, '0')
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${secStr}`
  }
  return `${String(mins).padStart(2, '0')}:${secStr}`
}

export function extractBilibiliInput(raw) {
  const text = String(raw ?? '').trim()
  if (!text) return null

  const b23 = text.match(/https?:\/\/b23\.tv\/[A-Za-z0-9]+/i)
  if (b23) return { kind: 'b23', url: b23[0] }

  const bvMatch = text.match(/BV[0-9A-Za-z]{10}/)
  if (bvMatch) {
    let page = 1
    let startSec = null
    try {
      const urlMatch = text.match(/https?:\/\/[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]+/i)
      if (urlMatch) {
        const parsed = new URL(urlMatch[0])
        const p = Number(parsed.searchParams.get('p'))
        if (Number.isInteger(p) && p >= 1) page = p
        const t = parseTimeInput(parsed.searchParams.get('t'))
        if (t !== null) startSec = t
      }
    } catch {}
    return { kind: 'bvid', bvid: bvMatch[0], page, startSec }
  }
  return null
}

export function formatBytes(bytes) {
  const n = Math.max(0, Number(bytes) || 0)
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(2)} MB`
}
