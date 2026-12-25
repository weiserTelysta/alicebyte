import {
  HttpError,
  buildCookie,
  clientIp,
  hmacHex,
  ipHint,
  json,
  nowSeconds,
  parseCookies,
  randomToken,
  readJson,
  sha256Hex,
  verifyHmacHex,
} from './http'
import { sendSecurityAlert, sendVerificationCode, type MailPurpose } from './mail'
import { purgeCdnUrls } from './consoleAdmin'
import { bumpSystemGen, getUserMfa, verifyUserMfaInput } from './mfa'
import { hashPassword, validatePassword, verifyPassword } from './passwords'
import { verifyTurnstile } from './turnstile'
import type { ApiEnv, UserRecord } from './types'

export const SESSION_COOKIE = '__Host-ab-session'
export const REFRESH_COOKIE = '__Host-ab-refresh'

const ACCESS_SECONDS = 2 * 60 * 60
const PERSISTENT_SECONDS = 30 * 24 * 60 * 60
const EPHEMERAL_SECONDS = 12 * 60 * 60
const SUPER_ACCESS_SECONDS = 30 * 60
const SUPER_ABSOLUTE_SECONDS = 24 * 60 * 60
const REFRESH_OVERLAP_SECONDS = 10
const MAX_SESSIONS_PER_USER = 10

const RESERVED_DISPLAY_NAMES = [
  'alicebyte',
  '绮境数语',
  'telysta',
  'admin',
  'administrator',
  'root',
  'system',
  'official',
  'moderator',
  '官方',
  '管理员',
  '站长',
  '系统',
  '客服',
]

export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const clean = raw.trim().toLowerCase()
  if (clean.length < 5 || clean.length > 254) return null
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean)) return null
  return clean
}

export function validateDisplayName(raw: unknown, isAdminEmail = false): string {
  if (typeof raw !== 'string') {
    throw new HttpError(400, '请输入昵称（2–24 个字符）。', 'DISPLAY_NAME_INVALID', 'displayName')
  }
  const clean = raw.trim().replace(/\s+/g, ' ')
  const len = [...clean].length
  if (len < 2 || len > 24 || /[\u0000-\u001f\u007f]/.test(clean)) {
    throw new HttpError(400, '昵称需为 2–24 个可见字符。', 'DISPLAY_NAME_INVALID', 'displayName')
  }
  if (!isAdminEmail) {
    const folded = clean.toLowerCase().replace(/[\s._-]+/g, '')
    if (RESERVED_DISPLAY_NAMES.some((r) => folded.includes(r))) {
      throw new HttpError(400, '该昵称包含官方保留词，请换一个。', 'DISPLAY_NAME_RESERVED', 'displayName')
    }
  }
  return clean
}

function generateSixDigitCode(): string {
  let value: number
  do {
    value = crypto.getRandomValues(new Uint32Array(1))[0]
  } while (value >= 4_294_000_000)
  return String(value % 1_000_000).padStart(6, '0')
}

function isSecureRequest(request: Request, env: ApiEnv): boolean {
  const url = new URL(request.url)
  return url.protocol === 'https:' && env.SITE_ORIGIN.startsWith('https://')
}

function cookieName(base: string, secure: boolean): string {
  return secure ? base : base.replace(/^__Host-/, '')
}

export function shanghaiDayStartSeconds(now = nowSeconds()): number {
  const TZ_OFFSET = 8 * 3600
  return Math.floor((now + TZ_OFFSET) / 86400) * 86400 - TZ_OFFSET
}

export async function getTodayUploadCount(
  env: ApiEnv,
  userId: string,
  now = nowSeconds()
): Promise<number> {
  const since = shanghaiDayStartSeconds(now)
  const row = await env.DB.prepare(
    `SELECT count(*) AS n FROM ambers WHERE author_id = ?1 AND created_at >= ?2`
  )
    .bind(userId, since)
    .first<{ n: number }>()
  return Number(row?.n ?? 0)
}

export function publicUserView(
  user: UserRecord | null,
  mediaBase = '',
  todayUploadCount?: number
) {
  if (!user) return null
  const base = mediaBase.replace(/\/+$/, '')
  const limit =
    user.role === 'superadmin'
      ? null
      : Math.max(0, Math.min(500, Number(user.daily_upload_limit ?? 10)))
  return {
    id: user.id,
    publicUid: user.public_uid,
    email: user.email,
    displayName: user.display_name,
    avatarUrl: user.avatar_key && base ? `${base}/${user.avatar_key}` : null,
    role: user.role,
    dailyUploadLimit: limit,
    ...(todayUploadCount !== undefined ? { todayUploadCount } : {}),
  }
}

export async function recordAudit(
  env: ApiEnv,
  actorId: string | null,
  action: string,
  targetType: string,
  targetId: string | null = null,
  detail: Record<string, unknown> = {}
) {
  await env.DB.prepare(
    'INSERT INTO audit_events(id, actor_id, action, target_type, target_id, detail_json, created_at) VALUES(?1,?2,?3,?4,?5,?6,?7)'
  )
    .bind(crypto.randomUUID(), actorId, action, targetType, targetId, JSON.stringify(detail), nowSeconds())
    .run()
}

