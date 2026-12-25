import { nowSeconds } from './http'
import type { ApiEnv } from './types'
import { recomputeAllZoneHeatScores } from './zones'

// Rolling 7-day engagement-driven ranking formula:
//   - Engagement = likes * 1.5 + min(comments, likes * 2 + 4) * 0.5
//   - 0-engagement fresh items receive only a tiny recency tiebreaker so they NEVER outrank liked works.
//   - Exposure debiasing applies a bounded CTR multiplier (0.70–1.18x) rather than granting phantom likes to 0-like posts.
//   - Gentle 7-day gravity: (ageHours + 36) ^ 0.85
const ROLLING_WINDOW_SECONDS = 7 * 24 * 3600
const PRIOR_ALPHA = 30
const PRIOR_RATE = 0.06
const GRAVITY = 0.85
const GRACE_HOURS = 36
const TRASH_RETENTION_SECONDS = 30 * 86400
const BACKUP_RETENTION_DAYS = 30

export function computeHotScore({
  likeCount,
  commentCount = 0,
  weightedImpressions,
  approvedAt,
  now,
  boostFactor = 1.0,
}: {
  likeCount: number
  commentCount?: number
  weightedImpressions: number
  approvedAt: number
  now: number
  boostFactor?: number
}): number {
  const likes = Math.max(0, Number(likeCount) || 0)
  const comments = Math.max(0, Number(commentCount) || 0)
  const effectiveImpressions = Math.max(likes, Math.max(0, Number(weightedImpressions) || 0))
  const ageHours = Math.max(0, (now - approvedAt) / 3600)
  const decay = Math.pow(ageHours + GRACE_HOURS, GRAVITY)
  const boost = Math.max(0.1, Math.min(3.0, Number(boostFactor) || 1.0))

  // Cap comment contribution relative to likes so spam commenting cannot game ranking alone
  const cappedComments = Math.min(comments, likes * 2 + 4)
  const engagement = likes * 1.5 + cappedComments * 0.5
  if (engagement <= 0) {
    return Number(((0.0001 * boost) / decay).toFixed(8))
  }

  const bayesianCtr = (likes + PRIOR_ALPHA * PRIOR_RATE) / (effectiveImpressions + PRIOR_ALPHA)
  const ctrFactor = 0.7 + Math.min(1.6, bayesianCtr / PRIOR_RATE) * 0.3
  const pop = Math.log1p(engagement)
  return Number(((pop * ctrFactor * boost) / decay).toFixed(8))
}

/**
 * Incremental rolling score recomputation:
 * - Zeros out items older than the 7-day window.
 * - Skips writing rows whose score delta is negligible (< 1e-5) to conserve D1 write quota.
 */
export async function recomputeRollingScores(env: ApiEnv, now = nowSeconds()): Promise<number> {
  const cutoff = now - ROLLING_WINDOW_SECONDS

  await env.DB.prepare(
    `UPDATE ambers SET hot_score = 0
      WHERE status = 'approved' AND hot_score > 0 AND (approved_at IS NULL OR approved_at < ?1)`
  )
    .bind(cutoff)
    .run()

  const active = await env.DB.prepare(
    `SELECT id, like_count, comment_count, weighted_impressions, approved_at, boost_factor, hot_score
       FROM ambers
      WHERE status = 'approved' AND approved_at >= ?1
      ORDER BY approved_at DESC
      LIMIT 500`
  )
    .bind(cutoff)
    .all<{
      id: string
      like_count: number
      comment_count: number
      weighted_impressions: number
      approved_at: number
      boost_factor: number
      hot_score: number
    }>()

  if (!active.results.length) return 0

  const statements: D1PreparedStatement[] = []
  for (const row of active.results) {
    const score = computeHotScore({
      likeCount: row.like_count,
      commentCount: row.comment_count,
      weightedImpressions: row.weighted_impressions,
      approvedAt: row.approved_at,
      now,
      boostFactor: row.boost_factor,
    })
    if (Math.abs(score - Number(row.hot_score || 0)) >= 0.00001) {
      statements.push(env.DB.prepare('UPDATE ambers SET hot_score = ?1 WHERE id = ?2').bind(score, row.id))
    }
  }

  for (let i = 0; i < statements.length; i += 50) {
    await env.DB.batch(statements.slice(i, i + 50))
  }
  await recomputeAllZoneHeatScores(env, now)
  return statements.length
}

/**
 * Chunked NDJSON cold backup of core D1 tables into private STAGING_BUCKET (`backups/YYYY-MM-DD.ndjson`).
 * Strictly excludes password hashes, sessions, MFA secrets, and email codes.
 */
