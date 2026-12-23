const encoder = new TextEncoder()

export class HttpError extends Error {
  status: number
  code: string
  field?: string

  constructor(status: number, message: string, code?: string, field?: string) {
    super(message)
    this.status = status
    this.code = code || `HTTP_${status}`
    this.field = field
  }
}

export const nowSeconds = () => Math.floor(Date.now() / 1000)

export function hex(bytes: ArrayBuffer | Uint8Array): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  let out = ''
  for (let i = 0; i < arr.length; i++) out += arr[i].toString(16).padStart(2, '0')
  return out
}

export function randomToken(byteLength = 32): string {
  return hex(crypto.getRandomValues(new Uint8Array(byteLength)))
}

export async function sha256Hex(value: string): Promise<string> {
  return hex(await crypto.subtle.digest('SHA-256', encoder.encode(value)))
}

export async function hmacHex(secret: string, material: string): Promise<string> {
  if (!secret || secret.length < 16) {
    throw new HttpError(503, '安全密钥尚未配置。', 'SECRET_MISSING')
  }
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  )
  return hex(await crypto.subtle.sign('HMAC', key, encoder.encode(material)))
}

export async function verifyHmacHex(
  secret: string,
  digestHex: string,
  material: string
): Promise<boolean> {
  if (!/^[a-f0-9]{64}$/.test(digestHex)) return false
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify']
  )
  const sig = Uint8Array.from(digestHex.match(/../g) || [], (b) => Number.parseInt(b, 16))
  return crypto.subtle.verify('HMAC', key, sig, encoder.encode(material))
}

export function json(data: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  if (extraHeaders) {
    for (const [k, v] of Object.entries(extraHeaders)) headers.set(k, v)
  }
  return new Response(JSON.stringify(data), { status, headers })
}

export async function readJson(request: Request, maxBytes = 64 * 1024): Promise<Record<string, unknown>> {
  const cl = Number(request.headers.get('content-length'))
  if (Number.isFinite(cl) && cl > maxBytes) {
    throw new HttpError(413, '请求体过大。', 'BODY_TOO_LARGE')
  }
  let text = ''
  if (request.body) {
    const reader = request.body.getReader()
    const chunks: Uint8Array[] = []
    let total = 0
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (value) {
        total += value.byteLength
        if (total > maxBytes) {
          await reader.cancel().catch(() => {})
          throw new HttpError(413, '请求体过大。', 'BODY_TOO_LARGE')
        }
        chunks.push(value)
      }
    }
    const merged = new Uint8Array(total)
    let offset = 0
    for (const c of chunks) {
      merged.set(c, offset)
      offset += c.byteLength
    }
    text = new TextDecoder().decode(merged)
  } else {
    text = await request.text()
    if (encoder.encode(text).byteLength > maxBytes) {
      throw new HttpError(413, '请求体过大。', 'BODY_TOO_LARGE')
    }
  }
  if (!text.trim()) return {}
  try {
    const parsed = JSON.parse(text)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new HttpError(400, '请求体格式错误。', 'INVALID_JSON')
    }
    return parsed as Record<string, unknown>
  } catch (err) {
    if (err instanceof HttpError) throw err
    throw new HttpError(400, '无法解析 JSON 请求。', 'INVALID_JSON')
  }
}

export function parseCookies(header: string | null): Record<string, string> {
  const out: Record<string, string> = {}
  if (!header) return out
  for (const part of header.split(';')) {
    const eq = part.indexOf('=')
    if (eq <= 0) continue
    const k = part.slice(0, eq).trim()
    const v = part.slice(eq + 1).trim()
    if (k) out[k] = v
  }
  return out
}

export function clientIp(request: Request): string {
  return (
    request.headers.get('CF-Connecting-IP') ||
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
    '127.0.0.1'
  )
}

export function ipHint(ip: string): string {
  if (!ip) return ''
  return ip.includes(':')
    ? ip.split(':').slice(0, 3).join(':') + '::'
    : ip.split('.').slice(0, 3).join('.') + '.x'
}

export function buildCookie(
  name: string,
  value: string,
  maxAge: number | null,
  sameSite: 'Lax' | 'Strict',
  secure: boolean
): string {
  const parts = [`${name}=${value}`, 'Path=/', 'HttpOnly', `SameSite=${sameSite}`]
  if (secure) parts.push('Secure')
  if (maxAge !== null) parts.push(`Max-Age=${maxAge}`)
  return parts.join('; ')
}
