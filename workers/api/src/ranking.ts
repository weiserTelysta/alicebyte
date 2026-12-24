import { nowSeconds } from './http'
import type { ApiEnv } from './types'

// Rolling 7-day exposure-debiased ranking formula:
//   I_eff = max(weightedImpressions, likes)    <- prevents impression-blocking gaming
//   CTR   = (likes + alpha * p0) / (I_eff + alpha)
//   Score = CTR * ln(likes + e) / ((ageHours + 6) ^ 1.35) * boostFactor
const ROLLING_WINDOW_SECONDS = 7 * 24 * 3600
const PRIOR_ALPHA = 25
const PRIOR_RATE = 0.08
const GRAVITY = 1.35
const GRACE_HOURS = 6

export function computeHotScore({
  likeCount,
  weightedImpressions,
  approvedAt,
  now,
  boostFactor = 1.0,
}: {
  likeCount: number
  weightedImpressions: number
  approvedAt: number
  now: number
  boostFactor?: number
}): number {
  const likes = Math.max(0, Number(likeCount) || 0)
  const effectiveImpressions = Math.max(likes, Math.max(0, Number(weightedImpressions) || 0))
  const ageHours = Math.max(0, (now - approvedAt) / 3600)
  const bayesianCtr = (likes + PRIOR_ALPHA * PRIOR_RATE) / (effectiveImpressions + PRIOR_ALPHA)
  const logPop = Math.log(likes + Math.E)
  const decay = Math.pow(ageHours + GRACE_HOURS, GRAVITY)
  const boost = Math.max(0.1, Math.min(3.0, Number(boostFactor) || 1.0))
  return Number(((bayesianCtr * logPop * boost) / decay).toFixed(8))
}

export async function recomputeRollingScores(env: ApiEnv, now = nowSeconds()): Promise<number> {
  const cutoff = now - ROLLING_WINDOW_SECONDS

  // Zero out items that have aged out of the 7-day rolling window
  await env.DB.prepare(
    `UPDATE ambers SET hot_score = 0
      WHERE status = 'approved' AND hot_score > 0 AND (approved_at IS NULL OR approved_at < ?1)`
  )
    .bind(cutoff)
    .run()

  const active = await env.DB.prepare(
    `SELECT id, like_count, weighted_impressions, approved_at, boost_factor
       FROM ambers
      WHERE status = 'approved' AND approved_at >= ?1`
  )
    .bind(cutoff)
    .all<{
      id: string
      like_count: number
      weighted_impressions: number
      approved_at: number
      boost_factor: number
    }>()

  if (!active.results.length) return 0

  const statements = active.results.map((row) => {
    const score = computeHotScore({
      likeCount: row.like_count,
      weightedImpressions: row.weighted_impressions,
      approvedAt: row.approved_at,
      now,
      boostFactor: row.boost_factor,
    })
    return env.DB.prepare('UPDATE ambers SET hot_score = ?1 WHERE id = ?2').bind(score, row.id)
  })

  // Batch in chunks of 50 to keep D1 transactions compact
  for (let i = 0; i < statements.length; i += 50) {
    await env.DB.batch(statements.slice(i, i + 50))
  }
  return active.results.length
}

/**
 * Daily maintenance cron:
 * 1. Prunes expired rate buckets, email codes, sessions, and >8-day impression dedupe rows.
 * 2. Scans private STAGING_BUCKET (`pending/`) and deletes orphan R2 objects older than 24h
 *    not referenced by any active `pending` row in D1.
 */
export async function cleanupOrphansAndOldData(env: ApiEnv, now = nowSeconds()): Promise<{
  orphansDeleted: number
}> {
  const eightDaysAgoBucket = Math.floor((now - 8 * 86400) / 86400)
  await env.DB.batch([
    env.DB.prepare('DELETE FROM amber_impressions WHERE day_bucket < ?1').bind(eightDaysAgoBucket),
    env.DB.prepare('DELETE FROM rate_buckets WHERE expires_at <= ?1').bind(now),
    env.DB.prepare('DELETE FROM email_codes WHERE expires_at <= ?1').bind(now - 3600),
    env.DB.prepare('DELETE FROM sessions WHERE absolute_expires_at <= ?1').bind(now),
    env.DB.prepare('DELETE FROM used_session_refreshes WHERE used_at <= ?1').bind(now - 86400),
    env.DB.prepare('DELETE FROM error_logs WHERE created_at <= ?1').bind(now - 30 * 86400),
  ])

  const activePending = await env.DB.prepare(
    `SELECT staging_gif_key, staging_poster_key FROM ambers WHERE status = 'pending'`
  ).all<{ staging_gif_key: string | null; staging_poster_key: string | null }>()

  const liveKeys = new Set<string>()
  for (const row of activePending.results) {
    if (row.staging_gif_key) liveKeys.add(row.staging_gif_key)
    if (row.staging_poster_key) liveKeys.add(row.staging_poster_key)
  }

  let orphansDeleted = 0
  let cursor: string | undefined
  const cutoffMs = (now - 24 * 3600) * 1000

  do {
    const page = await env.STAGING_BUCKET.list({ prefix: 'pending/', cursor, limit: 200 })
    for (const obj of page.objects) {
      if (obj.uploaded.getTime() < cutoffMs && !liveKeys.has(obj.key)) {
        await env.STAGING_BUCKET.delete(obj.key)
        orphansDeleted++
      }
    }
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor)

  return { orphansDeleted }
}
