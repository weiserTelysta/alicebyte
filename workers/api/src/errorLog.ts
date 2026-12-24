import { getAuthenticatedSession } from './auth'
import { HttpError, clientIp, nowSeconds, readJson } from './http'
import type { ApiEnv } from './types'

export type ErrorLogSource = 'api' | 'client' | 'slice' | 'encode'

function scrubText(raw: unknown, maxLen: number): string {
  return String(raw ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/(bearer\s+|cookie:\s*|password["']?\s*[:=]\s*["']?)[^\s"',;]+/gi, '$1[redacted]')
    .trim()
    .slice(0, maxLen)
}

export async function recordErrorLog(
  env: ApiEnv,
  params: {
    source: ErrorLogSource
    level?: 'error' | 'warn'
    code?: string
    route?: string
    method?: string
    statusCode?: number | null
    message: string
    stack?: string
    context?: Record<string, unknown>
    userId?: string | null
  }
): Promise<void> {
  const message = scrubText(params.message, 400)
  if (!message) return
  const stack = scrubText(params.stack || '', 1500)
  const code = scrubText(params.code || '', 64)
  const route = scrubText(params.route || '', 180)
  const method = scrubText(params.method || '', 12).toUpperCase()
  const level = params.level === 'warn' ? 'warn' : 'error'
  let contextJson = '{}'
  if (params.context && typeof params.context === 'object') {
    try {
      contextJson = scrubText(JSON.stringify(params.context), 1200)
    } catch {}
  }
  try {
    await env.DB.prepare(
      `INSERT INTO error_logs(id, source, level, code, route, method, status_code, message, stack, context_json, user_id, created_at)
       VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)`
    )
      .bind(
        crypto.randomUUID(),
        params.source,
        level,
        code,
        route,
        method,
        typeof params.statusCode === 'number' ? params.statusCode : null,
        message,
        stack,
        contextJson,
        params.userId ?? null,
        nowSeconds()
      )
      .run()
  } catch {
    // Logging must never break user-facing requests
  }
}

const VALID_CLIENT_SOURCES = new Set<ErrorLogSource>(['client', 'slice', 'encode'])

export async function handleClientErrorRoute(request: Request, env: ApiEnv): Promise<Response> {
  if (request.method !== 'POST') {
    throw new HttpError(405, '方法不支持。', 'METHOD_NOT_ALLOWED')
  }
  if (env.VOTE_LIMITER) {
    const rl = await env.VOTE_LIMITER.limit({ key: `cerr:${clientIp(request)}` })
    if (!rl.success) return new Response(null, { status: 204 })
  }
  const body = await readJson(request, 8 * 1024)
  const sourceRaw = String(body.source || 'client') as ErrorLogSource
  const source: ErrorLogSource = VALID_CLIENT_SOURCES.has(sourceRaw) ? sourceRaw : 'client'
  const message = scrubText(body.message, 400)
  if (!message) return new Response(null, { status: 204 })

  const safeCtx: Record<string, string | number | boolean> = {}
  if (body.context && typeof body.context === 'object') {
    const allowed = [
      'ua',
      'lang',
      'viewport',
      'bridge',
      'crossOriginIsolated',
      'sharedArrayBuffer',
      'cores',
      'memoryGB',
      'bvid',
      'preset',
      'stage',
    ]
    for (const k of allowed) {
      const v = (body.context as Record<string, unknown>)[k]
      if (typeof v === 'boolean' || typeof v === 'number') safeCtx[k] = v
      else if (typeof v === 'string') safeCtx[k] = scrubText(v, 180)
    }
  }

  const session = await getAuthenticatedSession(request, env).catch(() => null)
  await recordErrorLog(env, {
    source,
    level: body.level === 'warn' ? 'warn' : 'error',
    code: scrubText(body.code || '', 64),
    route: scrubText(body.route || '', 180),
    method: 'CLIENT',
    statusCode: null,
    message,
    stack: scrubText(body.stack || '', 1500),
    context: safeCtx,
    userId: session?.user.id ?? null,
  })
  return new Response(null, { status: 204 })
}
