// Pure WebCrypto RFC 6238 TOTP (Bitwarden / Authenticator compatible) + AES-256-GCM secret storage + recovery codes.
import { HttpError, nowSeconds, sha256Hex } from './http'
import type { ApiEnv } from './types'

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0
  let value = 0
  let out = ''
  for (const b of bytes) {
    value = (value << 8) | b
    bits += 8
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) {
    out += BASE32_ALPHABET[(value << (5 - bits)) & 31]
  }
  return out
}

export function base32Decode(input: string): Uint8Array {
  const clean = input.toUpperCase().replace(/[\s=-]+/g, '')
  let bits = 0
  let value = 0
  const bytes: number[] = []
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch)
    if (idx < 0) throw new Error('Invalid Base32 character')
    value = (value << 5) | idx
    bits += 5
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  return new Uint8Array(bytes)
}

export function generateTotpSecret(): string {
  const bytes = new Uint8Array(20)
  crypto.getRandomValues(bytes)
  return base32Encode(bytes)
}

export function buildOtpAuthUri(email: string, secret: string): string {
  const label = encodeURIComponent(`AliceByte:${email}`)
  return `otpauth://totp/${label}?secret=${secret}&issuer=AliceByte&algorithm=SHA1&digits=6&period=30`
}

export async function generateTotpAtStep(secretBase32: string, step: number): Promise<string> {
  const keyBytes = base32Decode(secretBase32)
  const hmacKey = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign']
  )
  const counter = new ArrayBuffer(8)
  const view = new DataView(counter)
  const hi = Math.floor(step / 0x100000000)
  const lo = step >>> 0
  view.setUint32(0, hi, false)
  view.setUint32(4, lo, false)
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', hmacKey, counter))
  const offset = sig[sig.length - 1] & 0x0f
  const bin =
    ((sig[offset] & 0x7f) << 24) |
    ((sig[offset + 1] & 0xff) << 16) |
    ((sig[offset + 2] & 0xff) << 8) |
    (sig[offset + 3] & 0xff)
  return String(bin % 1_000_000).padStart(6, '0')
}

export async function verifyTotpCode(
  secretBase32: string,
  rawCode: unknown,
  nowSec = nowSeconds(),
  lastUsedStep = 0
): Promise<{ valid: boolean; step: number }> {
  const code = String(rawCode || '').replace(/[\s-]+/g, '')
  if (!/^\d{6}$/.test(code)) return { valid: false, step: 0 }
  const currentStep = Math.floor(nowSec / 30)
  for (const delta of [-1, 0, 1]) {
    const step = currentStep + delta
    if (step <= lastUsedStep) continue
    const expected = await generateTotpAtStep(secretBase32, step)
    if (expected === code) return { valid: true, step }
  }
  return { valid: false, step: 0 }
}

async function deriveAesKey(env: ApiEnv): Promise<CryptoKey> {
  const raw = new TextEncoder().encode(`alicebyte:mfa:aes-v1:${env.AUTH_PEPPER}`)
  const digest = await crypto.subtle.digest('SHA-256', raw)
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2)
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  }
  return out
}

export async function encryptTotpSecret(env: ApiEnv, secretBase32: string): Promise<string> {
  const key = await deriveAesKey(env)
  const iv = new Uint8Array(12)
  crypto.getRandomValues(iv)
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(secretBase32))
  )
  return `v1:${bytesToHex(iv)}:${bytesToHex(cipher)}`
}

export async function decryptTotpSecret(env: ApiEnv, encoded: string): Promise<string> {
  const parts = String(encoded || '').split(':')
  if (parts.length !== 3 || parts[0] !== 'v1') throw new Error('Malformed encrypted MFA secret')
  const key = await deriveAesKey(env)
  const iv = hexToBytes(parts[1])
  const cipher = hexToBytes(parts[2])
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipher)
  return new TextDecoder().decode(plain)
}