export async function writeDailyColdBackup(env: ApiEnv, now = nowSeconds()): Promise<{
  key: string
  rows: number
}> {
  const dateStr = new Date(now * 1000).toISOString().slice(0, 10)
  const key = `backups/${dateStr}.ndjson`
  const lines: string[] = [
    JSON.stringify({
      _meta: true,
      version: 1,
      exportedAt: now,
      date: dateStr,
      secretsExcluded: true,
    }),
  ]
  let totalRows = 0

  const specs: Array<{ table: string; sql: string; orderCol: string }> = [
    {
      table: 'users',
      sql: 'SELECT id, public_uid, email, display_name, role, status, avatar_key, created_at, updated_at FROM users ORDER BY created_at ASC',
      orderCol: 'created_at',
    },
    { table: 'zones', sql: 'SELECT * FROM zones ORDER BY sort_order ASC, created_at ASC', orderCol: 'created_at' },
    { table: 'amber_zones', sql: 'SELECT * FROM amber_zones ORDER BY created_at ASC', orderCol: 'created_at' },
    { table: 'ambers', sql: 'SELECT * FROM ambers ORDER BY created_at ASC', orderCol: 'created_at' },
    { table: 'amber_comments', sql: 'SELECT * FROM amber_comments ORDER BY created_at ASC', orderCol: 'created_at' },
    { table: 'announcements', sql: 'SELECT * FROM announcements ORDER BY created_at ASC', orderCol: 'created_at' },
    { table: 'config_revisions', sql: 'SELECT * FROM config_revisions ORDER BY created_at ASC', orderCol: 'created_at' },
    { table: 'audit_events', sql: 'SELECT * FROM audit_events ORDER BY created_at DESC', orderCol: 'created_at' },
  ]

  const CHUNK = 500
  for (const spec of specs) {
    let offset = 0
    const maxRows = spec.table === 'audit_events' ? 2000 : 10000
    while (offset < maxRows) {
      const res = await env.DB.prepare(`${spec.sql} LIMIT ?1 OFFSET ?2`)
        .bind(CHUNK, offset)
        .all()
      if (!res.results.length) break
      for (const row of res.results) {
        lines.push(JSON.stringify({ table: spec.table, row }))
        totalRows++
      }
      if (res.results.length < CHUNK) break
      offset += CHUNK
    }
  }

  await env.STAGING_BUCKET.put(key, lines.join('\n') + '\n', {
    httpMetadata: { contentType: 'application/x-ndjson; charset=utf-8' },
  })

  // Prune backup snapshots older than BACKUP_RETENTION_DAYS
  const cutoffMs = (now - BACKUP_RETENTION_DAYS * 86400) * 1000
  let cursor: string | undefined
  do {
    const page = await env.STAGING_BUCKET.list({ prefix: 'backups/', cursor, limit: 100 })
    for (const obj of page.objects) {
      if (obj.uploaded.getTime() < cutoffMs) {
        await env.STAGING_BUCKET.delete(obj.key).catch(() => {})
      }
    }
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor)

  return { key, rows: totalRows }
}

/**
 * Daily maintenance cron:
 * 1. Prunes expired rate buckets, email codes, MFA tickets, sessions, error logs, and >8-day impression dedupe rows.
 * 2. Physically purges soft-deleted trash/ R2 files older than 30 days.
 * 3. Cleans orphan pending/ uploads older than 24h.
 * 4. Writes daily chunked NDJSON cold backup into private STAGING_BUCKET (`backups/`).
 */
export async function cleanupOrphansAndOldData(env: ApiEnv, now = nowSeconds()): Promise<{
  orphansDeleted: number
  trashPurged: number
  backupKey: string
}> {
  const eightDaysAgoBucket = Math.floor((now - 8 * 86400) / 86400)
  await env.DB.batch([
    env.DB.prepare('DELETE FROM amber_impressions WHERE day_bucket < ?1').bind(eightDaysAgoBucket),
    env.DB.prepare('DELETE FROM rate_buckets WHERE expires_at <= ?1').bind(now),
    env.DB.prepare('DELETE FROM email_codes WHERE expires_at <= ?1').bind(now - 3600),
    env.DB.prepare('DELETE FROM mfa_challenges WHERE expires_at <= ?1').bind(now),
    env.DB.prepare('DELETE FROM sessions WHERE absolute_expires_at <= ?1').bind(now),
    env.DB.prepare('DELETE FROM used_session_refreshes WHERE used_at <= ?1').bind(now - 86400),
    env.DB.prepare('DELETE FROM error_logs WHERE created_at <= ?1').bind(now - 30 * 86400),
  ])

  // Purge soft-deleted trash items older than 30 days
  let trashPurged = 0
  const trashCutoff = now - TRASH_RETENTION_SECONDS
  const expiredTrash = await env.DB.prepare(
    `SELECT id, trash_gif_key, trash_poster_key
       FROM ambers
      WHERE deleted_at IS NOT NULL AND deleted_at <= ?1
        AND (trash_gif_key IS NOT NULL OR trash_poster_key IS NOT NULL)
      LIMIT 100`
  )
    .bind(trashCutoff)
    .all<{ id: string; trash_gif_key: string | null; trash_poster_key: string | null }>()

  for (const row of expiredTrash.results) {
    if (row.trash_gif_key) await env.STAGING_BUCKET.delete(row.trash_gif_key).catch(() => {})
    if (row.trash_poster_key) await env.STAGING_BUCKET.delete(row.trash_poster_key).catch(() => {})
    await env.DB.prepare(
      'UPDATE ambers SET trash_gif_key = NULL, trash_poster_key = NULL WHERE id = ?1'
    )
      .bind(row.id)
      .run()
    trashPurged++
  }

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

  const backup = await writeDailyColdBackup(env, now)

  return { orphansDeleted, trashPurged, backupKey: backup.key }
}
