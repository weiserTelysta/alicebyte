import { pingIndexNow } from './amberPage'
import { checkRateLimit, getAuthenticatedSession, recordAudit, shanghaiDayStartSeconds } from './auth'
import { HttpError, json, nowSeconds, readJson } from './http'
import { sendSecurityAlert } from './mail'
import {
  buildOtpAuthUri,
  bumpSystemGen,
  checkDestructiveCircuitBreaker,
  decryptTotpSecret,
  encryptTotpSecret,
  generateRecoveryCodes,
  generateTotpSecret,
  getUserMfa,
  hashRecoveryCodes,
  verifyTotpCode,
  verifyUserMfaInput,
} from './mfa'
import { pushNotification, sanitizeAnnouncementLink } from './notifications'
import { validatePassword, verifyPassword } from './passwords'
import { computeHotScore, recomputeRollingScores, writeDailyColdBackup } from './ranking'
import type { ApiEnv, UserRecord } from './types'
import { handleConsoleZoneRoutes, resolveAmberZoneMemberships } from './zones'

function isSuperAdmin(user: UserRecord, env: ApiEnv): boolean {
  return (
    user.role === 'superadmin' && user.email.toLowerCase() === env.ADMIN_EMAIL.toLowerCase()
  )
}

interface StaffSession {
  user: UserRecord
  sessionId: string
  sudoUntil: number
  isSuper: boolean
}

async function requireStaff(request: Request, env: ApiEnv): Promise<StaffSession> {
  const session = await getAuthenticatedSession(request, env)
  if (!session) throw new HttpError(401, '请先使用管理员账号登录。', 'SESSION_REQUIRED')
  const isSuper = isSuperAdmin(session.user, env)
  if (isSuper || session.user.role === 'admin') {
    return {
      user: session.user,
      sessionId: session.sessionId,
      sudoUntil: session.sudoUntil,
      isSuper,
    }
  }
  throw new HttpError(403, '仅管理员或超级管理员可访问控制台。', 'ADMIN_REQUIRED')
}

export async function purgeCdnUrls(env: ApiEnv, keys: Array<string | null>) {
  if (!env.CF_ZONE_ID || !env.CF_PURGE_TOKEN) return
  const base = env.MEDIA_PUBLIC_BASE.replace(/\/+$/, '')
  const files = keys.filter(Boolean).map((k) => `${base}/${k}`)
  if (!files.length) return
  await fetch(`https://api.cloudflare.com/client/v4/zones/${env.CF_ZONE_ID}/purge_cache`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.CF_PURGE_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ files }),
  }).catch(() => {})
}

function maskEmail(email: string): string {
  const [local, domain] = String(email || '').split('@')
  if (!domain) return '***'
  const head = local.slice(0, Math.min(2, local.length))
  return `${head}***@${domain}`
}

