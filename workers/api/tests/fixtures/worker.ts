import worker from '../../src/index'
import { cleanupOrphansAndOldData, recomputeRollingScores } from '../../src/ranking'
import type { ApiEnv } from '../../src/types'

export default {
  async fetch(request: Request, env: ApiEnv): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname === '/__test/last-mail') {
      return Response.json((globalThis as Record<string, unknown>).__lastMail || null)
    }
    if (url.pathname === '/__test/cron-rank' && request.method === 'POST') {
      const updated = await recomputeRollingScores(env)
      return Response.json({ updated })
    }
    if (url.pathname === '/__test/cron-cleanup' && request.method === 'POST') {
      const nowOffset = Number(url.searchParams.get('nowOffset') || 0)
      const res = await cleanupOrphansAndOldData(env, Math.floor(Date.now() / 1000) + nowOffset)
      return Response.json(res)
    }
    return worker.fetch(request, env)
  },
}