export async function getAuthenticatedSession(request: Request, env: ApiEnv) {
  const secure = isSecureRequest(request, env)
  const cookies = parseCookies(request.headers.get('Cookie'))
  const access = cookies[cookieName(SESSION_COOKIE, secure)]
  if (!access) return null
  const tokenHash = await sha256Hex(access)
  const now = nowSeconds()
  const row = await env.DB.prepare(
    `SELECT u.id, u.public_uid, u.email, u.display_name, u.avatar_key, u.role, u.status,
            u.daily_upload_limit, u.credential_version,
            u.email_verified_at, u.created_at, u.updated_at, u.last_login_at,
            s.id AS session_id, s.expires_at, s.absolute_expires_at, s.persistent, s.sudo_until
       FROM sessions s
       JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?1 AND s.expires_at > ?2 AND s.absolute_expires_at > ?2
        AND s.credential_version = u.credential_version AND u.status = 'active'`
  )
    .bind(tokenHash, now)
    .first<
      UserRecord & {
        session_id: string
        expires_at: number
        absolute_expires_at: number
        persistent: number
        sudo_until: number
      }
    >()

  if (!row) return null
  const effectiveRole =
    row.email.toLowerCase() === env.ADMIN_EMAIL.toLowerCase() ? 'superadmin' : row.role
  return {
    sessionId: row.session_id,
    sudoUntil: Number(row.sudo_until || 0),
    user: { ...row, role: effectiveRole } as UserRecord,
  }
}