export function generateRecoveryCodes(count = 10): string[] {
  const codes: string[] = []
  const rand = new Uint8Array(8)
  for (let i = 0; i < count; i++) {
    crypto.getRandomValues(rand)
    let raw = ''
    for (const b of rand) raw += RECOVERY_ALPHABET[b % RECOVERY_ALPHABET.length]
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4, 8)}`)
  }
  return codes
}

export async function hashRecoveryCodes(env: ApiEnv, codes: string[]): Promise<string[]> {
  return Promise.all(
    codes.map((c) =>
      sha256Hex(`mfa-rec:${env.AUTH_PEPPER}:${c.toUpperCase().replace(/[^A-Z0-9]/g, '')}`)
    )
  )
}

export interface UserMfaRow {
  user_id: string
  totp_secret_enc: string
  recovery_codes_json: string
  enabled: number
  enabled_at: number | null
  last_used_step: number
  updated_at: number
}

export async function getUserMfa(env: ApiEnv, userId: string): Promise<UserMfaRow | null> {
  return env.DB.prepare('SELECT * FROM user_mfa WHERE user_id = ?1').bind(userId).first<UserMfaRow>()
}

/**
 * Verifies either a 6-digit TOTP code (updating last_used_step) OR a single-use recovery code.
 */
export async function verifyUserMfaInput(
  env: ApiEnv,
  mfa: UserMfaRow,
  rawCode: unknown,
  nowSec = nowSeconds()
): Promise<{ ok: boolean; via: 'totp' | 'recovery' | 'none' }> {
  const clean = String(rawCode || '').trim()
  if (!clean) return { ok: false, via: 'none' }

  const secret = await decryptTotpSecret(env, mfa.totp_secret_enc)
  const totp = await verifyTotpCode(secret, clean, nowSec, mfa.last_used_step)
  if (totp.valid) {
    const res = await env.DB.prepare(
      'UPDATE user_mfa SET last_used_step = ?1, updated_at = ?2 WHERE user_id = ?3 AND last_used_step < ?1'
    )
      .bind(totp.step, nowSec, mfa.user_id)
      .run()
    if ((res.meta?.changes ?? 0) !== 1) {
      return { ok: false, via: 'none' }
    }
    return { ok: true, via: 'totp' }
  }

  // Fallback: single-use recovery code
  const norm = clean.toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (norm.length === 8) {
    let hashes: string[] = []
    try {
      const parsed = JSON.parse(mfa.recovery_codes_json)
      if (Array.isArray(parsed)) hashes = parsed
    } catch {}
    const digest = await sha256Hex(`mfa-rec:${env.AUTH_PEPPER}:${norm}`)
    const idx = hashes.indexOf(digest)
    if (idx >= 0) {
      const nextHashes = [...hashes]
      nextHashes.splice(idx, 1)
      const res = await env.DB.prepare(
        'UPDATE user_mfa SET recovery_codes_json = ?1, updated_at = ?2 WHERE user_id = ?3 AND recovery_codes_json = ?4'
      )
        .bind(JSON.stringify(nextHashes), nowSec, mfa.user_id, mfa.recovery_codes_json)
        .run()
      if ((res.meta?.changes ?? 0) !== 1) {
        return { ok: false, via: 'none' }
      }
      return { ok: true, via: 'recovery' }
    }
  }

  return { ok: false, via: 'none' }
}

export async function bumpSystemGen(
  env: ApiEnv,
  key: 'feed_gen' | 'zones_gen' | 'announcements_gen'
): Promise<void> {
  const now = nowSeconds()
  await env.DB.prepare(
    `INSERT INTO system_kv(key, value, updated_at) VALUES(?1, '2', ?2)
     ON CONFLICT(key) DO UPDATE SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT), updated_at = ?2`
  )
    .bind(key, now)
    .run()
}

export async function getSystemGen(
  env: ApiEnv,
  key: 'feed_gen' | 'zones_gen' | 'announcements_gen'
): Promise<string> {
  const row = await env.DB.prepare('SELECT value FROM system_kv WHERE key = ?1')
    .bind(key)
    .first<{ value: string }>()
  return row?.value || '1'
}

export async function checkDestructiveCircuitBreaker(
  env: ApiEnv,
  actorId: string,
  bucket: 'takedown' | 'zone_archive',
  limitPerHour: number
): Promise<void> {
  const now = nowSeconds()
  const hourBucket = Math.floor(now / 3600)
  const key = `breaker:${bucket}:${actorId}:${hourBucket}`
  const row = await env.DB.prepare('SELECT count FROM rate_buckets WHERE key = ?1')
    .bind(key)
    .first<{ count: number }>()
  if ((row?.count ?? 0) >= limitPerHour) {
    throw new HttpError(
      429,
      `触发安全熔断：1 小时内批量破坏操作已达上限（${limitPerHour} 次），已自动拦截保护全站数据。`,
      'CIRCUIT_BREAKER_TRIPPED'
    )
  }
  await env.DB.prepare(
    `INSERT INTO rate_buckets(key, count, expires_at) VALUES(?1, 1, ?2)
     ON CONFLICT(key) DO UPDATE SET count = count + 1`
  )
    .bind(key, now + 3600)
    .run()
}
