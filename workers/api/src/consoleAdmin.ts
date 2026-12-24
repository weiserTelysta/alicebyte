import { pingIndexNow } from './amberPage'
import { getAuthenticatedSession, recordAudit } from './auth'
import { HttpError, json, nowSeconds, readJson } from './http'
import { pushNotification } from './notifications'
import { computeHotScore, recomputeRollingScores } from './ranking'
import type { ApiEnv, UserRecord } from './types'

function isSuperAdmin(user: UserRecord, env: ApiEnv): boolean {
  return (
    user.role === 'superadmin' && user.email.toLowerCase() === env.ADMIN_EMAIL.toLowerCase()
  )
}

async function requireStaff(request: Request, env: ApiEnv): Promise<UserRecord> {
  const session = await getAuthenticatedSession(request, env)
  if (!session) throw new HttpError(401, '请先使用管理员账号登录。', 'SESSION_REQUIRED')
  if (isSuperAdmin(session.user, env) || session.user.role === 'admin') {
    return session.user
  }
  throw new HttpError(403, '仅管理员或超级管理员可访问控制台。', 'ADMIN_REQUIRED')
}

async function purgeCdnUrls(env: ApiEnv, keys: Array<string | null>) {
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

export async function handleConsoleApi(
  request: Request,
  env: ApiEnv,
  subPath: string
): Promise<Response> {
  const admin = await requireStaff(request, env)
  const actorIsSuper = isSuperAdmin(admin, env)

  // 1. Overview stats & recent audit log
  if (subPath === '/api/overview' && request.method === 'GET') {
    const [pendingCnt, approvedCnt, openReportsCnt, openBugsCnt, userCnt, recentAudit] =
      await Promise.all([
        env.DB.prepare("SELECT count(*) AS n FROM ambers WHERE status = 'pending'").first<{ n: number }>(),
        env.DB.prepare("SELECT count(*) AS n FROM ambers WHERE status = 'approved'").first<{ n: number }>(),
        env.DB.prepare("SELECT count(*) AS n FROM amber_reports WHERE status = 'open'").first<{ n: number }>(),
        env.DB.prepare("SELECT count(*) AS n FROM bug_reports WHERE status = 'open'").first<{ n: number }>(),
        env.DB.prepare("SELECT count(*) AS n FROM users WHERE status = 'active'").first<{ n: number }>(),
        env.DB.prepare('SELECT id, actor_id, action, target_type, target_id, detail_json, created_at FROM audit_events ORDER BY created_at DESC LIMIT 30').all(),
      ])
    return json({
      counts: {
        pending: pendingCnt?.n ?? 0,
        approved: approvedCnt?.n ?? 0,
        openReports: openReportsCnt?.n ?? 0,
        openBugs: openBugsCnt?.n ?? 0,
        activeUsers: userCnt?.n ?? 0,
      },
      audit: recentAudit.results,
    })
  }

  // 2. Pending review queue
  if (subPath === '/api/pending' && request.method === 'GET') {
    const rows = await env.DB.prepare(
      `SELECT a.id, a.title, a.category, a.caption, a.tags_json, a.bvid, a.bili_page, a.start_sec, a.end_sec,
              a.gif_bytes, a.width, a.height, a.frame_count, a.duration_ms, a.preset, a.created_at,
              u.id AS author_id, u.display_name AS author_name, u.public_uid AS author_uid, u.role AS author_role
         FROM ambers a JOIN users u ON u.id = a.author_id
        WHERE a.status = 'pending'
        ORDER BY a.created_at ASC LIMIT 50`
    ).all()
    return json({ items: rows.results })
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
    const body = await readJson(request)
    const promoteTrusted = body.promoteTrusted === true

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

    const pubGifKey = `amber/${amberId}-${row.storage_rev}.gif`
    const pubPosterKey = `amber/${amberId}-${row.storage_rev}.webp`

    await Promise.all([
      env.PUBLIC_BUCKET.put(pubGifKey, await gifObj.arrayBuffer(), {
        httpMetadata: {
          contentType: 'image/gif',
          cacheControl: 'public, max-age=31536000, immutable',
        },
      }),
      env.PUBLIC_BUCKET.put(pubPosterKey, await posterObj.arrayBuffer(), {
        httpMetadata: {
          contentType: 'image/webp',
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

    const stmts: D1PreparedStatement[] = [
      env.DB.prepare(
        `UPDATE ambers
            SET status = 'approved', approved_at = ?1, updated_at = ?1, reviewed_by = ?2,
                public_gif_key = ?3, public_poster_key = ?4,
                staging_gif_key = NULL, staging_poster_key = NULL,
                hot_score = ?5
          WHERE id = ?6`
      ).bind(now, admin.id, pubGifKey, pubPosterKey, initialScore, amberId),
    ]
    if (promoteTrusted) {
      stmts.push(
        env.DB.prepare(
          `UPDATE users SET role = 'trusted', updated_at = ?1 WHERE id = ?2 AND role = 'user'`
        ).bind(now, row.author_id)
      )
    }
    await env.DB.batch(stmts)
    await Promise.all([
      env.STAGING_BUCKET.delete(row.staging_gif_key).catch(() => {}),
      env.STAGING_BUCKET.delete(row.staging_poster_key).catch(() => {}),
    ])
    await recordAudit(env, admin.id, 'amber.approve', 'amber', amberId, { promoteTrusted })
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
    if (row.staging_gif_key) await env.STAGING_BUCKET.delete(row.staging_gif_key).catch(() => {})
    if (row.staging_poster_key) await env.STAGING_BUCKET.delete(row.staging_poster_key).catch(() => {})
    await env.DB.prepare(
      `UPDATE ambers
          SET status = 'rejected', reject_reason = ?1, reviewed_by = ?2,
              staging_gif_key = NULL, staging_poster_key = NULL, updated_at = ?3
        WHERE id = ?4`
    )
      .bind(reason, admin.id, nowSeconds(), amberId)
      .run()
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

  // 6. List live/hidden/removed ambers
  if (subPath === '/api/ambers' && request.method === 'GET') {
    const rows = await env.DB.prepare(
      `SELECT a.id, a.title, a.category, a.caption, a.tags_json, a.bvid, a.status, a.like_count, a.raw_impressions, a.hot_score,
              a.boost_factor, a.approved_at, a.public_poster_key, a.public_gif_key,
              u.display_name AS author_name, u.public_uid AS author_uid
         FROM ambers a JOIN users u ON u.id = a.author_id
        WHERE a.status != 'pending'
        ORDER BY a.updated_at DESC LIMIT 80`
    ).all()
    return json({ items: rows.results, mediaBase: env.MEDIA_PUBLIC_BASE })
  }

  // 7. Takedown approved amber (physical R2 delete + CDN cache purge + resolve open reports)
  const takedownMatch = /^\/api\/ambers\/([a-zA-Z0-9_-]{8,32})\/takedown$/.exec(subPath)
  if (takedownMatch && request.method === 'POST') {
    const amberId = takedownMatch[1]
    const body = await readJson(request)
    const reason = String(body.reason || '版权或合规下架').trim().slice(0, 200)
    const row = await env.DB.prepare(
      'SELECT public_gif_key, public_poster_key FROM ambers WHERE id = ?1'
    )
      .bind(amberId)
      .first<{ public_gif_key: string | null; public_poster_key: string | null }>()
    if (!row) throw new HttpError(404, '作品不存在。', 'NOT_FOUND')

    if (row.public_gif_key) await env.PUBLIC_BUCKET.delete(row.public_gif_key).catch(() => {})
    if (row.public_poster_key) await env.PUBLIC_BUCKET.delete(row.public_poster_key).catch(() => {})
    await purgeCdnUrls(env, [row.public_gif_key, row.public_poster_key])

    const now = nowSeconds()
    await env.DB.batch([
      env.DB.prepare(
        `UPDATE ambers
            SET status = 'removed', reject_reason = ?1, reviewed_by = ?2,
                public_gif_key = NULL, public_poster_key = NULL, hot_score = 0, updated_at = ?3
          WHERE id = ?4`
      ).bind(reason, admin.id, now, amberId),
      env.DB.prepare(
        `UPDATE amber_reports SET status = 'resolved', handled_by = ?1, resolved_at = ?2
          WHERE amber_id = ?3 AND status = 'open'`
      ).bind(admin.id, now, amberId),
    ])
    await recordAudit(env, admin.id, 'amber.takedown', 'amber', amberId, { reason })
    return json({ ok: true, id: amberId })
  }

  // 8. Adjust boost factor or hide/unhide
  const boostMatch = /^\/api\/ambers\/([a-zA-Z0-9_-]{8,32})\/boost$/.exec(subPath)
  if (boostMatch && request.method === 'PATCH') {
    const amberId = boostMatch[1]
    const body = await readJson(request)
    const boost = Math.max(0.1, Math.min(3.0, Number(body.boostFactor) || 1.0))
    const status = body.hidden === true ? 'hidden' : body.hidden === false ? 'approved' : null
    if (status) {
      await env.DB.prepare('UPDATE ambers SET boost_factor = ?1, status = ?2, updated_at = ?3 WHERE id = ?4')
        .bind(boost, status, nowSeconds(), amberId)
        .run()
    } else {
      await env.DB.prepare('UPDATE ambers SET boost_factor = ?1, updated_at = ?2 WHERE id = ?3')
        .bind(boost, nowSeconds(), amberId)
        .run()
    }
    await recomputeRollingScores(env)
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

  // 10. User management (promote/demote admin or suspend/restore + revoke sessions)
  if (subPath === '/api/users' && request.method === 'GET') {
    const rows = await env.DB.prepare(
      `SELECT id, public_uid, email, display_name, role, status, created_at, last_login_at
         FROM users ORDER BY created_at DESC LIMIT 100`
    ).all()
    return json({ items: rows.results })
  }

  const userPatch = /^\/api\/users\/([a-zA-Z0-9-]+)$/.exec(subPath)
  if (userPatch && request.method === 'PATCH') {
    const userId = userPatch[1]
    const body = await readJson(request)
    const target = await env.DB.prepare('SELECT id, email, role, status FROM users WHERE id = ?1')
      .bind(userId)
      .first<{ id: string; email: string; role: string; status: string }>()
    if (!target) throw new HttpError(404, '用户不存在。', 'NOT_FOUND')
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
    const allowedRoles = actorIsSuper ? ['user', 'admin'] : ['user']
    const role =
      typeof body.role === 'string' && allowedRoles.includes(body.role) ? body.role : target.role
    const status =
      body.status === 'suspended' || body.status === 'active' ? body.status : target.status
    const now = nowSeconds()
    await env.DB.batch([
      env.DB.prepare(
        `UPDATE users SET role = ?1, status = ?2, credential_version = credential_version + 1, updated_at = ?3 WHERE id = ?4`
      ).bind(role, status, now, userId),
      env.DB.prepare('DELETE FROM sessions WHERE user_id = ?1').bind(userId),
    ])
    await recordAudit(env, admin.id, 'user.update_access', 'user', userId, { role, status })
    return json({ ok: true, id: userId, role, status })
  }

  // 10b. Push all approved /g/<id> URLs to IndexNow (superadmin/admin)
  if (subPath === '/api/indexnow-sync' && request.method === 'POST') {
    const siteOrigin = env.SITE_ORIGIN.replace(/\/+$/, '')
    const rows = await env.DB.prepare(
      `SELECT id FROM ambers WHERE status = 'approved' ORDER BY approved_at DESC LIMIT 100`
    ).all<{ id: string }>()
    const urls = [
      `${siteOrigin}/products/cyber-amber`,
      ...rows.results.map((r) => `${siteOrigin}/g/${encodeURIComponent(r.id)}`),
    ]
    const submitted = await pingIndexNow(env, urls)
    await recordAudit(env, admin.id, 'seo.indexnow_sync', 'system', null, {
      count: urls.length,
      submitted,
    })
    return json({ ok: true, count: urls.length, submitted })
  }

  // 11. Safe metadata backup export (superadmin only; strictly excludes password_hash, sessions, email_codes, secrets)
  if (subPath === '/api/backup' && request.method === 'GET') {
    if (!actorIsSuper) {
      throw new HttpError(403, '仅超级管理员可导出数据库备份。', 'SUPERADMIN_REQUIRED')
    }
    const [users, ambers, comments, reports, bugs, audit] = await Promise.all([
      env.DB.prepare(
        'SELECT id, public_uid, email, display_name, role, status, created_at, updated_at FROM users ORDER BY created_at ASC'
      ).all(),
      env.DB.prepare('SELECT * FROM ambers ORDER BY created_at ASC').all(),
      env.DB.prepare('SELECT * FROM amber_comments ORDER BY created_at ASC').all(),
      env.DB.prepare('SELECT * FROM amber_reports ORDER BY created_at ASC').all(),
      env.DB.prepare('SELECT * FROM bug_reports ORDER BY created_at ASC').all(),
      env.DB.prepare('SELECT * FROM audit_events ORDER BY created_at DESC LIMIT 500').all(),
    ])
    await recordAudit(env, admin.id, 'backup.export', 'system', null)
    return json({
      exportedAt: nowSeconds(),
      binaryFilesIncluded: false,
      secretsAndCredentialsExcluded: true,
      completed: true,
      users: users.results,
      ambers: ambers.results,
      comments: comments.results,
      reports: reports.results,
      bugReports: bugs.results,
      audit: audit.results,
    })
  }

  throw new HttpError(404, '控制台接口不存在。', 'NOT_FOUND')
}
