import { getAuthenticatedSession } from './auth'
import { HttpError, json, nowSeconds, readJson } from './http'
import { getSystemGen } from './mfa'
import type { ApiEnv } from './types'

export type NotificationType =
  | 'comment'
  | 'reply'
  | 'pin'
  | 'tag_approved'
  | 'amber_approved'
  | 'amber_rejected'
  | 'admin_message'

export type AnnouncementLevel = 'info' | 'notice' | 'warning'

export function sanitizeAnnouncementLink(raw: unknown): string {
  const s = String(raw || '').trim()
  if (!s) return ''
  if (/[\u0000-\u001f\u007f\s"'<>`\\]/.test(s)) {
    throw new HttpError(400, '链接包含非法字符，请检查后重试。', 'LINK_INVALID')
  }
  if (s.startsWith('/') && !s.startsWith('//') && s.length <= 240) return s
  try {
    const parsed = new URL(s)
    if (parsed.protocol === 'https:' && parsed.href.length <= 320) return parsed.href
  } catch {}
  throw new HttpError(400, '链接仅支持站内路径（以 / 开头）或 https:// 网址。', 'LINK_INVALID')
}

export async function pushNotification(
  env: ApiEnv,
  params: {
    userId: string | null | undefined
    actorId?: string | null
    type: NotificationType
    amberId?: string | null
    commentId?: string | null
    title?: string
    preview?: string
    linkUrl?: string
    throwOnError?: boolean
  }
): Promise<void> {
  if (!params.userId) return
  if (params.actorId && params.userId === params.actorId && params.type !== 'admin_message') return
  const maxLen = params.type === 'admin_message' ? 500 : 120
  const title = String(params.title || '')
    .trim()
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .slice(0, 80)
  const preview = String(params.preview || '')
    .trim()
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .slice(0, maxLen)
  const linkUrl = String(params.linkUrl || '').trim().slice(0, 320)
  try {
    await env.DB.prepare(
      `INSERT INTO notifications(id, user_id, actor_id, type, amber_id, comment_id, title, preview, link_url, is_read, created_at)
       VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 0, ?10)`
    )
      .bind(
        crypto.randomUUID(),
        params.userId,
        params.actorId ?? null,
        params.type,
        params.amberId ?? null,
        params.commentId ?? null,
        title,
        preview,
        linkUrl,
        nowSeconds()
      )
      .run()
  } catch (err) {
    if (params.throwOnError) throw err
    // Non-critical side effect: never fail the primary user action
  }
}

export async function handleNotificationRoutes(
  request: Request,
  env: ApiEnv,
  pathname: string,
  url?: URL,
  ctx?: ExecutionContext
): Promise<Response> {
  // 0. GET /api/announcements (Public edge-cached active announcements for top dismissible bar)
  if (pathname === '/api/announcements' && request.method === 'GET') {
    const reqUrl = url || new URL(request.url)
    const cache =
      typeof caches !== 'undefined' ? (caches as unknown as { default?: Cache }).default : undefined
    const annGen = cache ? await getSystemGen(env, 'announcements_gen') : '0'
    const cacheKey = cache
      ? new Request(`${reqUrl.origin}/__cache/announcements?v=${annGen}`, { method: 'GET' })
      : null
    const cached = cacheKey && cache ? await cache.match(cacheKey) : undefined
    if (cached) return cached

    const now = nowSeconds()
    const rows = await env.DB.prepare(
      `SELECT id, title, body, level, link_url, starts_at, expires_at, created_at
         FROM announcements
        WHERE status = 'active'
          AND starts_at <= ?1
          AND (expires_at IS NULL OR expires_at > ?1)
        ORDER BY starts_at DESC, created_at DESC
        LIMIT 3`
    )
      .bind(now)
      .all<{
        id: string
        title: string
        body: string
        level: AnnouncementLevel
        link_url: string
        starts_at: number
        expires_at: number | null
        created_at: number
      }>()

    const items = rows.results.map((r) => ({
      id: r.id,
      title: r.title,
      body: r.body,
      level: r.level,
      linkUrl: r.link_url || '',
      startsAt: r.starts_at,
      expiresAt: r.expires_at,
      createdAt: r.created_at,
    }))
    const res = json({ items })
    res.headers.set('Cache-Control', 'public, max-age=60')
    if (cache && cacheKey) {
      const p = cache.put(cacheKey, res.clone())
      if (ctx?.waitUntil) ctx.waitUntil(p)
      else await p
    }
    return res
  }

  // 1. GET /api/notifications (Passive poll + dynamic zero-fanout merge of active/recent announcements)
  if (pathname === '/api/notifications' && request.method === 'GET') {
    const session = await getAuthenticatedSession(request, env)
    if (!session) {
      return json({ items: [], unreadCount: 0 })
    }
    const base = env.MEDIA_PUBLIC_BASE.replace(/\/+$/, '')
    const now = nowSeconds()
    const annCutoff = now - 30 * 86400

    const [unreadRow, listRes, annRes] = await Promise.all([
      env.DB.prepare(
        'SELECT count(*) AS n FROM notifications WHERE user_id = ?1 AND is_read = 0'
      )
        .bind(session.user.id)
        .first<{ n: number }>(),
      env.DB.prepare(
        `SELECT n.id, n.type, n.amber_id, n.comment_id, n.title, n.preview, n.link_url, n.is_read, n.created_at,
                u.display_name AS actor_name, u.avatar_key AS actor_avatar_key, u.role AS actor_role,
                a.title AS amber_title
           FROM notifications n
           LEFT JOIN users u ON u.id = n.actor_id
           LEFT JOIN ambers a ON a.id = n.amber_id
          WHERE n.user_id = ?1
          ORDER BY n.created_at DESC
          LIMIT 30`
      )
        .bind(session.user.id)
        .all<{
          id: string
          type: NotificationType
          amber_id: string | null
          comment_id: string | null
          title: string
          preview: string
          link_url: string
          is_read: number
          created_at: number
          actor_name: string | null
          actor_avatar_key: string | null
          actor_role: string | null
          amber_title: string | null
        }>(),
      env.DB.prepare(
        `SELECT an.id, an.title, an.body, an.level, an.link_url, an.starts_at, an.created_at,
                CASE WHEN ar.user_id IS NOT NULL THEN 1 ELSE 0 END AS is_read
           FROM announcements an
           LEFT JOIN announcement_reads ar
             ON ar.announcement_id = an.id AND ar.user_id = ?1
          WHERE an.status = 'active'
            AND an.starts_at <= ?2
            AND (an.expires_at IS NULL OR an.expires_at > ?2)
            AND an.created_at >= ?3
          ORDER BY an.starts_at DESC, an.created_at DESC
          LIMIT 10`
      )
        .bind(session.user.id, now, annCutoff)
        .all<{
          id: string
          title: string
          body: string
          level: AnnouncementLevel
          link_url: string
          starts_at: number
          created_at: number
          is_read: number
        }>(),
    ])

    const notifItems = listRes.results.map((r) => ({
      id: r.id,
      kind: 'notification' as const,
      type: r.type,
      amberId: r.amber_id,
      amberTitle: r.amber_title || '',
      commentId: r.comment_id,
      title: r.title || '',
      preview: r.preview,
      linkUrl: r.link_url || '',
      level: 'info' as AnnouncementLevel,
      isRead: Boolean(r.is_read),
      createdAt: r.created_at,
      actorName: r.actor_name || null,
      actorRole: r.actor_role || null,
      actorAvatarUrl: r.actor_avatar_key ? `${base}/${r.actor_avatar_key}` : null,
    }))

    const annItems = annRes.results.map((a) => ({
      id: a.id,
      kind: 'announcement' as const,
      type: 'announcement' as const,
      amberId: null,
      amberTitle: '',
      commentId: null,
      title: a.title,
      preview: a.body,
      linkUrl: a.link_url || '',
      level: a.level,
      isRead: Boolean(a.is_read),
      createdAt: a.starts_at || a.created_at,
      actorName: null,
      actorRole: 'superadmin',
      actorAvatarUrl: null,
    }))

    const unreadAnnouncements = annItems.filter((a) => !a.isRead).length
    const merged = [...notifItems, ...annItems]
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 35)

    return json({
      items: merged,
      unreadCount: (unreadRow?.n ?? 0) + unreadAnnouncements,
    })
  }

  // 2. POST /api/notifications/read (Mark one notification/announcement or all as read)
  if (pathname === '/api/notifications/read' && request.method === 'POST') {
    const session = await getAuthenticatedSession(request, env)
    if (!session) throw new HttpError(401, '请先登录。', 'SESSION_REQUIRED')
    const body = await readJson(request, 4 * 1024)
    const id = typeof body.id === 'string' && body.id.trim() ? body.id.trim() : null
    const kind = body.kind === 'announcement' ? 'announcement' : 'notification'
    const now = nowSeconds()

    if (id && kind === 'announcement') {
      await env.DB.prepare(
        `INSERT OR IGNORE INTO announcement_reads(announcement_id, user_id, read_at)
         SELECT id, ?2, ?3 FROM announcements WHERE id = ?1`
      )
        .bind(id, session.user.id, now)
        .run()
    } else if (id) {
      await env.DB.prepare(
        'UPDATE notifications SET is_read = 1 WHERE id = ?1 AND user_id = ?2'
      )
        .bind(id, session.user.id)
        .run()
    } else {
      await env.DB.batch([
        env.DB.prepare(
          'UPDATE notifications SET is_read = 1 WHERE user_id = ?1 AND is_read = 0'
        ).bind(session.user.id),
        env.DB.prepare(
          `INSERT OR IGNORE INTO announcement_reads(announcement_id, user_id, read_at)
           SELECT id, ?1, ?2
             FROM announcements
            WHERE status = 'active'
              AND starts_at <= ?2
              AND (expires_at IS NULL OR expires_at > ?2)`
        ).bind(session.user.id, now),
      ])
    }

    const [unreadRow, unreadAnnRow] = await Promise.all([
      env.DB.prepare(
        'SELECT count(*) AS n FROM notifications WHERE user_id = ?1 AND is_read = 0'
      )
        .bind(session.user.id)
        .first<{ n: number }>(),
      env.DB.prepare(
        `SELECT count(*) AS n
           FROM announcements an
           LEFT JOIN announcement_reads ar
             ON ar.announcement_id = an.id AND ar.user_id = ?1
          WHERE an.status = 'active'
            AND an.starts_at <= ?2
            AND (an.expires_at IS NULL OR an.expires_at > ?2)
            AND an.created_at >= ?3
            AND ar.user_id IS NULL`
      )
        .bind(session.user.id, now, now - 30 * 86400)
        .first<{ n: number }>(),
    ])
    return json({ ok: true, unreadCount: (unreadRow?.n ?? 0) + (unreadAnnRow?.n ?? 0) })
  }

  throw new HttpError(404, '接口不存在。', 'NOT_FOUND')
}