async function issueSessionResponse(
  request: Request,
  env: ApiEnv,
  user: UserRecord,
  persistent = true,
  ctx?: ExecutionContext
): Promise<Response> {
  const now = nowSeconds()
  const isSuper =
    user.role === 'superadmin' || user.email.toLowerCase() === env.ADMIN_EMAIL.toLowerCase()
  const accessTtl = isSuper ? SUPER_ACCESS_SECONDS : ACCESS_SECONDS
  const absoluteTtl = isSuper
    ? SUPER_ABSOLUTE_SECONDS
    : persistent
      ? PERSISTENT_SECONDS
      : EPHEMERAL_SECONDS
  const currentIpHint = ipHint(clientIp(request))
  const currentUa = (request.headers.get('User-Agent') || '').slice(0, 240)

  if (isSuper) {
    const prevSess = await env.DB.prepare(
      'SELECT ip_hint FROM sessions WHERE user_id = ?1 ORDER BY created_at DESC LIMIT 1'
    )
      .bind(user.id)
      .first<{ ip_hint: string }>()
    if (prevSess?.ip_hint && prevSess.ip_hint !== currentIpHint) {
      const alert = sendSecurityAlert(
        env,
        env.ADMIN_EMAIL,
        'AliceByte 超级管理员新 IP 登录提醒',
        `检测到超级管理员账号（${user.email}）从新的网络前缀登录。\n来源网段：${currentIpHint}\n设备标识：${currentUa || '未知'}\n时间：${new Date(now * 1000).toISOString()}\n如非本人操作，请立即进入控制台安全中心点击「踢出全部设备」并修改密码。`
      )
      if (ctx?.waitUntil) ctx.waitUntil(alert)
      else void alert
    }
  }

  const accessToken = randomToken(32)
  const refreshToken = randomToken(32)
  const [accessHash, refreshHash] = await Promise.all([
    sha256Hex(accessToken),
    sha256Hex('refresh:' + refreshToken),
  ])
  const accessExpiresAt = now + accessTtl
  const absoluteExpiresAt = now + absoluteTtl
  const sessionId = crypto.randomUUID()

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO sessions(id, user_id, token_hash, refresh_hash, credential_version, persistent, user_agent, ip_hint, created_at, last_rotated_at, expires_at, absolute_expires_at, sudo_until)
       VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?9,?10,?11,?12)`
    ).bind(
      sessionId,
      user.id,
      accessHash,
      refreshHash,
      user.credential_version,
      persistent ? 1 : 0,
      currentUa,
      currentIpHint,
      now,
      accessExpiresAt,
      absoluteExpiresAt,
      isSuper ? now + 300 : 0
    ),
    env.DB.prepare('UPDATE users SET last_login_at = ?1 WHERE id = ?2').bind(now, user.id),
    env.DB.prepare(
      `DELETE FROM sessions WHERE user_id = ?1 AND (absolute_expires_at <= ?2 OR id NOT IN (
         SELECT id FROM sessions WHERE user_id = ?1 AND absolute_expires_at > ?2
         ORDER BY created_at DESC LIMIT ?3
       ))`
    ).bind(user.id, now, MAX_SESSIONS_PER_USER),
  ])

  const secure = isSecureRequest(request, env)
  const todayUploads = await getTodayUploadCount(env, user.id, now)
  const res = json({ user: publicUserView(user, env.MEDIA_PUBLIC_BASE, todayUploads) })
  res.headers.append(
    'Set-Cookie',
    buildCookie(
      cookieName(SESSION_COOKIE, secure),
      accessToken,
      persistent ? accessTtl : null,
      'Lax',
      secure
    )
  )
  res.headers.append(
    'Set-Cookie',
    buildCookie(
      cookieName(REFRESH_COOKIE, secure),
      refreshToken,
      persistent ? absoluteTtl : null,
      'Strict',
      secure
    )
  )
  return res
}

function clearAuthCookies(request: Request, env: ApiEnv, res: Response): Response {
  const secure = isSecureRequest(request, env)
  res.headers.append('Set-Cookie', buildCookie(cookieName(SESSION_COOKIE, secure), '', 0, 'Lax', secure))
  res.headers.append('Set-Cookie', buildCookie(cookieName(REFRESH_COOKIE, secure), '', 0, 'Strict', secure))
  return res
}

export async function checkRateLimit(
  request: Request,
  env: ApiEnv,
  bucket: 'auth' | 'vote' | 'upload'
) {
  const limiter =
    bucket === 'auth' ? env.AUTH_LIMITER : bucket === 'vote' ? env.VOTE_LIMITER : env.UPLOAD_LIMITER
  if (!limiter) return
  const key = `${bucket}:${clientIp(request)}`
  const res = await limiter.limit({ key })
  if (!res.success) {
    throw new HttpError(429, '操作过于频繁，请稍后再试。', 'RATE_LIMITED')
  }
}

async function verifyAndConsumeCode(
  env: ApiEnv,
  email: string,
  code: unknown,
  purpose: MailPurpose
): Promise<{ challengeId: string }> {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) {
    throw new HttpError(400, '请输入 6 位邮箱验证码。', 'CODE_INVALID', 'code')
  }
  const now = nowSeconds()
  const challenge = await env.DB.prepare(
    `UPDATE email_codes
        SET attempts = attempts + 1
      WHERE email = ?1 AND purpose = ?2 AND expires_at > ?3 AND used_at IS NULL AND attempts < 5
      RETURNING challenge_id, digest`
  )
    .bind(email, purpose, now)
    .first<{ challenge_id: string; digest: string }>()

  if (!challenge) {
    throw new HttpError(401, '验证码错误或已失效，请重新获取。', 'CODE_INVALID', 'code')
  }
  const ok = await verifyHmacHex(
    env.AUTH_PEPPER,
    challenge.digest,
    `${purpose}:${email}:${challenge.challenge_id}:${code}`
  )
  if (!ok) {
    throw new HttpError(401, '验证码错误或已失效，请重新获取。', 'CODE_INVALID', 'code')
  }
  return { challengeId: challenge.challenge_id }
}

export async function handleAuthRoutes(
  request: Request,
  env: ApiEnv,
  pathname: string,
  ctx?: ExecutionContext
): Promise<Response> {
  if (pathname === '/api/auth/session' && request.method === 'GET') {
    const session = await getAuthenticatedSession(request, env)
    const secure = isSecureRequest(request, env)
    const cookies = parseCookies(request.headers.get('Cookie'))
    const hasRefresh = Boolean(!session && cookies[cookieName(REFRESH_COOKIE, secure)])
    const todayUploads = session ? await getTodayUploadCount(env, session.user.id) : undefined
    const turnstileEnabled = env.TURNSTILE_ENABLED === 'true' && Boolean(env.TURNSTILE_SECRET)
    return json({
      user: publicUserView(session?.user ?? null, env.MEDIA_PUBLIC_BASE, todayUploads),
      hasRefresh,
      turnstileEnabled,
      turnstileSiteKey: turnstileEnabled ? env.TURNSTILE_SITE_KEY || '' : '',
    })
  }

  if (pathname === '/api/auth/profile' && request.method === 'PATCH') {
    await checkRateLimit(request, env, 'auth')
    const session = await getAuthenticatedSession(request, env)
    if (!session) throw new HttpError(401, '请先登录。', 'SESSION_REQUIRED')
    const body = await readJson(request)
    const isAdminEmail = session.user.email.toLowerCase() === env.ADMIN_EMAIL.toLowerCase()
    const displayName = validateDisplayName(body.displayName, isAdminEmail)
    const now = nowSeconds()
    await env.DB.prepare('UPDATE users SET display_name = ?1, updated_at = ?2 WHERE id = ?3')
      .bind(displayName, now, session.user.id)
      .run()
    await recordAudit(env, session.user.id, 'user.update_profile', 'user', session.user.id, {
      displayName,
    })
    return json({
      user: publicUserView({ ...session.user, display_name: displayName }, env.MEDIA_PUBLIC_BASE),
    })
  }

  if (pathname === '/api/auth/avatar' && request.method === 'POST') {
    await checkRateLimit(request, env, 'auth')
    const cl = Number(request.headers.get('content-length'))
    if (Number.isFinite(cl) && cl > 1024 * 1024) {
      throw new HttpError(413, '头像文件过大。', 'AVATAR_TOO_LARGE')
    }
    const session = await getAuthenticatedSession(request, env)
    if (!session) throw new HttpError(401, '请先登录。', 'SESSION_REQUIRED')
    const form = await request.formData()
    const file = form.get('avatar')
    if (!file || typeof file === 'string' || typeof (file as Blob).arrayBuffer !== 'function') {
      throw new HttpError(400, '请选择头像图片。', 'AVATAR_REQUIRED')
    }
    const bytes = new Uint8Array(await (file as Blob).arrayBuffer())
    if (bytes.byteLength < 16 || bytes.byteLength > 512 * 1024) {
      throw new HttpError(400, '头像文件需在 512 KB 以内。', 'AVATAR_TOO_LARGE')
    }
    // Validate image magic bytes (WebP, PNG, or JPEG only)
    let ext: 'webp' | 'png' | 'jpg' | null = null
    let contentType = ''
    if (
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    ) {
      ext = 'webp'
      contentType = 'image/webp'
    } else if (
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47
    ) {
      ext = 'png'
      contentType = 'image/png'
    } else if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      ext = 'jpg'
      contentType = 'image/jpeg'
    }
    if (!ext) {
      throw new HttpError(400, '仅支持 WebP / PNG / JPG 头像。', 'AVATAR_INVALID')
    }

    const now = nowSeconds()
    const newKey = `avatar/${session.user.id}-${now}.${ext}`
    await env.PUBLIC_BUCKET.put(newKey, bytes, {
      httpMetadata: {
        contentType,
        cacheControl: 'public, max-age=31536000, immutable',
      },
    })

    const prevKey = session.user.avatar_key || null
    await env.DB.prepare('UPDATE users SET avatar_key = ?1, updated_at = ?2 WHERE id = ?3')
      .bind(newKey, now, session.user.id)
      .run()
    if (prevKey && prevKey !== newKey) {
      await env.PUBLIC_BUCKET.delete(prevKey).catch(() => {})
    }
    await recordAudit(env, session.user.id, 'user.update_avatar', 'user', session.user.id)
    const updatedUser: UserRecord = { ...session.user, avatar_key: newKey }
    return json({ user: publicUserView(updatedUser, env.MEDIA_PUBLIC_BASE) })
  }

  if (pathname === '/api/auth/code' && request.method === 'POST') {
    await checkRateLimit(request, env, 'auth')
    const body = await readJson(request)
    await verifyTurnstile(request, env, body.turnstileToken, 'auth')
    const email = normalizeEmail(body.email)
    if (!email) throw new HttpError(400, '请输入有效邮箱地址。', 'EMAIL_INVALID', 'email')
    const purpose: MailPurpose = body.purpose === 'reset' ? 'reset' : 'register'
    const now = nowSeconds()
    const code = generateSixDigitCode()
    const challengeId = crypto.randomUUID()
    const digest = await hmacHex(env.AUTH_PEPPER, `${purpose}:${email}:${challengeId}:${code}`)

    const emailKey = `mail:${email}:${Math.floor(now / 3600)}`
    const globalKey = `mail:global:${Math.floor(now / 86400)}`

    const [reserved] = await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO email_codes(email, challenge_id, purpose, digest, sent_at, expires_at, attempts, used_at, consumed_by)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6, 0, NULL, NULL
          WHERE coalesce((SELECT count FROM rate_buckets WHERE key = ?8), 0) < 5
            AND coalesce((SELECT count FROM rate_buckets WHERE key = ?9), 0) < 200
         ON CONFLICT(email) DO UPDATE SET
            challenge_id = excluded.challenge_id,
            purpose = excluded.purpose,
            digest = excluded.digest,
            sent_at = excluded.sent_at,
            expires_at = excluded.expires_at,
            attempts = 0,
            used_at = NULL,
            consumed_by = NULL
          WHERE email_codes.sent_at <= ?7
         RETURNING challenge_id`
      ).bind(email, challengeId, purpose, digest, now, now + 300, now - 60, emailKey, globalKey),
      env.DB.prepare(
        `INSERT INTO rate_buckets(key, count, expires_at)
         SELECT ?1, 1, ?2 WHERE EXISTS(SELECT 1 FROM email_codes WHERE email = ?3 AND challenge_id = ?4)
         ON CONFLICT(key) DO UPDATE SET count = count + 1`
      ).bind(emailKey, now + 3600, email, challengeId),
      env.DB.prepare(
        `INSERT INTO rate_buckets(key, count, expires_at)
         SELECT ?1, 1, ?2 WHERE EXISTS(SELECT 1 FROM email_codes WHERE email = ?3 AND challenge_id = ?4)
         ON CONFLICT(key) DO UPDATE SET count = count + 1`
      ).bind(globalKey, now + 86400, email, challengeId),
    ])

    if (!reserved.results.length) {
      throw new HttpError(429, '验证码发送较频繁，请 1 分钟后再试。', 'CODE_THROTTLED')
    }

    try {
      await sendVerificationCode(env, email, code, purpose)
    } catch {
      await env.DB.batch([
        env.DB.prepare('DELETE FROM email_codes WHERE email = ?1 AND challenge_id = ?2').bind(
          email,
          challengeId
        ),
        env.DB.prepare('UPDATE rate_buckets SET count = max(0, count - 1) WHERE key = ?1').bind(
          emailKey
        ),
        env.DB.prepare('UPDATE rate_buckets SET count = max(0, count - 1) WHERE key = ?1').bind(
          globalKey
        ),
      ])
      throw new HttpError(503, '验证码邮件暂时无法发送，请稍后重试。', 'MAIL_UNAVAILABLE')
    }

    return json({ ok: true, retryAfter: 60, expiresIn: 300 })
  }

  if (pathname === '/api/auth/register' && request.method === 'POST') {
    await checkRateLimit(request, env, 'auth')
    const body = await readJson(request)
    await verifyTurnstile(request, env, body.turnstileToken, 'auth')
    const email = normalizeEmail(body.email)
    if (!email) throw new HttpError(400, '请输入有效邮箱地址。', 'EMAIL_INVALID', 'email')
    const isAdminEmail = email === env.ADMIN_EMAIL.toLowerCase()
    const displayName = validateDisplayName(body.displayName, isAdminEmail)
    const password = validatePassword(body.password, true)
    const { challengeId } = await verifyAndConsumeCode(env, email, body.code, 'register')

    const existing = await env.DB.prepare('SELECT id FROM users WHERE email = ?1')
      .bind(email)
      .first<{ id: string }>()
    if (existing) {
      throw new HttpError(409, '该邮箱已注册，请直接登录或找回密码。', 'EMAIL_EXISTS', 'email')
    }

    const passwordHash = await hashPassword(password, env.AUTH_PEPPER)
    const now = nowSeconds()
    const userId = crypto.randomUUID()
    const role = isAdminEmail ? 'superadmin' : 'user'

    const seqRow = await env.DB.prepare(
      `UPDATE sequences SET next_val = next_val + 1 WHERE name = 'user_public_uid' RETURNING next_val - 1 AS uid`
    ).first<{ uid: number }>()
    const publicUid = seqRow?.uid || Math.floor(10000 + Math.random() * 89999)

    const [consumed] = await env.DB.batch([
      env.DB.prepare(
        `UPDATE email_codes SET used_at = ?1, consumed_by = ?2
          WHERE email = ?3 AND challenge_id = ?4 AND purpose = 'register' AND used_at IS NULL AND expires_at > ?1
         RETURNING challenge_id`
      ).bind(now, userId, email, challengeId),
      env.DB.prepare(
        `INSERT INTO users(id, public_uid, email, display_name, role, status, password_hash, credential_version, email_verified_at, created_at, updated_at, last_login_at)
         SELECT ?1, ?2, ?3, ?4, ?5, 'active', ?6, 1, ?7, ?7, ?7, ?7
          WHERE EXISTS(SELECT 1 FROM email_codes WHERE email = ?3 AND consumed_by = ?1)`
      ).bind(userId, publicUid, email, displayName, role, passwordHash, now),
    ])

    if (!consumed.results.length) {
      throw new HttpError(401, '验证码已被使用或过期，请重试。', 'CODE_EXPIRED')
    }

    const user = await env.DB.prepare('SELECT * FROM users WHERE id = ?1')
      .bind(userId)
      .first<UserRecord>()
    if (!user) throw new HttpError(500, '账户创建失败，请重试。')
    await recordAudit(env, user.id, 'user.register', 'user', user.id, { publicUid })
    return issueSessionResponse(request, env, user, true)
  }

  if (pathname === '/api/auth/login' && request.method === 'POST') {
    await checkRateLimit(request, env, 'auth')
    const body = await readJson(request)
    await verifyTurnstile(request, env, body.turnstileToken, 'auth')
    const email = normalizeEmail(body.email)
    const password = validatePassword(body.password, false)
    if (!email) throw new HttpError(401, '邮箱或密码错误。', 'INVALID_CREDENTIALS')

    const now = nowSeconds()
    const failKey = `loginfail:${email}:${Math.floor(now / 900)}`
    const failRow = await env.DB.prepare('SELECT count FROM rate_buckets WHERE key = ?1')
      .bind(failKey)
      .first<{ count: number }>()
    if ((failRow?.count ?? 0) >= 10) {
      throw new HttpError(429, '密码错误次数过多，请 15 分钟后再试或找回密码。', 'LOGIN_LOCKED')
    }

    const user = await env.DB.prepare('SELECT * FROM users WHERE email = ?1')
      .bind(email)
      .first<UserRecord>()

    const ok = await verifyPassword(password, user?.password_hash ?? null, env.AUTH_PEPPER)
    if (!ok || !user || user.status !== 'active') {
      await env.DB.prepare(
        `INSERT INTO rate_buckets(key, count, expires_at) VALUES(?1, 1, ?2)
         ON CONFLICT(key) DO UPDATE SET count = count + 1`
      )
        .bind(failKey, now + 900)
        .run()
      throw new HttpError(401, '邮箱或密码错误。', 'INVALID_CREDENTIALS')
    }
    await env.DB.prepare('DELETE FROM rate_buckets WHERE key = ?1').bind(failKey).run()
    const effectiveRole =
      user.email.toLowerCase() === env.ADMIN_EMAIL.toLowerCase() ? 'superadmin' : user.role

    // Optional TOTP 2FA second step when the user has opted in
    const mfa = await getUserMfa(env, user.id)
    if (mfa?.enabled === 1) {
      const ticket = randomToken(24)
      await env.DB.prepare(
        'INSERT INTO mfa_challenges(ticket, user_id, remember, expires_at, created_at) VALUES(?1, ?2, ?3, ?4, ?5)'
      )
        .bind(ticket, user.id, body.remember !== false ? 1 : 0, now + 300, now)
        .run()
      return json({ mfaRequired: true, mfaTicket: ticket })
    }

    return issueSessionResponse(
      request,
      env,
      { ...user, role: effectiveRole },
      body.remember !== false,
      ctx
    )
  }

  if (pathname === '/api/auth/mfa-verify' && request.method === 'POST') {
    await checkRateLimit(request, env, 'auth')
    const body = await readJson(request)
    const ticket = typeof body.ticket === 'string' ? body.ticket.trim() : ''
    if (!ticket) throw new HttpError(400, '验证票据无效，请重新登录。', 'MFA_TICKET_INVALID')
    const now = nowSeconds()
    const ch = await env.DB.prepare(
      `UPDATE mfa_challenges
          SET attempts = attempts + 1
        WHERE ticket = ?1 AND expires_at > ?2 AND attempts < 5
       RETURNING ticket, user_id, remember, attempts`
    )
      .bind(ticket, now)
      .first<{ ticket: string; user_id: string; remember: number; attempts: number }>()
    if (!ch) {
      await env.DB.prepare('DELETE FROM mfa_challenges WHERE ticket = ?1').bind(ticket).run()
      throw new HttpError(401, '二次验证已过期或尝试次数过多，请重新登录。', 'MFA_TICKET_EXPIRED')
    }

    const mfa = await getUserMfa(env, ch.user_id)
    if (!mfa || mfa.enabled !== 1) {
      await env.DB.prepare('DELETE FROM mfa_challenges WHERE ticket = ?1').bind(ticket).run()
      throw new HttpError(401, '二次验证状态异常，请重新登录。', 'MFA_INVALID')
    }
    const check = await verifyUserMfaInput(env, mfa, body.code, now)
    if (!check.ok) {
      if (ch.attempts >= 5) {
        await env.DB.prepare('DELETE FROM mfa_challenges WHERE ticket = ?1').bind(ticket).run()
        throw new HttpError(429, '验证码错误次数过多，请重新登录。', 'MFA_TICKET_LOCKED')
      }
      throw new HttpError(401, '动态验证码或恢复码无效。', 'MFA_CODE_INVALID')
    }
    const consumedTicket = await env.DB.prepare(
      'DELETE FROM mfa_challenges WHERE ticket = ?1 RETURNING ticket'
    )
      .bind(ticket)
      .first<{ ticket: string }>()
    if (!consumedTicket) {
      throw new HttpError(401, '二次验证票据已失效，请重新登录。', 'MFA_TICKET_EXPIRED')
    }
    const user = await env.DB.prepare("SELECT * FROM users WHERE id = ?1 AND status = 'active'")
      .bind(ch.user_id)
      .first<UserRecord>()
    if (!user) throw new HttpError(401, '账号状态异常。', 'SESSION_REQUIRED')
    const effectiveRole =
      user.email.toLowerCase() === env.ADMIN_EMAIL.toLowerCase() ? 'superadmin' : user.role
    if (check.via === 'recovery') {
      await recordAudit(env, user.id, 'user.mfa_recovery_used', 'user', user.id)
    }
    return issueSessionResponse(request, env, { ...user, role: effectiveRole }, ch.remember === 1, ctx)
  }

  if (pathname === '/api/auth/revoke-all' && request.method === 'POST') {
    const session = await getAuthenticatedSession(request, env)
    if (!session) throw new HttpError(401, '请先登录。', 'SESSION_REQUIRED')
    const now = nowSeconds()
    await env.DB.batch([
      env.DB.prepare(
        'UPDATE users SET credential_version = credential_version + 1, updated_at = ?1 WHERE id = ?2'
      ).bind(now, session.user.id),
      env.DB.prepare('DELETE FROM sessions WHERE user_id = ?1').bind(session.user.id),
    ])
    await recordAudit(env, session.user.id, 'user.revoke_all_sessions', 'user', session.user.id)
    return clearAuthCookies(request, env, json({ ok: true }))
  }

  if (pathname === '/api/auth/refresh' && request.method === 'POST') {
    const secure = isSecureRequest(request, env)
    const cookies = parseCookies(request.headers.get('Cookie'))
    const rawRefresh = cookies[cookieName(REFRESH_COOKIE, secure)]
    if (!rawRefresh) throw new HttpError(401, '请重新登录。', 'SESSION_REQUIRED')

    const prevHash = await sha256Hex('refresh:' + rawRefresh)
    const now = nowSeconds()
    const nextAccess = randomToken(32)
    const nextRefresh = randomToken(32)
    const [nextAccessHash, nextRefreshHash] = await Promise.all([
      sha256Hex(nextAccess),
      sha256Hex('refresh:' + nextRefresh),
    ])

    const [rotated] = await env.DB.batch([
      env.DB.prepare(
        `UPDATE sessions
            SET token_hash = ?1, refresh_hash = ?2, last_rotated_at = ?3,
                expires_at = min(
                  CASE
                    WHEN EXISTS(SELECT 1 FROM users u WHERE u.id = sessions.user_id AND (u.role = 'superadmin' OR lower(u.email) = lower(?6)))
                      THEN ?7
                    ELSE ?4
                  END,
                  absolute_expires_at
                ),
                sudo_until = 0
          WHERE refresh_hash = ?5 AND absolute_expires_at > ?3
            AND EXISTS(SELECT 1 FROM users u WHERE u.id = sessions.user_id AND u.status = 'active' AND u.credential_version = sessions.credential_version)
         RETURNING id, user_id, persistent, expires_at, absolute_expires_at`
      ).bind(
        nextAccessHash,
        nextRefreshHash,
        now,
        now + ACCESS_SECONDS,
        prevHash,
        env.ADMIN_EMAIL,
        now + SUPER_ACCESS_SECONDS
      ),
      env.DB.prepare(
        `INSERT OR IGNORE INTO used_session_refreshes(refresh_hash, session_id, used_at)
         SELECT ?1, id, ?2 FROM sessions WHERE refresh_hash = ?3`
      ).bind(prevHash, now, nextRefreshHash),
    ])

    const row = rotated.results[0] as
      | { id: string; user_id: string; persistent: number; expires_at: number; absolute_expires_at: number }
      | undefined
    if (!row) {
      const replay = await env.DB.prepare(
        'SELECT used_at, session_id FROM used_session_refreshes WHERE refresh_hash = ?1'
      )
        .bind(prevHash)
        .first<{ used_at: number; session_id: string }>()
      if (replay && now - replay.used_at < REFRESH_OVERLAP_SECONDS) {
        throw new HttpError(409, '会话正在续期，请稍候。', 'SESSION_REFRESH_IN_PROGRESS')
      }
      if (replay) {
        await env.DB.prepare('DELETE FROM sessions WHERE id = ?1').bind(replay.session_id).run()
      }
      throw new HttpError(401, '请重新登录。', 'SESSION_REQUIRED')
    }

    const user = await env.DB.prepare('SELECT * FROM users WHERE id = ?1 AND status = \'active\'')
      .bind(row.user_id)
      .first<UserRecord>()
    if (!user) throw new HttpError(401, '请重新登录。', 'SESSION_REQUIRED')

    const effectiveRole =
      user.email.toLowerCase() === env.ADMIN_EMAIL.toLowerCase() ? 'superadmin' : user.role
    const todayUploads = await getTodayUploadCount(env, user.id, now)
    const res = json({
      user: publicUserView({ ...user, role: effectiveRole }, env.MEDIA_PUBLIC_BASE, todayUploads),
    })
    const remAccess = row.persistent ? Math.max(0, row.expires_at - now) : null
    const remRefresh = row.persistent ? Math.max(0, row.absolute_expires_at - now) : null
    res.headers.append('Set-Cookie', buildCookie(cookieName(SESSION_COOKIE, secure), nextAccess, remAccess, 'Lax', secure))
    res.headers.append('Set-Cookie', buildCookie(cookieName(REFRESH_COOKIE, secure), nextRefresh, remRefresh, 'Strict', secure))
    return res
  }

  if (pathname === '/api/auth/reset' && request.method === 'POST') {
    await checkRateLimit(request, env, 'auth')
    const body = await readJson(request)
    await verifyTurnstile(request, env, body.turnstileToken, 'auth')
    const email = normalizeEmail(body.email)
    if (!email) throw new HttpError(400, '请输入有效邮箱地址。', 'EMAIL_INVALID', 'email')
    const newPassword = validatePassword(body.password, true)
    const { challengeId } = await verifyAndConsumeCode(env, email, body.code, 'reset')

    const user = await env.DB.prepare('SELECT id FROM users WHERE email = ?1 AND status = \'active\'')
      .bind(email)
      .first<{ id: string }>()
    if (!user) throw new HttpError(401, '验证码错误或账户不存在。', 'RESET_FAILED')

    const nextHash = await hashPassword(newPassword, env.AUTH_PEPPER)
    const now = nowSeconds()

    const [consumed] = await env.DB.batch([
      env.DB.prepare(
        `UPDATE email_codes
            SET used_at = ?1, consumed_by = ?2
          WHERE email = ?3 AND challenge_id = ?4 AND used_at IS NULL AND expires_at > ?1
         RETURNING challenge_id`
      ).bind(now, user.id, email, challengeId),
      env.DB.prepare(
        `UPDATE users
            SET password_hash = ?1, credential_version = credential_version + 1, updated_at = ?2
          WHERE id = ?3
            AND EXISTS(SELECT 1 FROM email_codes WHERE email = ?4 AND challenge_id = ?5 AND consumed_by = ?3)`
      ).bind(nextHash, now, user.id, email, challengeId),
      env.DB.prepare(
        `DELETE FROM sessions
          WHERE user_id = ?1
            AND EXISTS(SELECT 1 FROM email_codes WHERE email = ?2 AND challenge_id = ?3 AND consumed_by = ?1)`
      ).bind(user.id, email, challengeId),
    ])
    if (!consumed.results.length) {
      throw new HttpError(401, '验证码已被使用或过期，请重新获取。', 'CODE_EXPIRED')
    }
    await recordAudit(env, user.id, 'user.password_reset', 'user', user.id)
    return clearAuthCookies(request, env, json({ ok: true }))
  }

  if (pathname === '/api/auth/logout' && request.method === 'POST') {
    const secure = isSecureRequest(request, env)
    const cookies = parseCookies(request.headers.get('Cookie'))
    const access = cookies[cookieName(SESSION_COOKIE, secure)]
    const refresh = cookies[cookieName(REFRESH_COOKIE, secure)]
    if (access || refresh) {
      const [ah, rh] = await Promise.all([
        access ? sha256Hex(access) : Promise.resolve(null),
        refresh ? sha256Hex('refresh:' + refresh) : Promise.resolve(null),
      ])
      await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?1 OR refresh_hash = ?2')
        .bind(ah, rh)
        .run()
    }
    return clearAuthCookies(request, env, json({ ok: true }))
  }

  // Data protection right-to-erasure: delete own account, revoke sessions, purge personal R2 uploads
  if (pathname === '/api/auth/account' && request.method === 'DELETE') {
    await checkRateLimit(request, env, 'auth')
    const session = await getAuthenticatedSession(request, env)
    if (!session) throw new HttpError(401, '请先登录。', 'SESSION_REQUIRED')
    if (session.user.role === 'superadmin') {
      throw new HttpError(403, '超级管理员账号不可通过自助接口注销。', 'ADMIN_PROTECTED')
    }
    const body = await readJson(request)
    const pw = validatePassword(body.password, false)
    const row = await env.DB.prepare('SELECT password_hash, avatar_key FROM users WHERE id = ?1')
      .bind(session.user.id)
      .first<{ password_hash: string; avatar_key: string | null }>()
    const ok = await verifyPassword(pw, row?.password_hash ?? null, env.AUTH_PEPPER)
    if (!ok) throw new HttpError(401, '当前密码校验失败。', 'INVALID_CREDENTIALS')

    const uploads = await env.DB.prepare(
      `SELECT id, staging_gif_key, staging_poster_key, public_gif_key, public_poster_key,
              trash_gif_key, trash_poster_key
         FROM ambers WHERE author_id = ?1`
    )
      .bind(session.user.id)
      .all<{
        id: string
        staging_gif_key: string | null
        staging_poster_key: string | null
        public_gif_key: string | null
        public_poster_key: string | null
        trash_gif_key: string | null
        trash_poster_key: string | null
      }>()

    const publicKeysToPurge: Array<string | null> = []
    if (row?.avatar_key) {
      await env.PUBLIC_BUCKET.delete(row.avatar_key).catch(() => {})
      publicKeysToPurge.push(row.avatar_key)
    }
    for (const u of uploads.results) {
      if (u.staging_gif_key) await env.STAGING_BUCKET.delete(u.staging_gif_key).catch(() => {})
      if (u.staging_poster_key) await env.STAGING_BUCKET.delete(u.staging_poster_key).catch(() => {})
      if (u.trash_gif_key) await env.STAGING_BUCKET.delete(u.trash_gif_key).catch(() => {})
      if (u.trash_poster_key) await env.STAGING_BUCKET.delete(u.trash_poster_key).catch(() => {})
      if (u.public_gif_key) {
        await env.PUBLIC_BUCKET.delete(u.public_gif_key).catch(() => {})
        publicKeysToPurge.push(u.public_gif_key)
      }
      if (u.public_poster_key) {
        await env.PUBLIC_BUCKET.delete(u.public_poster_key).catch(() => {})
        publicKeysToPurge.push(u.public_poster_key)
      }
    }

    const now = nowSeconds()
    const anonEmail = `deleted-${session.user.id}@deleted.invalid`
    await env.DB.batch([
      env.DB.prepare('DELETE FROM sessions WHERE user_id = ?1').bind(session.user.id),
      env.DB.prepare('DELETE FROM user_mfa WHERE user_id = ?1').bind(session.user.id),
      env.DB.prepare('DELETE FROM mfa_challenges WHERE user_id = ?1').bind(session.user.id),
      env.DB.prepare(
        `UPDATE ambers SET status = 'removed', staging_gif_key = NULL, staging_poster_key = NULL,
            public_gif_key = NULL, public_poster_key = NULL, trash_gif_key = NULL, trash_poster_key = NULL,
            deleted_at = NULL, hot_score = 0, updated_at = ?1 WHERE author_id = ?2`
      ).bind(now, session.user.id),
      env.DB.prepare(
        `UPDATE users SET status = 'deleted', email = ?1, display_name = '已注销用户', avatar_key = NULL,
            password_hash = 'deleted', credential_version = credential_version + 1, updated_at = ?2
          WHERE id = ?3`
      ).bind(anonEmail, now, session.user.id),
    ])
    await Promise.all([
      purgeCdnUrls(env, publicKeysToPurge),
      bumpSystemGen(env, 'feed_gen'),
      bumpSystemGen(env, 'zones_gen'),
    ])
    await recordAudit(env, session.user.id, 'user.delete_account', 'user', session.user.id)
    return clearAuthCookies(request, env, json({ ok: true }))
  }

  throw new HttpError(404, '认证接口不存在。', 'NOT_FOUND')
}
