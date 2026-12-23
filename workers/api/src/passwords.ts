import { scrypt, timingSafeEqual } from 'node:crypto'
import { HttpError, hex } from './http'

// Native workerd C++ scrypt (N=16384, r=8, p=2 -> ~16 MiB RAM per call), safely fitting
// Cloudflare Workers' 128 MiB isolate budget with concurrency guard <= 2.
const N = 16384
const r = 8
const p = 2
const KEY_LEN = 32
const encoder = new TextEncoder()

const COMMON_WEAK = new Set([
  '12345678',
  '123456789',
  '1234567890',
  '00000000',
  '11111111',
  '88888888',
  'password',
  'password123',
  'qwerty123',
  'qwertyuiop',
  'admin123',
  'alicebyte',
  'alicebyte123',
  'cyberamber',
  'bilibili',
  'bilibili123',
  'iloveyou',
  'letmein123',
])

export function validatePassword(value: unknown, creating = true): string {
  if (
    typeof value !== 'string' ||
    [...value].length > 128 ||
    encoder.encode(value).byteLength > 512 ||
    value.includes('\0')
  ) {
    throw new HttpError(400, '密码最多 128 个字符，且不能包含空字符。', 'PASSWORD_INVALID', 'password')
  }
  if (creating && ([...value].length < 8 || COMMON_WEAK.has(value.toLowerCase()))) {
    throw new HttpError(400, '请使用 8–128 位非常见弱密码。', 'PASSWORD_WEAK', 'password')
  }
  return value
}

let activeDerivations = 0

async function derive(password: string, salt: Uint8Array, pepper: string): Promise<Uint8Array> {
  if (!pepper || pepper.length < 32) {
    throw new HttpError(503, '认证服务暂未就绪。', 'PEPPER_MISSING')
  }
  if (activeDerivations >= 2) {
    throw new HttpError(429, '登录服务繁忙，请稍后重试。', 'SCRYPT_BUSY')
  }
  activeDerivations++
  try {
    const key = await crypto.subtle.importKey(
      'raw',
      encoder.encode(pepper),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    )
    const material = new Uint8Array(
      await crypto.subtle.sign('HMAC', key, encoder.encode('alicebyte-password-v1:' + password))
    )
    return await new Promise<Uint8Array>((resolve, reject) => {
      scrypt(material, salt, KEY_LEN, { N, r, p, maxmem: 24 * 1024 * 1024 }, (err, out) => {
        material.fill(0)
        if (err) reject(err)
        else resolve(new Uint8Array(out))
      })
    })
  } finally {
    activeDerivations--
  }
}

function fromHex(value: string): Uint8Array {
  return Uint8Array.from(value.match(/../g) || [], (b) => Number.parseInt(b, 16))
}

export async function hashPassword(password: string, pepper: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const derived = await derive(password, salt, pepper)
  return `scrypt-v1$${N}$${r}$${p}$${hex(salt)}$${hex(derived)}`
}

export async function verifyPassword(
  password: string,
  record: string | null | undefined,
  pepper: string
): Promise<boolean> {
  const match = /^scrypt-v1\$16384\$8\$2\$([a-f0-9]{32})\$([a-f0-9]{64})$/.exec(record || '')
  // Always execute equal scrypt work on unknown accounts to prevent timing enumeration.
  const salt = fromHex(match?.[1] || 'a4f8b92c11d03e7a9944112233445566')
  const expected = fromHex(match?.[2] || '00'.repeat(32))
  const actual = await derive(password, salt, pepper)
  return timingSafeEqual(actual, expected) && match !== null
}
