import { getAuthenticatedSession } from './auth'
import { HttpError, json, nowSeconds, readJson } from './http'
import type { ApiEnv } from './types'

export type NotificationType =
  | 'comment'
  | 'reply'
  | 'pin'
  | 'tag_approved'
  | 'amber_approved'
  | 'amber_rejected'

export async function pushNotification(
  env: ApiEnv,
  params: {
    userId: string | null | undefined
    actorId?: string | null
    type: NotificationType
    amberId?: string | null
    commentId?: string | null
    preview?: string
  }
): Promise<void> {
  if (!params.userId) return
  if (params.actorId && params.userId === params.actorId) return
  const preview = String(params.preview || '')
    .trim()
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .slice(0, 100)
  try {
    await env.DB.prepare(
      `INSERT INTO notifications(id, user_id, actor_id, type, amber_id, comment_id, preview, is_read, created_at)
       VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, 0, ?8)`
    )
      .bind(
        crypto.randomUUID(),
        params.userId,
        params.actorId ?? null,
        params.type,
        params.amberId ?? null,
        params.commentId ?? null,
        preview,
        nowSeconds()
      )
      .run()
  } catch {
    // Non-critical side effect: never fail the primary user action
  }
}

export async function handleNotificationRoutes(
  request: Request,
  env: ApiEnv,
  pathname: string
): Promise<Response> {
  // 1. GET /api/notifications (passive poll: returns empty 200 when unauthenticated)
  if (pathname === '/api/notifications' && request.method === 'GET') {
    const session = await getAuthenticatedSession(request, env)
    if (!session) {
      return json({ items: [], unreadCount: 0 })
    }
    const base = env.MEDIA_PUBLIC_BASE.replace(/\/+$/, '')
    const [unreadRow, listRes] = await Promise.all([
      env.DB.prepare(
        'SELECT count(*) AS n FROM notifications WHERE user_id = ?1 AND is_read = 0'
      )
        .bind(session.user.id)
        .first<{ n: number }>(),
      env.DB.prepare(
        `SELECT n.id, n.type, n.amber_id, n.comment_id, n.preview, n.is_read, n.created_at,
                u.display_name AS actor_name, u.avatar_key AS actor_avatar_key,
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
          preview: string
          is_read: number
          created_at: number
          actor_name: string | null
          actor_avatar_key: string | null
          amber_title: string | null
        }>(),
    ])
    const items = listRes.results.map((r) => ({
      id: r.id,
      type: r.type,
      amberId: r.amber_id,
      amberTitle: r.amber_title || '',
      commentId: r.comment_id,
      preview: r.preview,
      isRead: Boolean(r.is_read),
      createdAt: r.created_at,
      actorName: r.actor_name || null,
      actorAvatarUrl: r.actor_avatar_key ? `${base}/${r.actor_avatar_key}` : null,
    }))
    return json({ items, unreadCount: unreadRow?.n ?? 0 })
  }

  // 2. POST /api/notifications/read (mark one or all as read)
  if (pathname === '/api/notifications/read' && request.method === 'POST') {
    const session = await getAuthenticatedSession(request, env)
    if (!session) throw new HttpError(401, '请先登录。', 'SESSION_REQUIRED')
    const body = await readJson(request, 4 * 1024)
    const id = typeof body.id === 'string' && body.id.trim() ? body.id.trim() : null
    if (id) {
      await env.DB.prepare(
        'UPDATE notifications SET is_read = 1 WHERE id = ?1 AND user_id = ?2'
      )
        .bind(id, session.user.id)
        .run()
    } else {
      await env.DB.prepare(
        'UPDATE notifications SET is_read = 1 WHERE user_id = ?1 AND is_read = 0'
      )
        .bind(session.user.id)
        .run()
    }
    const unreadRow = await env.DB.prepare(
      'SELECT count(*) AS n FROM notifications WHERE user_id = ?1 AND is_read = 0'
    )
      .bind(session.user.id)
      .first<{ n: number }>()
    return json({ ok: true, unreadCount: unreadRow?.n ?? 0 })
  }

  throw new HttpError(404, '接口不存在。', 'NOT_FOUND')
}