export async function handleConsoleApi(
  request: Request,
  env: ApiEnv,
  subPath: string,
  ctx?: ExecutionContext
): Promise<Response> {
  const staff = await requireStaff(request, env)
  const admin = staff.user
  const actorIsSuper = staff.isSuper

  async function requireSuperSudo(): Promise<void> {
    if (!actorIsSuper) {
      throw new HttpError(403, '仅超级管理员可执行此操作。', 'SUPERADMIN_REQUIRED')
    }
    if (staff.sudoUntil > nowSeconds()) return
    const mfa = await getUserMfa(env, admin.id)
    const hint = mfa?.enabled === 1 ? '请输入动态验证码（TOTP）完成二次确认。' : '请重新输入当前登录密码完成二次确认。'
    throw new HttpError(403, hint, 'STEP_UP_REQUIRED')
  }

  // 0. Dynamic Themed Zones management (superadmin manages zones; admins can list & curate amber-zone bindings)
  if (subPath === '/api/zones' || subPath.startsWith('/api/zones/')) {
    return handleConsoleZoneRoutes(request, env, subPath, admin, actorIsSuper, requireSuperSudo, ctx)
  }

  // 0b. Superadmin Security Center: status, optional TOTP setup/confirm/disable, 5-min sudo step-up, cold backup trigger
  if (subPath === '/api/security/status' && request.method === 'GET') {
    if (!actorIsSuper) {
      throw new HttpError(403, '仅超级管理员可访问安全中心。', 'SUPERADMIN_REQUIRED')
    }
    const [mfa, sessionsRes, trashCnt, backupList] = await Promise.all([
      getUserMfa(env, admin.id),
      env.DB.prepare(
        `SELECT id, user_agent, ip_hint, created_at, last_rotated_at, expires_at
           FROM sessions WHERE user_id = ?1 AND absolute_expires_at > ?2
          ORDER BY created_at DESC LIMIT 15`
      )
        .bind(admin.id, nowSeconds())
        .all(),
      env.DB.prepare('SELECT count(*) AS n FROM ambers WHERE deleted_at IS NOT NULL').first<{
        n: number
      }>(),
      env.STAGING_BUCKET.list({ prefix: 'backups/', limit: 15 }),
    ])
    let recoveryRemaining = 0
    if (mfa?.enabled === 1) {
      try {
        const arr = JSON.parse(mfa.recovery_codes_json || '[]')
        if (Array.isArray(arr)) recoveryRemaining = arr.length
      } catch {}
    }
    const backups = backupList.objects
      .map((o) => ({ key: o.key, size: o.size, uploaded: Math.floor(o.uploaded.getTime() / 1000) }))
      .sort((a, b) => b.uploaded - a.uploaded)
    return json({
      mfaEnabled: Boolean(mfa?.enabled === 1),
      mfaEnabledAt: mfa?.enabled_at || null,
      recoveryRemaining,
      sudoActive: staff.sudoUntil > nowSeconds(),
      sudoUntil: staff.sudoUntil,
      currentSessionId: staff.sessionId,
      sessions: sessionsRes.results,
      trashCount: trashCnt?.n ?? 0,
      backups,
    })
  }

  if (subPath === '/api/security/sudo' && request.method === 'POST') {
    await checkRateLimit(request, env, 'auth')
    if (!actorIsSuper) {
      throw new HttpError(403, '仅超级管理员可执行提权确认。', 'SUPERADMIN_REQUIRED')
    }
    const body = await readJson(request)
    const now = nowSeconds()
    const sudoFailKey = `sudofail:${admin.id}:${Math.floor(now / 900)}`
    const failRow = await env.DB.prepare('SELECT count FROM rate_buckets WHERE key = ?1')
      .bind(sudoFailKey)
      .first<{ count: number }>()
    if ((failRow?.count ?? 0) >= 5) {
      throw new HttpError(429, '提权验证失败次数过多，请 15 分钟后再试。', 'SUDO_LOCKED')
    }

    const recordSudoFail = async () => {
      await env.DB.prepare(
        `INSERT INTO rate_buckets(key, count, bytes, expires_at) VALUES(?1, 1, 0, ?2)
         ON CONFLICT(key) DO UPDATE SET count = count + 1`
      )
        .bind(sudoFailKey, now + 900)
        .run()
    }

    const mfa = await getUserMfa(env, admin.id)
    if (mfa?.enabled === 1) {
      const check = await verifyUserMfaInput(env, mfa, body.code, now)
      if (!check.ok) {
        await recordSudoFail()
        throw new HttpError(401, '动态验证码或恢复码无效。', 'MFA_CODE_INVALID')
      }
    } else {
      const pw = validatePassword(body.password, false)
      const row = await env.DB.prepare('SELECT password_hash FROM users WHERE id = ?1')
        .bind(admin.id)
        .first<{ password_hash: string }>()
      const ok = await verifyPassword(pw, row?.password_hash ?? null, env.AUTH_PEPPER)
      if (!ok) {
        await recordSudoFail()
        throw new HttpError(401, '当前密码校验失败。', 'INVALID_CREDENTIALS')
      }
    }
    await env.DB.prepare('DELETE FROM rate_buckets WHERE key = ?1').bind(sudoFailKey).run()
    const sudoUntil = now + 300
    await env.DB.prepare('UPDATE sessions SET sudo_until = ?1 WHERE id = ?2')
      .bind(sudoUntil, staff.sessionId)
      .run()
    await recordAudit(env, admin.id, 'security.sudo_granted', 'user', admin.id)
    return json({ ok: true, sudoUntil })
  }

  if (subPath === '/api/security/mfa/setup' && request.method === 'POST') {
    await requireSuperSudo()
    const existingMfa = await getUserMfa(env, admin.id)
    if (existingMfa?.enabled === 1) {
      throw new HttpError(
        409,
        '双因素验证已开启，如需更换密钥请先关闭现有 2FA。',
        'MFA_ALREADY_ENABLED'
      )
    }
    const secret = generateTotpSecret()
    const enc = await encryptTotpSecret(env, secret)
    const now = nowSeconds()
    await env.DB.prepare(
      `INSERT INTO user_mfa(user_id, totp_secret_enc, recovery_codes_json, enabled, enabled_at, last_used_step, updated_at)
       VALUES(?1, ?2, '[]', 0, NULL, 0, ?3)
       ON CONFLICT(user_id) DO UPDATE SET totp_secret_enc = excluded.totp_secret_enc, enabled = 0, last_used_step = 0, updated_at = excluded.updated_at`
    )
      .bind(admin.id, enc, now)
      .run()
    return json({
      secret,
      otpauthUri: buildOtpAuthUri(admin.email, secret),
    })
  }

  if (subPath === '/api/security/mfa/confirm' && request.method === 'POST') {
    await requireSuperSudo()
    const body = await readJson(request)
    const mfa = await getUserMfa(env, admin.id)
    if (!mfa) throw new HttpError(400, '请先点击生成 2FA 密钥。', 'MFA_SETUP_REQUIRED')
    const secret = await decryptTotpSecret(env, mfa.totp_secret_enc)
    const now = nowSeconds()
    const check = await verifyTotpCode(secret, body.code, now, 0)
    if (!check.valid) {
      throw new HttpError(400, '6 位动态验证码不正确，请确认设备时间准确。', 'MFA_CODE_INVALID')
    }
    const recoveryCodes = generateRecoveryCodes(10)
    const hashes = await hashRecoveryCodes(env, recoveryCodes)
    await env.DB.prepare(
      `UPDATE user_mfa SET enabled = 1, enabled_at = ?1, last_used_step = ?2, recovery_codes_json = ?3, updated_at = ?1
        WHERE user_id = ?4`
    )
      .bind(now, check.step, JSON.stringify(hashes), admin.id)
      .run()
    await recordAudit(env, admin.id, 'security.mfa_enabled', 'user', admin.id)
    return json({ ok: true, recoveryCodes })
  }

  if (subPath === '/api/security/mfa/disable' && request.method === 'POST') {
    await requireSuperSudo()
    await env.DB.prepare('DELETE FROM user_mfa WHERE user_id = ?1').bind(admin.id).run()
    await recordAudit(env, admin.id, 'security.mfa_disabled', 'user', admin.id)
    return json({ ok: true })
  }

  if (subPath === '/api/security/cold-backup' && request.method === 'POST') {
    await requireSuperSudo()
    const res = await writeDailyColdBackup(env)
    await recordAudit(env, admin.id, 'backup.cold_r2_snapshot', 'system', null, res)
    return json({ ok: true, ...res })
  }

  // 0c. 30-day Soft-delete Trash Inbox & 1-click Restore (superadmin)
  if (subPath === '/api/trash' && request.method === 'GET') {
    if (!actorIsSuper) {
      throw new HttpError(403, '仅超级管理员可查看作品回收站。', 'SUPERADMIN_REQUIRED')
    }
    const rows = await env.DB.prepare(
      `SELECT a.id, a.title, a.category, a.bvid, a.reject_reason, a.like_count, a.deleted_at,
              a.trash_gif_key, a.trash_poster_key,
              u.display_name AS author_name, u.public_uid AS author_uid
         FROM ambers a JOIN users u ON u.id = a.author_id
        WHERE a.deleted_at IS NOT NULL
        ORDER BY a.deleted_at DESC
        LIMIT 80`
    ).all()
    return json({ items: rows.results })
  }

  const restoreMatch = /^\/api\/ambers\/([a-zA-Z0-9_-]{8,32})\/restore$/.exec(subPath)
  if (restoreMatch && request.method === 'POST') {
    await requireSuperSudo()
    const amberId = restoreMatch[1]
    const row = await env.DB.prepare(
      `SELECT id, storage_rev, trash_gif_key, trash_poster_key, like_count, weighted_impressions, boost_factor, approved_at, deleted_at
         FROM ambers WHERE id = ?1 AND deleted_at IS NOT NULL`
    )
      .bind(amberId)
      .first<{
        id: string
        storage_rev: number
        trash_gif_key: string | null
        trash_poster_key: string | null
        like_count: number
        weighted_impressions: number
        boost_factor: number
        approved_at: number | null
        deleted_at: number
      }>()
    if (!row || !row.trash_gif_key || !row.trash_poster_key) {
      throw new HttpError(404, '回收站中找不到可恢复的媒体文件。', 'TRASH_NOT_FOUND')
    }
    const [gifObj, posterObj] = await Promise.all([
      env.STAGING_BUCKET.get(row.trash_gif_key),
      env.STAGING_BUCKET.get(row.trash_poster_key),
    ])
    if (!gifObj || !posterObj) {
      throw new HttpError(404, '回收站暂存媒体已过期清理，无法恢复。', 'TRASH_MEDIA_MISSING')
    }

    const nextRev = (row.storage_rev || 1) + 1
    const posterExtMatch = /\.(webp|png|jpg)$/.exec(row.trash_poster_key)
    const posterExt = (posterExtMatch?.[1] || 'webp') as 'webp' | 'png' | 'jpg'
    const posterContentType =
      posterObj.httpMetadata?.contentType ||
      (posterExt === 'png' ? 'image/png' : posterExt === 'jpg' ? 'image/jpeg' : 'image/webp')
    const pubGifKey = `amber/${amberId}-${nextRev}.gif`
    const pubPosterKey = `amber/${amberId}-${nextRev}.${posterExt}`
    await Promise.all([
      env.PUBLIC_BUCKET.put(pubGifKey, await gifObj.arrayBuffer(), {
        httpMetadata: {
          contentType: 'image/gif',
          cacheControl: 'public, max-age=31536000, immutable',
        },
      }),
      env.PUBLIC_BUCKET.put(pubPosterKey, await posterObj.arrayBuffer(), {
        httpMetadata: {
          contentType: posterContentType,
          cacheControl: 'public, max-age=31536000, immutable',
        },
      }),
    ])

    const now = nowSeconds()
    const restoredApprovedAt = row.approved_at || now
    const score = computeHotScore({
      likeCount: row.like_count,
      weightedImpressions: row.weighted_impressions,
      approvedAt: restoredApprovedAt,
      now,
      boostFactor: row.boost_factor,
    })
    await env.DB.prepare(
      `UPDATE ambers
          SET status = 'approved', storage_rev = ?1, public_gif_key = ?2, public_poster_key = ?3,
              trash_gif_key = NULL, trash_poster_key = NULL, deleted_at = NULL,
              reject_reason = NULL, hot_score = ?4, updated_at = ?5
        WHERE id = ?6`
    )
      .bind(nextRev, pubGifKey, pubPosterKey, score, now, amberId)
      .run()
    await Promise.all([
      env.STAGING_BUCKET.delete(row.trash_gif_key).catch(() => {}),
      env.STAGING_BUCKET.delete(row.trash_poster_key).catch(() => {}),
      bumpSystemGen(env, 'feed_gen'),
      bumpSystemGen(env, 'zones_gen'),
      recordAudit(env, admin.id, 'amber.restore', 'amber', amberId, { nextRev }),
    ])
    return json({ ok: true, id: amberId })
  }

  // 1. Overview stats & recent audit log (superadmin only)
  if (subPath === '/api/overview' && request.method === 'GET') {
    if (!actorIsSuper) {
      throw new HttpError(403, '仅超级管理员可查看系统概览与审计日志。', 'SUPERADMIN_REQUIRED')
    }
    const [pendingCnt, approvedCnt, openReportsCnt, openBugsCnt, userCnt, errorLogCnt, zonesCnt, trashCnt, recentAudit] =
      await Promise.all([
        env.DB.prepare("SELECT count(*) AS n FROM ambers WHERE status = 'pending'").first<{ n: number }>(),
        env.DB.prepare("SELECT count(*) AS n FROM ambers WHERE status = 'approved'").first<{ n: number }>(),
        env.DB.prepare("SELECT count(*) AS n FROM amber_reports WHERE status = 'open'").first<{ n: number }>(),
        env.DB.prepare("SELECT count(*) AS n FROM bug_reports WHERE status = 'open'").first<{ n: number }>(),
        env.DB.prepare("SELECT count(*) AS n FROM users WHERE status = 'active'").first<{ n: number }>(),
        env.DB.prepare('SELECT count(*) AS n FROM error_logs WHERE created_at >= ?1')
          .bind(nowSeconds() - 7 * 86400)
          .first<{ n: number }>(),
        env.DB.prepare("SELECT count(*) AS n FROM zones WHERE status = 'active'").first<{ n: number }>(),
        env.DB.prepare('SELECT count(*) AS n FROM ambers WHERE deleted_at IS NOT NULL').first<{ n: number }>(),
        env.DB.prepare(
          'SELECT id, actor_id, action, target_type, target_id, detail_json, created_at FROM audit_events ORDER BY created_at DESC LIMIT 30'
        ).all(),
      ])
    return json({
      counts: {
        pending: pendingCnt?.n ?? 0,
        approved: approvedCnt?.n ?? 0,
        openReports: openReportsCnt?.n ?? 0,
        openBugs: openBugsCnt?.n ?? 0,
        activeUsers: userCnt?.n ?? 0,
        recentErrors7d: errorLogCnt?.n ?? 0,
        activeZones: zonesCnt?.n ?? 0,
        trashCount: trashCnt?.n ?? 0,
      },
      audit: recentAudit.results,
    })
  }

  // 2. Pending review queue (includes author-selected / auto-matched zoneSlugs)
  if (subPath === '/api/pending' && request.method === 'GET') {
    const rows = await env.DB.prepare(
      `SELECT a.id, a.title, a.category, a.caption, a.tags_json, a.bvid, a.bili_page, a.start_sec, a.end_sec,
              a.gif_bytes, a.width, a.height, a.frame_count, a.duration_ms, a.preset, a.created_at,
              u.id AS author_id, u.display_name AS author_name, u.public_uid AS author_uid, u.role AS author_role
         FROM ambers a JOIN users u ON u.id = a.author_id
        WHERE a.status = 'pending'
        ORDER BY a.created_at ASC LIMIT 50`
    ).all<{ id: string } & Record<string, unknown>>()
    const zMap = await resolveAmberZoneMemberships(
      env,
      rows.results.map((r) => r.id)
    )
    const items = rows.results.map((r) => ({ ...r, zoneSlugs: zMap.get(r.id) || [] }))
    return json({ items })
  }

  // 3. Stream private STAGING_BUCKET media ONLY to admin for moderation preview
  const mediaMatch = /^\/api\/staging-media\/([a-zA-Z0-9_-]{8,32})$/.exec(subPath)
  if (mediaMatch && request.method === 'GET') {
    const amberId = mediaMatch[1]
    const row = await env.DB.prepare(
      "SELECT staging_gif_key FROM ambers WHERE id = ?1 AND status = 'pending'"
    )
      .bind(amberId)
      .first<{ staging_gif_key: string | null }>()
    if (!row?.staging_gif_key) throw new HttpError(404, '暂存文件不存在。', 'NOT_FOUND')
    const obj = await env.STAGING_BUCKET.get(row.staging_gif_key)
    if (!obj) throw new HttpError(404, '暂存 R2 对象缺失。', 'NOT_FOUND')
    return new Response(obj.body, {
      status: 200,
      headers: {
        'Content-Type': 'image/gif',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  }

  // 4. Approve pending amber (copies staging -> public bucket, deletes staging, sets approved_at)
  const approveMatch = /^\/api\/ambers\/([a-zA-Z0-9_-]{8,32})\/approve$/.exec(subPath)
  if (approveMatch && request.method === 'POST') {
    const amberId = approveMatch[1]
    await readJson(request).catch(() => ({}))

    const row = await env.DB.prepare(
      `SELECT id, author_id, title, storage_rev, staging_gif_key, staging_poster_key, status
         FROM ambers WHERE id = ?1`
    )
      .bind(amberId)
      .first<{
        id: string
        author_id: string
        title: string
        storage_rev: number
        staging_gif_key: string | null
        staging_poster_key: string | null
        status: string
      }>()

    if (!row || row.status !== 'pending' || !row.staging_gif_key || !row.staging_poster_key) {
      throw new HttpError(404, '待审作品不存在或已处理。', 'NOT_FOUND')
    }

    const [gifObj, posterObj] = await Promise.all([
      env.STAGING_BUCKET.get(row.staging_gif_key),
      env.STAGING_BUCKET.get(row.staging_poster_key),
    ])
    if (!gifObj || !posterObj) {
      throw new HttpError(404, '暂存媒体对象缺失，无法过审。', 'STAGING_MISSING')
    }

    const posterExtMatch = /\.(webp|png|jpg)$/.exec(row.staging_poster_key)
    const posterExt = (posterExtMatch?.[1] || 'webp') as 'webp' | 'png' | 'jpg'
    const posterContentType =
      posterObj.httpMetadata?.contentType ||
      (posterExt === 'png' ? 'image/png' : posterExt === 'jpg' ? 'image/jpeg' : 'image/webp')

    const pubGifKey = `amber/${amberId}-${row.storage_rev}.gif`
    const pubPosterKey = `amber/${amberId}-${row.storage_rev}.${posterExt}`

    await Promise.all([
      env.PUBLIC_BUCKET.put(pubGifKey, await gifObj.arrayBuffer(), {
        httpMetadata: {
          contentType: 'image/gif',
          cacheControl: 'public, max-age=31536000, immutable',
        },
      }),
      env.PUBLIC_BUCKET.put(pubPosterKey, await posterObj.arrayBuffer(), {
        httpMetadata: {
          contentType: posterContentType,
          cacheControl: 'public, max-age=31536000, immutable',
        },
      }),
    ])

    const now = nowSeconds()
    const initialScore = computeHotScore({
      likeCount: 0,
      weightedImpressions: 0,
      approvedAt: now,
      now,
    })

    const approveRes = await env.DB.prepare(
      `UPDATE ambers
          SET status = 'approved', approved_at = ?1, updated_at = ?1, reviewed_by = ?2,
              public_gif_key = ?3, public_poster_key = ?4,
              staging_gif_key = NULL, staging_poster_key = NULL,
              hot_score = ?5
        WHERE id = ?6 AND status = 'pending'`
    )
      .bind(now, admin.id, pubGifKey, pubPosterKey, initialScore, amberId)
      .run()
    if ((approveRes.meta?.changes ?? 0) !== 1) {
      await Promise.all([
        env.PUBLIC_BUCKET.delete(pubGifKey).catch(() => {}),
        env.PUBLIC_BUCKET.delete(pubPosterKey).catch(() => {}),
      ])
      throw new HttpError(409, '该投稿已被其他管理员处理。', 'ALREADY_REVIEWED')
    }
    await Promise.all([
      env.STAGING_BUCKET.delete(row.staging_gif_key).catch(() => {}),
      env.STAGING_BUCKET.delete(row.staging_poster_key).catch(() => {}),
      bumpSystemGen(env, 'feed_gen'),
      bumpSystemGen(env, 'zones_gen'),
    ])
    await recordAudit(env, admin.id, 'amber.approve', 'amber', amberId, {})
    await pushNotification(env, {
      userId: row.author_id,
      actorId: admin.id,
      type: 'amber_approved',
      amberId,
      preview: row.title,
    })
    const siteOrigin = env.SITE_ORIGIN.replace(/\/+$/, '')
    await pingIndexNow(env, [`${siteOrigin}/g/${encodeURIComponent(amberId)}`])
    return json({ ok: true, id: amberId, approvedAt: now })
  }

  // 5. Reject pending amber (physically deletes staging R2 objects)
  const rejectMatch = /^\/api\/ambers\/([a-zA-Z0-9_-]{8,32})\/reject$/.exec(subPath)
  if (rejectMatch && request.method === 'POST') {
    const amberId = rejectMatch[1]
    const body = await readJson(request)
    const reason = String(body.reason || '不符合社区内容规范').trim().slice(0, 200)
    const row = await env.DB.prepare(
      'SELECT author_id, title, staging_gif_key, staging_poster_key, status FROM ambers WHERE id = ?1'
    )
      .bind(amberId)
      .first<{
        author_id: string
        title: string
        staging_gif_key: string | null
        staging_poster_key: string | null
        status: string
      }>()
    if (!row || row.status !== 'pending') {
      throw new HttpError(404, '待审作品不存在。', 'NOT_FOUND')
    }
    const rejectRes = await env.DB.prepare(
      `UPDATE ambers
          SET status = 'rejected', reject_reason = ?1, reviewed_by = ?2,
              staging_gif_key = NULL, staging_poster_key = NULL, updated_at = ?3
        WHERE id = ?4 AND status = 'pending'`
    )
      .bind(reason, admin.id, nowSeconds(), amberId)
      .run()
    if ((rejectRes.meta?.changes ?? 0) !== 1) {
      throw new HttpError(409, '该投稿已被其他管理员处理。', 'ALREADY_REVIEWED')
    }
    if (row.staging_gif_key) await env.STAGING_BUCKET.delete(row.staging_gif_key).catch(() => {})
    if (row.staging_poster_key) await env.STAGING_BUCKET.delete(row.staging_poster_key).catch(() => {})
    await recordAudit(env, admin.id, 'amber.reject', 'amber', amberId, { reason })
    await pushNotification(env, {
      userId: row.author_id,
      actorId: admin.id,
      type: 'amber_rejected',
      amberId,
      preview: `${row.title}: ${reason}`,
    })
    return json({ ok: true, id: amberId })
  }

  // 6. List live/hidden/removed ambers (paginated)
  if (subPath === '/api/ambers' && request.method === 'GET') {
    const url = new URL(request.url)
    const page = Math.max(1, Math.min(500, Math.floor(Number(url.searchParams.get('page')) || 1)))
    const limit = Math.max(1, Math.min(100, Math.floor(Number(url.searchParams.get('limit')) || 50)))
    const offset = (page - 1) * limit
    const [cntRow, rows] = await Promise.all([
      env.DB.prepare("SELECT count(*) AS n FROM ambers WHERE status != 'pending'").first<{ n: number }>(),
      env.DB.prepare(
        `SELECT a.id, a.title, a.category, a.caption, a.tags_json, a.bvid, a.status, a.like_count, a.raw_impressions, a.hot_score,
                a.boost_factor, a.approved_at, a.public_poster_key, a.public_gif_key, a.deleted_at,
                u.display_name AS author_name, u.public_uid AS author_uid
           FROM ambers a JOIN users u ON u.id = a.author_id
          WHERE a.status != 'pending'
          ORDER BY a.updated_at DESC LIMIT ?1 OFFSET ?2`
      )
        .bind(limit, offset)
        .all<{ id: string } & Record<string, unknown>>(),
    ])
    const total = cntRow?.n ?? 0
    const zMap = await resolveAmberZoneMemberships(
      env,
      rows.results.map((r) => r.id)
    )
    const items = rows.results.map((r) => ({ ...r, zoneSlugs: zMap.get(r.id) || [] }))
    return json({
      items,
      mediaBase: env.MEDIA_PUBLIC_BASE,
      page,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    })
  }

  // 7. Takedown approved amber -> 30-day soft-delete trash (immediately unpublishes & purges CDN; 30d recoverable)
  const takedownMatch = /^\/api\/ambers\/([a-zA-Z0-9_-]{8,32})\/takedown$/.exec(subPath)
  if (takedownMatch && request.method === 'POST') {
    try {
      await checkDestructiveCircuitBreaker(env, admin.id, 'takedown', 20)
    } catch (err) {
      const alert = sendSecurityAlert(
        env,
        env.ADMIN_EMAIL,
        'AliceByte 安全熔断告警：批量下架操作超限',
        `账号 ${admin.email} 在 1 小时内触发超过 20 次作品下架，系统已自动熔断保护，请核查是否账号异常。`
      )
      if (ctx?.waitUntil) ctx.waitUntil(alert)
      throw err
    }
    const amberId = takedownMatch[1]
    const body = await readJson(request)
    const reason = String(body.reason || '版权或合规下架').trim().slice(0, 200)
    const row = await env.DB.prepare(
      'SELECT status, storage_rev, public_gif_key, public_poster_key FROM ambers WHERE id = ?1'
    )
      .bind(amberId)
      .first<{
        status: string
        storage_rev: number
        public_gif_key: string | null
        public_poster_key: string | null
      }>()
    if (!row) throw new HttpError(404, '作品不存在。', 'NOT_FOUND')
    if (row.status === 'removed') {
      throw new HttpError(409, '该作品已处于下架回收站中。', 'ALREADY_REMOVED')
    }

    const now = nowSeconds()
    let trashGifKey: string | null = null
    let trashPosterKey: string | null = null

    if (row.public_gif_key) {
      const obj = await env.PUBLIC_BUCKET.get(row.public_gif_key).catch(() => null)
      if (obj) {
        trashGifKey = `trash/amber/${amberId}-${row.storage_rev}-${now}.gif`
        await env.STAGING_BUCKET.put(trashGifKey, await obj.arrayBuffer(), {
          httpMetadata: { contentType: 'image/gif' },
        })
      }
      await env.PUBLIC_BUCKET.delete(row.public_gif_key).catch(() => {})
    }
    if (row.public_poster_key) {
      const obj = await env.PUBLIC_BUCKET.get(row.public_poster_key).catch(() => null)
      if (obj) {
        const posterExtMatch = /\.(webp|png|jpg)$/.exec(row.public_poster_key)
        const posterExt = (posterExtMatch?.[1] || 'webp') as 'webp' | 'png' | 'jpg'
        const posterContentType =
          obj.httpMetadata?.contentType ||
          (posterExt === 'png' ? 'image/png' : posterExt === 'jpg' ? 'image/jpeg' : 'image/webp')
        trashPosterKey = `trash/amber/${amberId}-${row.storage_rev}-${now}.${posterExt}`
        await env.STAGING_BUCKET.put(trashPosterKey, await obj.arrayBuffer(), {
          httpMetadata: { contentType: posterContentType },
        })
      }
      await env.PUBLIC_BUCKET.delete(row.public_poster_key).catch(() => {})
    }
    await purgeCdnUrls(env, [row.public_gif_key, row.public_poster_key])

    await env.DB.batch([
      env.DB.prepare(
        `UPDATE ambers
            SET status = 'removed', reject_reason = ?1, reviewed_by = ?2,
                public_gif_key = NULL, public_poster_key = NULL,
                trash_gif_key = ?3, trash_poster_key = ?4, deleted_at = ?5,
                hot_score = 0, updated_at = ?5
          WHERE id = ?6`
      ).bind(reason, admin.id, trashGifKey, trashPosterKey, now, amberId),
      env.DB.prepare(
        `UPDATE amber_reports SET status = 'resolved', handled_by = ?1, resolved_at = ?2
          WHERE amber_id = ?3 AND status = 'open'`
      ).bind(admin.id, now, amberId),
    ])
    await Promise.all([
      bumpSystemGen(env, 'feed_gen'),
      bumpSystemGen(env, 'zones_gen'),
      recordAudit(env, admin.id, 'amber.takedown', 'amber', amberId, {
        reason,
        recoverableInTrash: Boolean(trashGifKey),
      }),
    ])
    return json({ ok: true, id: amberId, recoverable: Boolean(trashGifKey) })
  }

  // 8. Adjust boost factor or hide/unhide
  const boostMatch = /^\/api\/ambers\/([a-zA-Z0-9_-]{8,32})\/boost$/.exec(subPath)
  if (boostMatch && request.method === 'PATCH') {
    const amberId = boostMatch[1]
    const body = await readJson(request)
    const boost = Math.max(0.1, Math.min(3.0, Number(body.boostFactor) || 1.0))
    const status = body.hidden === true ? 'hidden' : body.hidden === false ? 'approved' : null
    if (status) {
      const res = await env.DB.prepare(
        "UPDATE ambers SET boost_factor = ?1, status = ?2, updated_at = ?3 WHERE id = ?4 AND status IN ('approved', 'hidden')"
      )
        .bind(boost, status, nowSeconds(), amberId)
        .run()
      if ((res.meta?.changes ?? 0) !== 1) {
        throw new HttpError(409, '仅已过审或已隐藏的作品可切换可见状态。', 'INVALID_STATE_TRANSITION')
      }
    } else {
      await env.DB.prepare('UPDATE ambers SET boost_factor = ?1, updated_at = ?2 WHERE id = ?3')
        .bind(boost, nowSeconds(), amberId)
        .run()
    }
    await recomputeRollingScores(env)
    await Promise.all([bumpSystemGen(env, 'feed_gen'), bumpSystemGen(env, 'zones_gen')])
    await recordAudit(env, admin.id, 'amber.boost', 'amber', amberId, { boost, status })
    return json({ ok: true, id: amberId, boostFactor: boost })
  }

  // 9. Reports inbox
  if (subPath === '/api/reports' && request.method === 'GET') {
    const rows = await env.DB.prepare(
      `SELECT r.id, r.amber_id, r.reason, r.detail, r.contact, r.status, r.created_at,
              a.title AS amber_title, a.bvid
         FROM amber_reports r JOIN ambers a ON a.id = r.amber_id
        ORDER BY CASE WHEN r.status = 'open' THEN 0 ELSE 1 END, r.created_at DESC LIMIT 60`
    ).all()
    return json({ items: rows.results })
  }

  const resolveRep = /^\/api\/reports\/([a-zA-Z0-9-]+)\/resolve$/.exec(subPath)
  if (resolveRep && request.method === 'POST') {
    const reportId = resolveRep[1]
    const body = await readJson(request)
    const nextStatus = body.dismiss ? 'dismissed' : 'resolved'
    await env.DB.prepare(
      'UPDATE amber_reports SET status = ?1, handled_by = ?2, resolved_at = ?3 WHERE id = ?4'
    )
      .bind(nextStatus, admin.id, nowSeconds(), reportId)
      .run()
    await recordAudit(env, admin.id, 'report.' + nextStatus, 'report', reportId)
    return json({ ok: true })
  }

  // 9b. Bug & product feedback inbox
  if (subPath === '/api/feedback' && request.method === 'GET') {
    const rows = await env.DB.prepare(
      `SELECT b.id, b.category, b.detail, b.contact, b.page_path, b.diagnostics_json,
              b.status, b.created_at, b.resolved_at,
              u.display_name AS reporter_name, u.public_uid AS reporter_uid
         FROM bug_reports b
         LEFT JOIN users u ON u.id = b.reporter_user_id
        ORDER BY CASE WHEN b.status = 'open' THEN 0 ELSE 1 END, b.created_at DESC
        LIMIT 80`
    ).all()
    return json({ items: rows.results })
  }

  const resolveBug = /^\/api\/feedback\/([a-zA-Z0-9-]+)\/resolve$/.exec(subPath)
  if (resolveBug && request.method === 'POST') {
    const bugId = resolveBug[1]
    const body = await readJson(request)
    const nextStatus = body.dismiss ? 'dismissed' : 'resolved'
    await env.DB.prepare(
      'UPDATE bug_reports SET status = ?1, handled_by = ?2, resolved_at = ?3 WHERE id = ?4'
    )
      .bind(nextStatus, admin.id, nowSeconds(), bugId)
      .run()
    await recordAudit(env, admin.id, 'feedback.' + nextStatus, 'bug_report', bugId)
    return json({ ok: true })
  }

  // 9c. Recent visible comments moderation
  if (subPath === '/api/comments' && request.method === 'GET') {
    const rows = await env.DB.prepare(
      `SELECT c.id, c.amber_id, c.body, c.created_at,
              a.title AS amber_title,
              u.display_name AS author_name, u.public_uid AS author_uid
         FROM amber_comments c
         JOIN ambers a ON a.id = c.amber_id
         JOIN users u ON u.id = c.author_id
        WHERE c.status = 'visible'
        ORDER BY c.created_at DESC
        LIMIT 80`
    ).all()
    return json({ items: rows.results })
  }

  // 10. User management (paginated; superadmin sees full email & appoints admins via step-up sudo)
  if (subPath === '/api/users' && request.method === 'GET') {
    const url = new URL(request.url)
    const page = Math.max(1, Math.min(500, Math.floor(Number(url.searchParams.get('page')) || 1)))
    const limit = Math.max(1, Math.min(100, Math.floor(Number(url.searchParams.get('limit')) || 50)))
    const offset = (page - 1) * limit
    const dayStart = shanghaiDayStartSeconds()
    const [cntRow, rows] = await Promise.all([
      env.DB.prepare('SELECT count(*) AS n FROM users').first<{ n: number }>(),
      env.DB.prepare(
        `SELECT u.id, u.public_uid, u.email, u.display_name, u.role, u.status,
                u.daily_upload_limit, u.created_at, u.last_login_at,
                (SELECT count(*) FROM ambers a WHERE a.author_id = u.id AND a.created_at >= ?3) AS today_upload_count
           FROM users u ORDER BY u.created_at DESC LIMIT ?1 OFFSET ?2`
      )
        .bind(limit, offset, dayStart)
        .all<{
          id: string
          public_uid: number
          email: string
          display_name: string
          role: string
          status: string
          daily_upload_limit: number
          today_upload_count: number
          created_at: number
          last_login_at: number | null
        }>(),
    ])
    const total = cntRow?.n ?? 0
    const items = rows.results.map((u) => ({
      ...u,
      email: actorIsSuper ? u.email : maskEmail(u.email),
    }))
    return json({ items, page, total, totalPages: Math.max(1, Math.ceil(total / limit)) })
  }

  const userPatch = /^\/api\/users\/([a-zA-Z0-9-]+)$/.exec(subPath)
  if (userPatch && request.method === 'PATCH') {
    const userId = userPatch[1]
    const body = await readJson(request)
    const target = await env.DB.prepare(
      'SELECT id, email, role, status, daily_upload_limit FROM users WHERE id = ?1'
    )
      .bind(userId)
      .first<{
        id: string
        email: string
        role: string
        status: string
        daily_upload_limit: number
      }>()
    if (!target) throw new HttpError(404, '用户不存在。', 'NOT_FOUND')
    if (target.status === 'deleted') {
      throw new HttpError(409, '已注销的匿名账号不可重新启用或修改。', 'ACCOUNT_DELETED')
    }
    if (
      target.role === 'superadmin' ||
      target.email.toLowerCase() === env.ADMIN_EMAIL.toLowerCase()
    ) {
      throw new HttpError(403, '不可修改超级管理员状态。', 'ADMIN_PROTECTED')
    }
    if (target.role === 'admin' && !actorIsSuper) {
      throw new HttpError(403, '仅超级管理员可调整管理员权限。', 'SUPERADMIN_REQUIRED')
    }
    if (body.role === 'admin' && !actorIsSuper) {
      throw new HttpError(403, '仅超级管理员可任命管理员。', 'SUPERADMIN_REQUIRED')
    }
    if ((body.role === 'admin' || target.role === 'admin') && actorIsSuper && body.role !== undefined) {
      await requireSuperSudo()
    }
    const allowedRoles = actorIsSuper ? ['user', 'admin'] : ['user']
    const role =
      typeof body.role === 'string' && allowedRoles.includes(body.role) ? body.role : target.role
    const status =
      body.status === 'suspended' || body.status === 'active' ? body.status : target.status
    let dailyUploadLimit = Number(target.daily_upload_limit ?? 10)
    if (body.dailyUploadLimit !== undefined) {
      const rawLimit = body.dailyUploadLimit
      if (
        rawLimit === null ||
        rawLimit === '' ||
        (typeof rawLimit !== 'number' && typeof rawLimit !== 'string') ||
        (typeof rawLimit === 'string' && !/^\d+$/.test(rawLimit.trim()))
      ) {
        throw new HttpError(400, '每日投稿额度需为 0–500 之间的整数。', 'QUOTA_INVALID')
      }
      const parsed = Math.floor(Number(rawLimit))
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 500) {
        throw new HttpError(400, '每日投稿额度需为 0–500 之间的整数。', 'QUOTA_INVALID')
      }
      if (!actorIsSuper && parsed > 50) {
        throw new HttpError(
          403,
          '管理员仅可将普通用户每日投稿额度调整至 0–50，更高额度需由超级管理员授权。',
          'SUPERADMIN_REQUIRED'
        )
      }
      dailyUploadLimit = parsed
    }

    const accessChanged = role !== target.role || status !== target.status
    const now = nowSeconds()
    if (accessChanged) {
      await env.DB.batch([
        env.DB.prepare(
          `UPDATE users
              SET role = ?1, status = ?2, daily_upload_limit = ?3,
                  credential_version = credential_version + 1, updated_at = ?4
            WHERE id = ?5`
        ).bind(role, status, dailyUploadLimit, now, userId),
        env.DB.prepare('DELETE FROM sessions WHERE user_id = ?1').bind(userId),
      ])
    } else {
      await env.DB.prepare(
        `UPDATE users SET daily_upload_limit = ?1, updated_at = ?2 WHERE id = ?3`
      )
        .bind(dailyUploadLimit, now, userId)
        .run()
    }
    await recordAudit(
      env,
      admin.id,
      accessChanged ? 'user.update_access' : 'user.update_quota',
      'user',
      userId,
      { role, status, dailyUploadLimit }
    )
    return json({ ok: true, id: userId, role, status, dailyUploadLimit })
  }

  // 10b. Push all approved /g/<id> and active /z/<slug> URLs to IndexNow (superadmin only)
  if (subPath === '/api/indexnow-sync' && request.method === 'POST') {
    if (!actorIsSuper) {
      throw new HttpError(403, '仅超级管理员可触发全量 IndexNow 推送。', 'SUPERADMIN_REQUIRED')
    }
    const siteOrigin = env.SITE_ORIGIN.replace(/\/+$/, '')
    const [amberRows, zoneRows] = await Promise.all([
      env.DB.prepare(
        `SELECT id FROM ambers WHERE status = 'approved' ORDER BY approved_at DESC LIMIT 80`
      ).all<{ id: string }>(),
      env.DB.prepare(
        `SELECT slug FROM zones WHERE status = 'active' ORDER BY sort_order ASC LIMIT 20`
      ).all<{ slug: string }>(),
    ])
    const urls = [
      `${siteOrigin}/products/cyber-amber`,
      `${siteOrigin}/products/cyber-amber/gallery`,
      `${siteOrigin}/products/cyber-amber/zones`,
      `${siteOrigin}/products/cyber-amber/guides/bilibili-to-gif`,
      `${siteOrigin}/products/cyber-amber/guides/wechat-gif-1mb`,
      `${siteOrigin}/products/cyber-amber/guides/bilibili-mp4-clip`,
      `${siteOrigin}/en/products/cyber-amber`,
      `${siteOrigin}/en/products/cyber-amber/guides/bilibili-to-gif`,
      `${siteOrigin}/en/products/cyber-amber/guides/wechat-gif-1mb`,
      `${siteOrigin}/en/products/cyber-amber/guides/bilibili-mp4-clip`,
      `${siteOrigin}/ja/products/cyber-amber`,
      `${siteOrigin}/ja/products/cyber-amber/guides/bilibili-to-gif`,
      `${siteOrigin}/ja/products/cyber-amber/guides/wechat-gif-1mb`,
      `${siteOrigin}/ja/products/cyber-amber/guides/bilibili-mp4-clip`,
      ...zoneRows.results.map((z) => `${siteOrigin}/z/${encodeURIComponent(z.slug)}`),
      ...amberRows.results.map((r) => `${siteOrigin}/g/${encodeURIComponent(r.id)}`),
    ]
    let submitted = true
    for (let i = 0; i < urls.length; i += 100) {
      const ok = await pingIndexNow(env, urls.slice(i, i + 100))
      if (!ok) submitted = false
    }
    await recordAudit(env, admin.id, 'seo.indexnow_sync', 'system', null, {
      count: urls.length,
      submitted,
    })
    return json({ ok: true, count: urls.length, submitted })
  }

  // 10c. Superadmin persistent system & client error logs (paginated)
  if (subPath === '/api/logs' && request.method === 'GET') {
    if (!actorIsSuper) {
      throw new HttpError(403, '仅超级管理员可查看系统异常日志。', 'SUPERADMIN_REQUIRED')
    }
    const url = new URL(request.url)
    const sourceParam = url.searchParams.get('source') || ''
    const validSources = new Set(['api', 'client', 'slice', 'encode'])
    const source = validSources.has(sourceParam) ? sourceParam : ''
    const page = Math.max(1, Math.min(500, Math.floor(Number(url.searchParams.get('page')) || 1)))
    const limit = Math.max(1, Math.min(100, Math.floor(Number(url.searchParams.get('limit')) || 50)))
    const offset = (page - 1) * limit
    const [cntRow, rows] = source
      ? await Promise.all([
          env.DB.prepare('SELECT count(*) AS n FROM error_logs WHERE source = ?1')
            .bind(source)
            .first<{ n: number }>(),
          env.DB.prepare(
            `SELECT l.id, l.source, l.level, l.code, l.route, l.method, l.status_code,
                    l.message, l.stack, l.context_json, l.created_at,
                    u.display_name AS user_name, u.public_uid AS user_uid
               FROM error_logs l
               LEFT JOIN users u ON u.id = l.user_id
              WHERE l.source = ?1
              ORDER BY l.created_at DESC
              LIMIT ?2 OFFSET ?3`
          )
            .bind(source, limit, offset)
            .all(),
        ])
      : await Promise.all([
          env.DB.prepare('SELECT count(*) AS n FROM error_logs').first<{ n: number }>(),
          env.DB.prepare(
            `SELECT l.id, l.source, l.level, l.code, l.route, l.method, l.status_code,
                    l.message, l.stack, l.context_json, l.created_at,
                    u.display_name AS user_name, u.public_uid AS user_uid
               FROM error_logs l
               LEFT JOIN users u ON u.id = l.user_id
              ORDER BY l.created_at DESC
              LIMIT ?1 OFFSET ?2`
          )
            .bind(limit, offset)
            .all(),
        ])
    const total = cntRow?.n ?? 0
    return json({ items: rows.results, page, total, totalPages: Math.max(1, Math.ceil(total / limit)) })
  }

  if (subPath === '/api/logs' && request.method === 'DELETE') {
    await requireSuperSudo()
    const url = new URL(request.url)
    const clearAll = url.searchParams.get('all') === '1'
    if (clearAll) {
      await env.DB.prepare('DELETE FROM error_logs').run()
    } else {
      await env.DB.prepare('DELETE FROM error_logs WHERE created_at <= ?1')
        .bind(nowSeconds() - 30 * 86400)
        .run()
    }
    await recordAudit(env, admin.id, 'logs.prune', 'system', null, { clearAll })
    return json({ ok: true })
  }

  // 10d. Admin / Superadmin direct user messages (lands in target user's notification bell)
  if (subPath === '/api/messages' && request.method === 'GET') {
    const url = new URL(request.url)
    const limit = Math.max(1, Math.min(50, Math.floor(Number(url.searchParams.get('limit')) || 30)))
    const rows = await env.DB.prepare(
      `SELECT n.id, n.title, n.preview, n.link_url, n.is_read, n.created_at,
              tu.display_name AS target_name, tu.public_uid AS target_uid,
              au.display_name AS sender_name, au.public_uid AS sender_uid, au.role AS sender_role
         FROM notifications n
         JOIN users tu ON tu.id = n.user_id
         LEFT JOIN users au ON au.id = n.actor_id
        WHERE n.type = 'admin_message'
        ORDER BY n.created_at DESC
        LIMIT ?1`
    )
      .bind(limit)
      .all()
    return json({ items: rows.results })
  }

  if (subPath === '/api/messages' && request.method === 'POST') {
    const body = await readJson(request, 12 * 1024)
    const rawUserId = typeof body.userId === 'string' ? body.userId.trim() : ''
    const rawUid = Number(body.publicUid)
    const title = String(body.title || '')
      .trim()
      .replace(/[\u0000-\u001f\u007f]/g, '')
      .slice(0, 80)
    const messageBody = String(body.body || '')
      .trim()
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    const linkUrl = sanitizeAnnouncementLink(body.linkUrl)

    if (!title || [...title].length > 60) {
      throw new HttpError(400, '消息标题需为 1–60 个字符。', 'TITLE_INVALID')
    }
    if (!messageBody || [...messageBody].length > 500) {
      throw new HttpError(400, '消息正文需为 1–500 个字符。', 'BODY_INVALID')
    }

    const target = rawUserId
      ? await env.DB.prepare('SELECT id, public_uid, display_name FROM users WHERE id = ?1')
          .bind(rawUserId)
          .first<{ id: string; public_uid: number; display_name: string }>()
      : Number.isInteger(rawUid) && rawUid > 0
        ? await env.DB.prepare('SELECT id, public_uid, display_name FROM users WHERE public_uid = ?1')
            .bind(rawUid)
            .first<{ id: string; public_uid: number; display_name: string }>()
        : null
    if (!target) {
      throw new HttpError(404, '目标用户不存在，请核对 UID。', 'USER_NOT_FOUND')
    }

    await pushNotification(env, {
      userId: target.id,
      actorId: admin.id,
      type: 'admin_message',
      title,
      preview: messageBody,
      linkUrl,
      throwOnError: true,
    })
    await recordAudit(env, admin.id, 'message.send', 'user', target.id, {
      targetUid: target.public_uid,
      title,
      hasLink: Boolean(linkUrl),
    })
    return json(
      {
        ok: true,
        target: { id: target.id, publicUid: target.public_uid, displayName: target.display_name },
      },
      201
    )
  }

  // 10e. Sitewide announcements management (SUPERADMIN ONLY)
  if (subPath === '/api/announcements' && request.method === 'GET') {
    if (!actorIsSuper) {
      throw new HttpError(403, '仅超级管理员可管理全站公告。', 'SUPERADMIN_REQUIRED')
    }
    const rows = await env.DB.prepare(
      `SELECT an.id, an.title, an.body, an.level, an.link_url, an.status,
              an.starts_at, an.expires_at, an.created_at, an.updated_at,
              u.display_name AS author_name, u.public_uid AS author_uid
         FROM announcements an
         LEFT JOIN users u ON u.id = an.created_by
        ORDER BY CASE WHEN an.status = 'active' THEN 0 ELSE 1 END, an.created_at DESC
        LIMIT 50`
    ).all()
    return json({ items: rows.results })
  }

  if (subPath === '/api/announcements' && request.method === 'POST') {
    if (!actorIsSuper) {
      throw new HttpError(403, '仅超级管理员可发布全站公告。', 'SUPERADMIN_REQUIRED')
    }
    const body = await readJson(request, 12 * 1024)
    const title = String(body.title || '')
      .trim()
      .replace(/[\u0000-\u001f\u007f]/g, '')
    const text = String(body.body || '')
      .trim()
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    const level =
      body.level === 'warning' || body.level === 'notice' ? body.level : 'info'
    const linkUrl = sanitizeAnnouncementLink(body.linkUrl)

    if ([...title].length < 1 || [...title].length > 60) {
      throw new HttpError(400, '公告标题需为 1–60 个字符。', 'TITLE_INVALID')
    }
    if ([...text].length < 1 || [...text].length > 500) {
      throw new HttpError(400, '公告内容需为 1–500 个字符。', 'BODY_INVALID')
    }

    const now = nowSeconds()
    let expiresAt: number | null = null
    if (body.expiresInHours !== undefined && body.expiresInHours !== null && body.expiresInHours !== '') {
      const hrs = Number(body.expiresInHours)
      if (!Number.isFinite(hrs) || hrs <= 0 || hrs > 24 * 365) {
        throw new HttpError(400, '有效时长需为 1–8760 小时。', 'EXPIRES_INVALID')
      }
      expiresAt = now + Math.round(hrs * 3600)
    } else if (body.expiresAt !== undefined && body.expiresAt !== null) {
      const ts = Math.floor(Number(body.expiresAt))
      if (!Number.isFinite(ts) || ts <= now) {
        throw new HttpError(400, '过期时间必须晚于当前时间。', 'EXPIRES_INVALID')
      }
      expiresAt = ts
    }

    const id = crypto.randomUUID()
    await env.DB.prepare(
      `INSERT INTO announcements(id, title, body, level, link_url, status, starts_at, expires_at, created_by, created_at, updated_at)
       VALUES(?1, ?2, ?3, ?4, ?5, 'active', ?6, ?7, ?8, ?6, ?6)`
    )
      .bind(id, title, text, level, linkUrl, now, expiresAt, admin.id)
      .run()
    await Promise.all([
      bumpSystemGen(env, 'announcements_gen'),
      recordAudit(env, admin.id, 'announcement.create', 'announcement', id, {
        title,
        level,
        expiresAt,
      }),
    ])
    return json({ ok: true, id, title, level, expiresAt }, 201)
  }

  const annPatchMatch = /^\/api\/announcements\/([a-zA-Z0-9-]+)$/.exec(subPath)
  if (annPatchMatch && request.method === 'PATCH') {
    if (!actorIsSuper) {
      throw new HttpError(403, '仅超级管理员可管理全站公告。', 'SUPERADMIN_REQUIRED')
    }
    const annId = annPatchMatch[1]
    const existing = await env.DB.prepare(
      'SELECT id, title, body, level, link_url, status, expires_at FROM announcements WHERE id = ?1'
    )
      .bind(annId)
      .first<{
        id: string
        title: string
        body: string
        level: string
        link_url: string
        status: string
        expires_at: number | null
      }>()
    if (!existing) throw new HttpError(404, '公告不存在。', 'NOT_FOUND')

    const body = await readJson(request, 12 * 1024)
    const nextStatus =
      body.status === 'active' || body.status === 'archived' ? body.status : existing.status
    const nextTitle =
      typeof body.title === 'string' && body.title.trim()
        ? body.title.trim().replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 60)
        : existing.title
    const nextBody =
      typeof body.body === 'string' && body.body.trim()
        ? body.body
            .trim()
            .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
            .slice(0, 500)
        : existing.body
    const nextLevel =
      body.level === 'info' || body.level === 'notice' || body.level === 'warning'
        ? body.level
        : existing.level
    const nextLink =
      body.linkUrl !== undefined ? sanitizeAnnouncementLink(body.linkUrl) : existing.link_url

    const now = nowSeconds()
    let nextExpiresAt = existing.expires_at
    if (body.expiresInHours !== undefined) {
      if (body.expiresInHours === null || body.expiresInHours === '') {
        nextExpiresAt = null
      } else {
        const hrs = Number(body.expiresInHours)
        if (!Number.isFinite(hrs) || hrs <= 0 || hrs > 24 * 365) {
          throw new HttpError(400, '有效时长需为 1–8760 小时。', 'EXPIRES_INVALID')
        }
        nextExpiresAt = now + Math.round(hrs * 3600)
      }
    } else if (nextStatus === 'active' && nextExpiresAt !== null && nextExpiresAt <= now) {
      // Re-activating an expired announcement clears stale expires_at so it becomes live immediately
      nextExpiresAt = null
    }

    await env.DB.prepare(
      `UPDATE announcements
          SET title = ?1, body = ?2, level = ?3, link_url = ?4, status = ?5, expires_at = ?6, updated_at = ?7
        WHERE id = ?8`
    )
      .bind(nextTitle, nextBody, nextLevel, nextLink, nextStatus, nextExpiresAt, now, annId)
      .run()
    await Promise.all([
      bumpSystemGen(env, 'announcements_gen'),
      recordAudit(env, admin.id, 'announcement.update', 'announcement', annId, {
        status: nextStatus,
        level: nextLevel,
        expiresAt: nextExpiresAt,
      }),
    ])
    return json({ ok: true, id: annId, status: nextStatus, expiresAt: nextExpiresAt })
  }

  // 10f. Recompute rolling 7d hot_score on demand (superadmin only)
  if (subPath === '/api/recompute-scores' && request.method === 'POST') {
    if (!actorIsSuper) {
      throw new HttpError(403, '仅超级管理员可触发全量热度重算。', 'SUPERADMIN_REQUIRED')
    }
    const updated = await recomputeRollingScores(env)
    await Promise.all([
      bumpSystemGen(env, 'feed_gen'),
      bumpSystemGen(env, 'zones_gen'),
      recordAudit(env, admin.id, 'ranking.recompute', 'system', null, { updated }),
    ])
    return json({ ok: true, updated })
  }

  // 11. Safe metadata backup export (superadmin + step-up sudo; bounded to avoid 128MiB Worker OOM)
  if (subPath === '/api/backup' && request.method === 'GET') {
    await requireSuperSudo()
    const [users, zones, amberZones, revisions, ambers, comments, reports, bugs, errorLogs, audit] =
      await Promise.all([
        env.DB.prepare(
          'SELECT id, public_uid, email, display_name, role, status, created_at, updated_at FROM users ORDER BY created_at ASC LIMIT 5000'
        ).all(),
        env.DB.prepare('SELECT * FROM zones ORDER BY sort_order ASC LIMIT 500').all(),
        env.DB.prepare('SELECT * FROM amber_zones ORDER BY created_at ASC LIMIT 10000').all(),
        env.DB.prepare('SELECT * FROM config_revisions ORDER BY created_at DESC LIMIT 1000').all(),
        env.DB.prepare('SELECT * FROM ambers ORDER BY created_at ASC LIMIT 5000').all(),
        env.DB.prepare('SELECT * FROM amber_comments ORDER BY created_at ASC LIMIT 5000').all(),
        env.DB.prepare('SELECT * FROM amber_reports ORDER BY created_at ASC LIMIT 2000').all(),
        env.DB.prepare('SELECT * FROM bug_reports ORDER BY created_at ASC LIMIT 2000').all(),
        env.DB.prepare('SELECT * FROM error_logs ORDER BY created_at DESC LIMIT 500').all(),
        env.DB.prepare('SELECT * FROM audit_events ORDER BY created_at DESC LIMIT 500').all(),
      ])
    await recordAudit(env, admin.id, 'backup.export', 'system', null)
    return json({
      exportedAt: nowSeconds(),
      binaryFilesIncluded: false,
      secretsAndCredentialsExcluded: true,
      completed: true,
      users: users.results,
      zones: zones.results,
      amberZones: amberZones.results,
      configRevisions: revisions.results,
      ambers: ambers.results,
      comments: comments.results,
      reports: reports.results,
      bugReports: bugs.results,
      errorLogs: errorLogs.results,
      audit: audit.results,
    })
  }

  throw new HttpError(404, '控制台接口不存在。', 'NOT_FOUND')
}
