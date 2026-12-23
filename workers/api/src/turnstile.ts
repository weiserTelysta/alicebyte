import { HttpError, clientIp } from './http'
import type { ApiEnv } from './types'

export async function verifyTurnstile(
  request: Request,
  env: ApiEnv,
  token: unknown,
  expectedAction: string
): Promise<void> {
  if (env.TURNSTILE_ENABLED !== 'true' || !env.TURNSTILE_SECRET) return
  if (typeof token !== 'string' || token.length < 10 || token.length > 2048) {
    throw new HttpError(400, '请先完成人机验证。', 'TURNSTILE_REQUIRED')
  }
  const form = new URLSearchParams({
    secret: env.TURNSTILE_SECRET,
    response: token,
    remoteip: clientIp(request),
  })
  const resp = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    body: form,
  })
  if (!resp.ok) {
    throw new HttpError(503, '人机验证服务暂不可用，请重试。', 'TURNSTILE_UNAVAILABLE')
  }
  const data = (await resp.json()) as {
    success?: boolean
    hostname?: string
    action?: string
  }
  const expectedHost = new URL(env.SITE_ORIGIN).hostname
  if (
    !data.success ||
    (data.hostname && data.hostname !== expectedHost) ||
    (data.action && data.action !== expectedAction)
  ) {
    throw new HttpError(403, '人机验证未通过，请刷新重试。', 'TURNSTILE_FAILED')
  }
}
