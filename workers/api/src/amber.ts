import {
  checkRateLimit,
  getAuthenticatedSession,
  getTodayUploadCount,
  recordAudit,
  shanghaiDayStartSeconds,
} from './auth'
import { purgeCdnUrls } from './consoleAdmin'
import { validateGifBinary, validatePosterBinary } from './gifValidator'
import {
  HttpError,
  buildCookie,
  clientIp,
  hmacHex,
  json,
  nowSeconds,
  parseCookies,
  randomToken,
  readJson,
  verifyHmacHex,
} from './http'
import { bumpSystemGen, getSystemGen } from './mfa'
import { pushNotification } from './notifications'
import { computeHotScore } from './ranking'
import { verifyTurnstile } from './turnstile'
import type { ApiEnv } from './types'
import {
  buildZoneFilterClause,
  getActiveZoneBySlug,
  resolveAmberZoneMemberships,
  syncAmberZoneSlugs,
  type ZoneRow,
} from './zones'

const VOTER_COOKIE = 'ab-vid'
const VALID_CATEGORIES = new Set([
  'anime',
  'douga',
  'game',
  'kichiku',
  'dance',
  'film',
  'music',
  'ent',
  'tech',
  'knowledge',
  'food',
  'pet',
  'sports',
  'life',
  'fashion',
  'car',
  'other',
])
const DAILY_BASE_MAX_BYTES = 64 * 1024 * 1024
const IMP_TOKEN_TTL_SEC = 15 * 60

interface FeedRow {
  id: string
  title: string
  category: string
  caption: string
  tags_json: string
  bvid: string
  bili_page: number
  start_sec: number
  end_sec: number
  public_gif_key: string
  public_poster_key: string
  gif_bytes: number
  width: number
  height: number
  like_count: number
  comment_count: number
  raw_impressions: number
  hot_score: number
  boost_factor?: number
  approved_at: number
  author_name: string
  author_uid: number
  author_avatar_key: string | null
  zone_pinned?: number
}

const FRESH_BADGE_SECONDS = 72 * 3600

async function refreshAmberHotScore(env: ApiEnv, amberId: string, now = nowSeconds()): Promise<void> {
  const row = await env.DB.prepare(
    `SELECT like_count, comment_count, weighted_impressions, approved_at, boost_factor
       FROM ambers
      WHERE id = ?1 AND status = 'approved'`
  )
    .bind(amberId)
    .first<{
      like_count: number
      comment_count: number
      weighted_impressions: number
      approved_at: number | null
      boost_factor: number
    }>()
  if (!row || !row.approved_at) return
  const cutoff = now - 7 * 24 * 3600
  const score =
    row.approved_at >= cutoff
      ? computeHotScore({
          likeCount: row.like_count,
          commentCount: row.comment_count,
          weightedImpressions: row.weighted_impressions,
          approvedAt: row.approved_at,
          now,
          boostFactor: row.boost_factor,
        })
      : 0
  await env.DB.prepare('UPDATE ambers SET hot_score = ?1 WHERE id = ?2').bind(score, amberId).run()
}

async function syncAmberTags(env: ApiEnv, amberId: string, tags: string[]) {
  const stmts: D1PreparedStatement[] = [
    env.DB.prepare('DELETE FROM amber_tags WHERE amber_id = ?1').bind(amberId),
  ]
  for (const t of tags) {
    stmts.push(
      env.DB.prepare('INSERT OR IGNORE INTO amber_tags(amber_id, tag) VALUES(?1, ?2)').bind(amberId, t)
    )
  }
  await env.DB.batch(stmts)
}

function getOrCreateVoterId(request: Request): { id: string; isNew: boolean } {
  const cookies = parseCookies(request.headers.get('Cookie'))
  const existing = cookies[VOTER_COOKIE]
  if (existing && /^[a-f0-9]{32}$/.test(existing)) {
    return { id: existing, isNew: false }
  }
  return { id: randomToken(16), isNew: true }
}

async function computeVoterHash(
  request: Request,
  env: ApiEnv,
  amberId: string,
  voterCookieId: string,
  userId: string | null
): Promise<string> {
  // Never store raw IPs. Bind logged-in users by userId; anonymous guests by IP + cookie HMAC.
  const identity = userId ? `u:${userId}` : `g:${clientIp(request)}:${voterCookieId}`
  return hmacHex(env.VOTE_PEPPER, `${amberId}:${identity}`)
}

async function signImpToken(env: ApiEnv, amberId: string, rank: number, now: number): Promise<string> {
  const exp = now + IMP_TOKEN_TTL_SEC
  const payload = `${amberId}|${rank}|${exp}`
  const sig = await hmacHex(env.IMP_PEPPER, `imp:${payload}`)
  return `${payload}|${sig}`
}

async function verifyImpToken(
  env: ApiEnv,
  token: string,
  now: number
): Promise<{ amberId: string; rank: number } | null> {
  if (typeof token !== 'string' || token.length > 220) return null
  const parts = token.split('|')
  if (parts.length !== 4) return null
  const [amberId, rankStr, expStr, sig] = parts
  const rank = Number(rankStr)
  const exp = Number(expStr)
  if (!amberId || !Number.isInteger(rank) || rank < 0 || rank > 200 || !Number.isFinite(exp) || exp < now) {
    return null
  }
  const ok = await verifyHmacHex(env.IMP_PEPPER, sig, `imp:${amberId}|${rank}|${exp}`)
  return ok ? { amberId, rank } : null
}

function formatPublicCard(row: FeedRow, mediaBase: string, isFresh: boolean) {
  const base = mediaBase.replace(/\/+$/, '')
  let tags: string[] = []
  try {
    const parsed = JSON.parse(row.tags_json)
    if (Array.isArray(parsed)) tags = parsed
  } catch {}
  return {
    id: row.id,
    title: row.title,
    category: row.category || 'other',
    caption: row.caption || '',
    tags,
    bvid: row.bvid,
    biliPage: row.bili_page,
    startSec: row.start_sec,
    endSec: row.end_sec,
    gifUrl: `${base}/${row.public_gif_key}`,
    posterUrl: `${base}/${row.public_poster_key}`,
    downloadUrl: `/api/media/${row.public_gif_key}?dl=1&name=${encodeURIComponent(`${row.bvid}-${row.id}.gif`)}`,
    gifBytes: row.gif_bytes,
    width: row.width,
    height: row.height,
    likeCount: row.like_count,
    commentCount: row.comment_count ?? 0,
    approvedAt: row.approved_at,
    authorName: row.author_name,
    authorUid: row.author_uid,
    authorAvatarUrl: row.author_avatar_key ? `${base}/${row.author_avatar_key}` : null,
    isFresh,
    isFeatured: Number(row.boost_factor ?? 1) >= 1.5,
    isPinnedInZone: Boolean(row.zone_pinned),
    canEdit: false,
    zoneSlugs: [] as string[],
    liked: false,
    impToken: '',
  }
}

export async function handleAmberRoutes(
  request: Request,
  env: ApiEnv,
  pathname: string,
  url: URL,
  ctx?: ExecutionContext
): Promise<Response> {
  // 1-pre. GET /api/amber/showcase (Homepage 2-row preview: Row 1 Hot top-3 [7d backfilled by all-time], Row 2 Latest top-3 deduped)
  if (pathname === '/api/amber/showcase' && request.method === 'GET') {
    const now = nowSeconds()
    const cache =
      typeof caches !== 'undefined' ? (caches as unknown as { default?: Cache }).default : undefined
    const feedGen = cache ? await getSystemGen(env, 'feed_gen') : '0'
    const cacheKey = cache
      ? new Request(`${url.origin}/__cache/showcase?v=${feedGen}`, { method: 'GET' })
      : null

    let hotRows: FeedRow[] = []
    let latestRows: FeedRow[] = []

    const cachedShowcase = cacheKey && cache ? await cache.match(cacheKey) : undefined
    if (cachedShowcase) {
      const payload = (await cachedShowcase.json()) as { hotRows: FeedRow[]; latestRows: FeedRow[] }
      hotRows = payload.hotRows || []
      latestRows = payload.latestRows || []
    } else {
      const min7d = now - 7 * 86400
      const selectCols = `SELECT a.id, a.title, a.category, a.caption, a.tags_json, a.bvid, a.bili_page, a.start_sec, a.end_sec,
                  a.public_gif_key, a.public_poster_key, a.gif_bytes, a.width, a.height,
                  a.like_count, a.comment_count, a.raw_impressions, a.hot_score, a.boost_factor, a.approved_at,
                  u.display_name AS author_name, u.public_uid AS author_uid, u.avatar_key AS author_avatar_key,
                  0 AS zone_pinned
             FROM ambers a JOIN users u ON u.id = a.author_id`
      const [hot7dRes, latestRes] = await Promise.all([
        env.DB.prepare(
          `${selectCols}
            WHERE a.status = 'approved' AND a.approved_at >= ?1
            ORDER BY a.hot_score DESC, a.like_count DESC, a.approved_at DESC
            LIMIT 3`
        )
          .bind(min7d)
          .all<FeedRow>(),
        env.DB.prepare(
          `${selectCols}
            WHERE a.status = 'approved'
            ORDER BY a.approved_at DESC
            LIMIT 6`
        ).all<FeedRow>(),
      ])
      hotRows = [...hot7dRes.results]
      if (hotRows.length < 3) {
        const allHotRes = await env.DB.prepare(
          `${selectCols}
            WHERE a.status = 'approved'
            ORDER BY a.like_count DESC, a.hot_score DESC, a.approved_at DESC
            LIMIT 6`
        ).all<FeedRow>()
        const seen = new Set(hotRows.map((r) => r.id))
        for (const r of allHotRes.results) {
          if (hotRows.length >= 3) break
          if (!seen.has(r.id)) {
            hotRows.push(r)
            seen.add(r.id)
          }
        }
      }
      const hotIds = new Set(hotRows.map((r) => r.id))
      latestRows = latestRes.results.filter((r) => !hotIds.has(r.id)).slice(0, 3)

      if (cache && cacheKey) {
        const cacheResp = new Response(JSON.stringify({ hotRows, latestRows }), {
          headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=30' },
        })
        const p = cache.put(cacheKey, cacheResp)
        if (ctx?.waitUntil) ctx.waitUntil(p)
        else await p
      }
    }

    const allRows = [...hotRows, ...latestRows]
    const session = await getAuthenticatedSession(request, env)
    const voter = getOrCreateVoterId(request)
    const hashes = await Promise.all(
      allRows.map((row) =>
        computeVoterHash(request, env, row.id, voter.id, session?.user.id ?? null)
      )
    )
    const likedAmberIds = new Set<string>()
    if (hashes.length > 0) {
      const ph = hashes.map((_, i) => `?${i + 1}`).join(', ')
      const likedRes = await env.DB.prepare(
        `SELECT amber_id FROM amber_likes WHERE voter_hash IN (${ph})`
      )
        .bind(...hashes)
        .all<{ amber_id: string }>()
      for (const r of likedRes.results) likedAmberIds.add(r.amber_id)
    }
    const isStaff = session?.user.role === 'admin' || session?.user.role === 'superadmin'
    const zoneMap = await resolveAmberZoneMemberships(
      env,
      allRows.map((r) => r.id)
    )
    const hydrate = async (row: FeedRow, rank: number) => {
      const isFresh = row.approved_at >= now - FRESH_BADGE_SECONDS
      const card = formatPublicCard(row, env.MEDIA_PUBLIC_BASE, isFresh)
      card.impToken = await signImpToken(env, row.id, rank, now)
      card.liked = likedAmberIds.has(row.id)
      card.zoneSlugs = zoneMap.get(row.id) || []
      card.canEdit = Boolean(session && (isStaff || session.user.public_uid === row.author_uid))
      return card
    }
    const [hot, latest] = await Promise.all([
      Promise.all(hotRows.map((r, i) => hydrate(r, i))),
      Promise.all(latestRows.map((r, i) => hydrate(r, hotRows.length + i))),
    ])

    const res = json({ hot, latest })
    if (voter.isNew) {
      const secure = new URL(request.url).protocol === 'https:'
      res.headers.append('Set-Cookie', buildCookie(VOTER_COOKIE, voter.id, 180 * 86400, 'Lax', secure))
    }
    return res
  }

  // 1. GET /api/amber/feed (D1-backed paginated gallery + optional themed zone dual-track + 30s Edge Cache)
  if (pathname === '/api/amber/feed' && request.method === 'GET') {
    const sortParam = url.searchParams.get('sort') || 'hot'
    const sort =
      sortParam === 'latest' || sortParam === 'featured' || sortParam === 'all'
        ? sortParam
        : sortParam === 'all_time'
          ? 'featured'
          : 'hot'
    const periodParam = url.searchParams.get('period') || '7d'
    const period =
      periodParam === '30d' || periodParam === '365d' || periodParam === 'all'
        ? periodParam
        : '7d'
    const zoneSlug = (url.searchParams.get('zone') || '').trim().toLowerCase()
    const categoryParam = url.searchParams.get('category') || url.searchParams.get('tag') || ''
    const category = VALID_CATEGORIES.has(categoryParam) ? categoryParam : ''
    const hashtag = String(url.searchParams.get('hashtag') || '')
      .trim()
      .replace(/^#/, '')
      .slice(0, 24)
    const q = String(url.searchParams.get('q') || '')
      .trim()
      .replace(/[%_\\]/g, '')
      .slice(0, 60)
    const pageSize = Math.max(1, Math.min(36, Number(url.searchParams.get('limit')) || 12))
    const page = Math.max(1, Math.min(500, Math.floor(Number(url.searchParams.get('page')) || 1)))
    const offset = (page - 1) * pageSize
    const now = nowSeconds()

    const activeZone = zoneSlug ? await getActiveZoneBySlug(env, zoneSlug) : null
    if (zoneSlug && !activeZone) {
      throw new HttpError(404, '该专题分区不存在或未开放。', 'ZONE_NOT_FOUND')
    }

    // Public list caching via Cloudflare Cache API keyed by feed_gen (eliminates repeat D1 reads on traffic spikes)
    const cache =
      typeof caches !== 'undefined' ? (caches as unknown as { default?: Cache }).default : undefined
    const feedGen = cache && !q ? await getSystemGen(env, 'feed_gen') : '0'
    const cacheKey =
      cache && !q
        ? new Request(
            `${url.origin}/__cache/feed?v=${feedGen}&s=${sort}&p=${period}&z=${zoneSlug}&c=${category}&h=${encodeURIComponent(hashtag)}&pg=${page}&l=${pageSize}`,
            { method: 'GET' }
          )
        : null

    let rows: FeedRow[] = []
    let total = 0
    let totalPages = 1

    const cachedFeed = cacheKey && cache ? await cache.match(cacheKey) : undefined
    if (cachedFeed) {
      const payload = (await cachedFeed.json()) as {
        rows: FeedRow[]
        total: number
        totalPages: number
      }
      rows = payload.rows
      total = payload.total
      totalPages = payload.totalPages
    } else {
      const periodSeconds =
        period === '7d'
          ? 7 * 86400
          : period === '30d'
            ? 30 * 86400
            : period === '365d'
              ? 365 * 86400
              : null
      const minApprovedAt = sort === 'hot' && periodSeconds ? now - periodSeconds : 0

      const whereParts = ["a.status = 'approved'"]
      const whereBinds: Array<string | number> = []
      if (sort === 'featured') {
        whereParts.push('a.boost_factor >= 1.5')
      }
      if (minApprovedAt > 0) {
        whereBinds.push(minApprovedAt)
        whereParts.push(`a.approved_at >= ?${whereBinds.length}`)
      }
      if (category && !activeZone) {
        whereBinds.push(category)
        whereParts.push(`a.category = ?${whereBinds.length}`)
      }
      if (activeZone) {
        whereParts.push(buildZoneFilterClause(activeZone, whereBinds))
      }
      if (hashtag) {
        whereBinds.push(hashtag)
        whereParts.push(
          `EXISTS (SELECT 1 FROM amber_tags at WHERE at.amber_id = a.id AND LOWER(at.tag) = LOWER(?${whereBinds.length}))`
        )
      }
      if (q) {
        whereBinds.push(`%${q}%`)
        const p = `?${whereBinds.length}`
        whereParts.push(
          `(a.title LIKE ${p} OR a.caption LIKE ${p} OR a.bvid LIKE ${p} OR EXISTS (SELECT 1 FROM amber_tags at WHERE at.amber_id = a.id AND at.tag LIKE ${p}))`
        )
      }
      const whereSql = whereParts.join(' AND ')

      const countRow = await env.DB.prepare(`SELECT count(*) AS n FROM ambers a WHERE ${whereSql}`)
        .bind(...whereBinds)
        .first<{ n: number }>()
      total = countRow?.n ?? 0
      totalPages = Math.max(1, Math.ceil(total / pageSize))

      const baseOrderSql =
        sort === 'hot'
          ? period === '7d'
            ? 'a.hot_score DESC, a.like_count DESC, a.approved_at DESC'
            : 'a.like_count DESC, a.hot_score DESC, a.approved_at DESC'
          : sort === 'featured'
            ? 'a.boost_factor DESC, a.like_count DESC, a.approved_at DESC'
            : 'a.approved_at DESC'

      let listRes: D1Result<FeedRow>
      if (activeZone) {
        const zPinBindIdx = whereBinds.length + 1
        const limIdx = whereBinds.length + 2
        const offIdx = whereBinds.length + 3
        listRes = await env.DB.prepare(
          `SELECT a.id, a.title, a.category, a.caption, a.tags_json, a.bvid, a.bili_page, a.start_sec, a.end_sec,
                  a.public_gif_key, a.public_poster_key, a.gif_bytes, a.width, a.height,
                  a.like_count, a.comment_count, a.raw_impressions, a.hot_score, a.boost_factor, a.approved_at,
                  u.display_name AS author_name, u.public_uid AS author_uid, u.avatar_key AS author_avatar_key,
                  COALESCE((SELECT azp.is_pinned FROM amber_zones azp WHERE azp.zone_id = ?${zPinBindIdx} AND azp.amber_id = a.id AND azp.mode = 'include'), 0) AS zone_pinned
             FROM ambers a JOIN users u ON u.id = a.author_id
            WHERE ${whereSql}
            ORDER BY zone_pinned DESC, ${baseOrderSql} LIMIT ?${limIdx} OFFSET ?${offIdx}`
        )
          .bind(...whereBinds, activeZone.id, pageSize, offset)
          .all<FeedRow>()
      } else {
        const listBinds = [...whereBinds, pageSize, offset]
        listRes = await env.DB.prepare(
          `SELECT a.id, a.title, a.category, a.caption, a.tags_json, a.bvid, a.bili_page, a.start_sec, a.end_sec,
                  a.public_gif_key, a.public_poster_key, a.gif_bytes, a.width, a.height,
                  a.like_count, a.comment_count, a.raw_impressions, a.hot_score, a.boost_factor, a.approved_at,
                  u.display_name AS author_name, u.public_uid AS author_uid, u.avatar_key AS author_avatar_key,
                  0 AS zone_pinned
             FROM ambers a JOIN users u ON u.id = a.author_id
            WHERE ${whereSql}
            ORDER BY ${baseOrderSql} LIMIT ?${whereBinds.length + 1} OFFSET ?${whereBinds.length + 2}`
        )
          .bind(...listBinds)
          .all<FeedRow>()
      }
      rows = listRes.results

      if (cache && cacheKey) {
        const cacheResp = new Response(JSON.stringify({ rows, total, totalPages }), {
          headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=30' },
        })
        const p = cache.put(cacheKey, cacheResp)
        if (ctx?.waitUntil) ctx.waitUntil(p)
        else await p
      }
    }

    const session = await getAuthenticatedSession(request, env)
    const voter = getOrCreateVoterId(request)

    // Precompute voter hashes & impTokens in memory, then fetch liked state in 1 batched D1 query (eliminates N+1)
    const hashes = await Promise.all(
      rows.map((row) =>
        computeVoterHash(request, env, row.id, voter.id, session?.user.id ?? null)
      )
    )
    const likedAmberIds = new Set<string>()
    if (hashes.length > 0) {
      const ph = hashes.map((_, i) => `?${i + 1}`).join(', ')
      const likedRes = await env.DB.prepare(
        `SELECT amber_id FROM amber_likes WHERE voter_hash IN (${ph})`
      )
        .bind(...hashes)
        .all<{ amber_id: string }>()
      for (const r of likedRes.results) likedAmberIds.add(r.amber_id)
    }

    const isStaff = session?.user.role === 'admin' || session?.user.role === 'superadmin'
    const zoneMap = await resolveAmberZoneMemberships(
      env,
      rows.map((r) => r.id)
    )

    const items = await Promise.all(
      rows.map(async (row, idx) => {
        const isFresh = row.approved_at >= now - FRESH_BADGE_SECONDS
        const card = formatPublicCard(row, env.MEDIA_PUBLIC_BASE, isFresh)
        card.impToken = await signImpToken(env, row.id, offset + idx, now)
        card.liked = likedAmberIds.has(row.id)
        card.zoneSlugs = zoneMap.get(row.id) || []
        card.canEdit = Boolean(
          session && (isStaff || session.user.public_uid === row.author_uid)
        )
        return card
      })
    )

    const res = json({
      sort,
      period,
      zone: activeZone?.slug || null,
      category: category || null,
      hashtag: hashtag || null,
      q: q || null,
      tag: category || null,
      page,
      pageSize,
      total,
      totalPages,
      hasMore: page < totalPages,
      items,
    })
    if (voter.isNew) {
      const secure = new URL(request.url).protocol === 'https:'
      res.headers.append('Set-Cookie', buildCookie(VOTER_COOKIE, voter.id, 180 * 86400, 'Lax', secure))
    }
    return res
  }

  // 1a. GET /api/amber/tags (Indexed amber_tags lookup — eliminates json_each full-table scan)
  if (pathname === '/api/amber/tags' && request.method === 'GET') {
    const q = String(url.searchParams.get('q') || '')
      .trim()
      .replace(/^#/, '')
      .replace(/[%_\\]/g, '')
      .slice(0, 24)
    const limit = Math.max(1, Math.min(40, Math.floor(Number(url.searchParams.get('limit')) || 18)))
    const rows = q
      ? await env.DB.prepare(
          `SELECT t.tag AS tag, count(*) AS count, sum(a.like_count) AS likes
             FROM amber_tags t
             JOIN ambers a ON a.id = t.amber_id
            WHERE a.status = 'approved' AND t.tag LIKE ?1
            GROUP BY t.tag
            ORDER BY count DESC, likes DESC
            LIMIT ?2`
        )
          .bind(`%${q}%`, limit)
          .all<{ tag: string; count: number; likes: number }>()
      : await env.DB.prepare(
          `SELECT t.tag AS tag, count(*) AS count, sum(a.like_count) AS likes
             FROM amber_tags t
             JOIN ambers a ON a.id = t.amber_id
            WHERE a.status = 'approved'
            GROUP BY t.tag
            ORDER BY count DESC, likes DESC
            LIMIT ?1`
        )
          .bind(limit)
          .all<{ tag: string; count: number; likes: number }>()
    const res = json({ items: rows.results })
    res.headers.set('Cache-Control', 'public, max-age=60')
    return res
  }

  // 1a2. GET /api/amber/bili-meta?bvid=BV... (24h cached original Bilibili tid/tidV2/tname lookup for v1.0.2/v1.0.4 extensions & local-video BV linking)
  if (pathname === '/api/amber/bili-meta' && request.method === 'GET') {
    const bvid = (url.searchParams.get('bvid') || '').trim()
    if (!/^BV[0-9A-Za-z]{10}$/.test(bvid)) {
      throw new HttpError(400, 'BV 号格式无效。', 'BVID_INVALID')
    }
    const cache =
      typeof caches !== 'undefined' ? (caches as unknown as { default?: Cache }).default : undefined
    const cacheKey = new Request(`${url.origin}/__cache/bili-meta/v2/${bvid}`, { method: 'GET' })
    const cached = cache ? await cache.match(cacheKey) : undefined
    if (cached) return cached

    // Rate-limit cache misses with an isolated key so BV lookups never throttle likes on shared IPs
    if (env.VOTE_LIMITER) {
      const rl = await env.VOTE_LIMITER.limit({ key: `bili-meta:${clientIp(request)}` })
      if (!rl.success) throw new HttpError(429, '分区查询过于频繁，请稍后再试。', 'RATE_LIMITED')
    }

    const browserHeaders: Record<string, string> = {
      Accept: 'application/json, text/plain, */*',
      'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
      Referer: 'https://www.bilibili.com/',
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    }

    // Fetch a lightweight anonymous buvid3/buvid4 fingerprint cookie (cached in edge cache for 1h)
    // because Bilibili's edge WAF frequently returns HTTP 412 to datacenter IPs without buvid3.
    let biliCookie = ''
    try {
      const spiKey = new Request(`${url.origin}/__cache/bili-spi/v1`, { method: 'GET' })
      let spiRes = cache ? await cache.match(spiKey) : undefined
      if (!spiRes) {
        const fetched = await fetch('https://api.bilibili.com/x/frontend/finger/spi', {
          headers: browserHeaders,
          signal: AbortSignal.timeout(3000),
        })
        if (fetched.ok) {
          const spiJson = (await fetched.json()) as {
            code?: number
            data?: { b_3?: string; b_4?: string }
          }
          if (spiJson?.code === 0 && spiJson.data?.b_3) {
            spiRes = json({ b3: spiJson.data.b_3, b4: spiJson.data.b_4 || '' })
            spiRes.headers.set('Cache-Control', 'public, max-age=3600')
            if (cache) {
              const p = cache.put(spiKey, spiRes.clone())
              if (ctx?.waitUntil) ctx.waitUntil(p)
              else await p
            }
          }
        }
      }
      if (spiRes) {
        const spiData = (await spiRes.json()) as { b3?: string; b4?: string }
        if (spiData?.b3) {
          biliCookie = spiData.b4
            ? `buvid3=${spiData.b3}; buvid4=${spiData.b4}`
            : `buvid3=${spiData.b3}`
        }
      }
    } catch {}

    const reqHeaders = biliCookie ? { ...browserHeaders, Cookie: biliCookie } : browserHeaders

    let tid = 0
    let tname = ''
    let tidV2 = 0
    let tnameV2 = ''
    let definitiveNotFound = false

    const applyViewFields = (d?: {
      tid?: number
      tname?: string
      tid_v2?: number
      tname_v2?: string
    }) => {
      if (!d) return
      tid = Number(d.tid) || 0
      tname = String(d.tname || '').trim().slice(0, 24)
      tidV2 = Number(d.tid_v2) || 0
      tnameV2 = String(d.tname_v2 || '').trim().slice(0, 24)
    }

    const upstreamUrls = [
      `https://api.bilibili.com/x/web-interface/view?bvid=${encodeURIComponent(bvid)}`,
      `https://api.biliapi.net/x/web-interface/view?bvid=${encodeURIComponent(bvid)}`,
    ]

    for (const targetUrl of upstreamUrls) {
      if (tid || tidV2 || tname || tnameV2 || definitiveNotFound) break
      try {
        const upstream = await fetch(targetUrl, {
          headers: reqHeaders,
          signal: AbortSignal.timeout(4000),
        })
        if (upstream.ok) {
          const payload = (await upstream.json()) as {
            code?: number
            data?: { tid?: number; tname?: string; tid_v2?: number; tname_v2?: string }
          }
          if (payload?.code === 0 && payload.data) {
            applyViewFields(payload.data)
          } else if (payload?.code === -404 || payload?.code === 62002 || payload?.code === 62004) {
            definitiveNotFound = true
          }
        }
      } catch {}
    }

    // Fallback: if Bilibili blocked datacenter egress, check if we already have an approved amber for this BV in D1
    let knownCategory = ''
    if (!tid && !tidV2 && !tname && !tnameV2 && !definitiveNotFound) {
      try {
        const existing = await env.DB.prepare(
          `SELECT category FROM ambers WHERE bvid = ?1 AND status = 'approved' AND category != 'other' ORDER BY approved_at DESC LIMIT 1`
        )
          .bind(bvid)
          .first<{ category: string }>()
        if (existing?.category) knownCategory = existing.category
      } catch {}
    }

    const found = Boolean(tid || tidV2 || tname || tnameV2)
    const res = json({ bvid, tid, tname, tidV2, tnameV2, ...(knownCategory ? { category: knownCategory } : {}) })
    // Never cache transient upstream WAF/network misses so retries recover immediately
    if (found) {
      res.headers.set('Cache-Control', 'public, max-age=86400')
    } else if (definitiveNotFound) {
      res.headers.set('Cache-Control', 'public, max-age=300')
    } else {
      res.headers.set('Cache-Control', 'no-store')
    }
    if (cache && (found || definitiveNotFound)) {
      const p = cache.put(cacheKey, res.clone())
      if (ctx?.waitUntil) ctx.waitUntil(p)
      else await p
    }
    return res
  }

  // 1b. GET /api/amber/:id (Single approved amber for shareable ?amber=<id> deep-link modal)
  const singleMatch = /^\/api\/amber\/([a-zA-Z0-9_-]{8,32})$/.exec(pathname)
  if (singleMatch && request.method === 'GET') {
    const amberId = singleMatch[1]
    const row = await env.DB.prepare(
      `SELECT a.id, a.title, a.category, a.caption, a.tags_json, a.bvid, a.bili_page, a.start_sec, a.end_sec,
              a.public_gif_key, a.public_poster_key, a.gif_bytes, a.width, a.height,
              a.like_count, a.comment_count, a.raw_impressions, a.hot_score, a.boost_factor, a.approved_at,
              u.display_name AS author_name, u.public_uid AS author_uid, u.avatar_key AS author_avatar_key
         FROM ambers a JOIN users u ON u.id = a.author_id
        WHERE a.id = ?1 AND a.status = 'approved'`
    )
      .bind(amberId)
      .first<FeedRow>()
    if (!row) throw new HttpError(404, '作品不存在或尚未公开。', 'NOT_FOUND')
    const now = nowSeconds()
    const isFresh = row.approved_at >= now - FRESH_BADGE_SECONDS
    const card = formatPublicCard(row, env.MEDIA_PUBLIC_BASE, isFresh)
    const session = await getAuthenticatedSession(request, env)
    const voter = getOrCreateVoterId(request)
    const vHash = await computeVoterHash(request, env, row.id, voter.id, session?.user.id ?? null)
    const likedRow = await env.DB.prepare(
      'SELECT 1 AS hit FROM amber_likes WHERE amber_id = ?1 AND voter_hash = ?2'
    )
      .bind(row.id, vHash)
      .first<{ hit: number }>()
    const zMap = await resolveAmberZoneMemberships(env, [row.id])
    const isStaff = session?.user.role === 'admin' || session?.user.role === 'superadmin'
    card.liked = Boolean(likedRow?.hit)
    card.zoneSlugs = zMap.get(row.id) || []
    card.canEdit = Boolean(session && (isStaff || session.user.public_uid === row.author_uid))
    return json({ item: card })
  }

  // 2. POST /api/amber/impressions (Signed impToken + daily per-visitor dedupe, zero raw IP stored)
  if (pathname === '/api/amber/impressions' && request.method === 'POST') {
    const body = await readJson(request, 16 * 1024)
    const rawList = Array.isArray(body.impressions) ? body.impressions.slice(0, 24) : []
    if (!rawList.length) return new Response(null, { status: 204 })

    const now = nowSeconds()
    const dayBucket = Math.floor(now / 86400)
    const voter = getOrCreateVoterId(request)
    const visitorKey = `${clientIp(request)}:${voter.id}`

    const verifiedList: Array<{ amberId: string; dedupeHash: string; weight: number }> = []
    for (const token of rawList) {
      const verified = await verifyImpToken(env, String(token), now)
      if (!verified) continue
      const dedupeHash = await hmacHex(env.IMP_PEPPER, `${dayBucket}:${verified.amberId}:${visitorKey}`)
      const weight = Number((1 / Math.log2(verified.rank + 2)).toFixed(4))
      verifiedList.push({ amberId: verified.amberId, dedupeHash, weight })
    }
    if (!verifiedList.length) return new Response(null, { status: 204 })

    // Batched impression insert + conditional update (avoids serial D1 write locks)
    const insertResults = await env.DB.batch<{ amber_id: string }>(
      verifiedList.map((v) =>
        env.DB.prepare(
          `INSERT OR IGNORE INTO amber_impressions(amber_id, dedupe_hash, weight, day_bucket, created_at)
           VALUES(?1, ?2, ?3, ?4, ?5) RETURNING amber_id`
        ).bind(v.amberId, v.dedupeHash, v.weight, dayBucket, now)
      )
    )
    const updates: D1PreparedStatement[] = []
    for (let i = 0; i < verifiedList.length; i++) {
      if (insertResults[i]?.results?.length) {
        updates.push(
          env.DB.prepare(
            `UPDATE ambers
                SET raw_impressions = raw_impressions + 1,
                    weighted_impressions = weighted_impressions + ?1
              WHERE id = ?2 AND status = 'approved'`
          ).bind(verifiedList[i].weight, verifiedList[i].amberId)
        )
      }
    }
    if (updates.length) await env.DB.batch(updates)
    return new Response(null, { status: 204 })
  }

  // 3. POST /api/amber/upload (Authenticated + Turnstile + zero-decode GIF/WebP check + Dual R2 isolation)
  if (pathname === '/api/amber/upload' && request.method === 'POST') {
    const session = await getAuthenticatedSession(request, env)
    if (!session) throw new HttpError(401, '请先登录 AliceByte 账号后再投稿。', 'SESSION_REQUIRED')
    if (env.UPLOAD_LIMITER) {
      const rl = await env.UPLOAD_LIMITER.limit({ key: `upload:${session.user.id}` })
      if (!rl.success) throw new HttpError(429, '上传过于频繁，请稍后再试。', 'RATE_LIMITED')
    }
    const isSuper = session.user.role === 'superadmin'
    const dailyLimit = isSuper
      ? null
      : Math.max(0, Math.min(500, Number(session.user.daily_upload_limit ?? 10)))
    const usedToday = await getTodayUploadCount(env, session.user.id)
    if (dailyLimit !== null && usedToday >= dailyLimit) {
      throw new HttpError(
        429,
        dailyLimit === 0
          ? '你的账号当前投稿额度为 0，如需调整请联系管理员。'
          : `今日投稿额度已用完（${usedToday}/${dailyLimit}），次日 00:00 自动重置。`,
        'UPLOAD_QUOTA_EXCEEDED'
      )
    }
    const cl = Number(request.headers.get('content-length'))
    if (Number.isFinite(cl) && cl > 10 * 1024 * 1024) {
      throw new HttpError(413, '上传文件总大小超出限制。', 'UPLOAD_TOO_LARGE')
    }

    const form = await request.formData()
    await verifyTurnstile(request, env, form.get('turnstileToken'), 'upload')

    const title = String(form.get('title') || '').trim()
    if ([...title].length < 1 || [...title].length > 60) {
      throw new HttpError(400, '标题需为 1–60 个字符。', 'TITLE_INVALID')
    }

    const bvid = String(form.get('bvid') || '').trim()
    if (!/^BV[0-9A-Za-z]{10}$/.test(bvid)) {
      throw new HttpError(400, '投稿必须关联有效的 B 站 BV 号。', 'BVID_REQUIRED')
    }
    const biliPage = Math.max(1, Math.min(999, Math.floor(Number(form.get('biliPage')) || 1)))
    const startSec = Math.max(0, Number(form.get('startSec')) || 0)
    const endSec = Number(form.get('endSec')) || 0
    if (!(endSec > startSec)) {
      throw new HttpError(400, '起止时间范围无效。', 'TIME_RANGE_INVALID')
    }

    const presetRaw = String(form.get('preset') || 'amber')
    const preset = ['meme', 'amber', 'hd', 'custom'].includes(presetRaw) ? presetRaw : 'amber'

    const catRaw = String(form.get('category') || 'other').trim()
    const category = VALID_CATEGORIES.has(catRaw) ? catRaw : 'other'
    const requestedZoneSlugs = new Set<string>()
    const zoneSlugRaw = String(form.get('zoneSlug') || form.get('zone') || '')
      .trim()
      .toLowerCase()
    if (/^[a-z0-9-]{2,32}$/.test(zoneSlugRaw)) requestedZoneSlugs.add(zoneSlugRaw)
    try {
      const parsedZones = JSON.parse(String(form.get('zoneSlugs') || '[]'))
      if (Array.isArray(parsedZones)) {
        for (const s of parsedZones.slice(0, 6)) {
          const clean = String(s || '').trim().toLowerCase()
          if (/^[a-z0-9-]{2,32}$/.test(clean)) requestedZoneSlugs.add(clean)
        }
      }
    } catch {}
    const targetZones = (
      await Promise.all([...requestedZoneSlugs].map((s) => getActiveZoneBySlug(env, s)))
    ).filter((z): z is ZoneRow => Boolean(z))

    const caption = String(form.get('caption') || '')
      .trim()
      .replace(/[\u0000-\u001f\u007f]/g, '')
      .slice(0, 120)

    let tags: string[] = []
    try {
      const parsed = JSON.parse(String(form.get('tags') || '[]'))
      if (Array.isArray(parsed)) {
        tags = [
          ...new Set(
            parsed
              .map((t) =>
                String(t || '')
                  .trim()
                  .replace(/^#/, '')
                  .replace(/[\u0000-\u001f\u007f]/g, '')
              )
              .filter((t) => [...t].length >= 1 && [...t].length <= 16)
          ),
        ].slice(0, 3)
      }
    } catch {}

    const gifFile = form.get('gif') as unknown
    const posterFile = form.get('poster') as unknown
    if (
      !gifFile ||
      typeof gifFile === 'string' ||
      typeof (gifFile as Blob).arrayBuffer !== 'function' ||
      !posterFile ||
      typeof posterFile === 'string' ||
      typeof (posterFile as Blob).arrayBuffer !== 'function'
    ) {
      throw new HttpError(400, '缺少 GIF 或首帧 WebP 封面文件。', 'FILE_REQUIRED')
    }

    const [gifBytes, posterBytes] = await Promise.all([
      new Uint8Array(await (gifFile as Blob).arrayBuffer()),
      new Uint8Array(await (posterFile as Blob).arrayBuffer()),
    ])

    // Zero-pixel-decode binary safety checks (safe within 128 MiB Worker isolate)
    const gifInfo = validateGifBinary(gifBytes)
    const posterInfo = validatePosterBinary(posterBytes)

    // Unified atomic Shanghai-day upload quota reservation (eliminates UTC mismatch & TOCTOU)
    const now = nowSeconds()
    const shanghaiStart = shanghaiDayStartSeconds(now)
    const quotaKey = `upload-quota:${session.user.id}:${shanghaiStart}`
    let reservedQuota = false
    if (dailyLimit !== null) {
      if (dailyLimit <= 0) {
        throw new HttpError(
          429,
          '你的账号当前投稿额度为 0，如需调整请联系管理员。',
          'UPLOAD_QUOTA_EXCEEDED'
        )
      }
      const byteCap = Math.max(DAILY_BASE_MAX_BYTES, dailyLimit * 8 * 1024 * 1024)
      await env.DB.prepare(
        `INSERT INTO rate_buckets(key, count, bytes, expires_at)
         VALUES(?1, (SELECT count(*) FROM ambers WHERE author_id = ?2 AND created_at >= ?3), 0, ?4)
         ON CONFLICT(key) DO NOTHING`
      )
        .bind(quotaKey, session.user.id, shanghaiStart, shanghaiStart + 90000)
        .run()
      const slot = await env.DB.prepare(
        `UPDATE rate_buckets
            SET count = count + 1, bytes = bytes + ?2
          WHERE key = ?1 AND count < ?3 AND (bytes + ?2) <= ?4
         RETURNING count, bytes`
      )
        .bind(quotaKey, gifInfo.bytes, dailyLimit, byteCap)
        .first<{ count: number; bytes: number }>()
      if (!slot) {
        throw new HttpError(
          429,
          `今日投稿额度已用完（上限 ${dailyLimit} 份），次日 00:00 自动重置。`,
          'UPLOAD_QUOTA_EXCEEDED'
        )
      }
      reservedQuota = true
    }

    const amberId = crypto.randomUUID().replace(/-/g, '').slice(0, 16)
    // Universal moderation: every submission enters private staging pending review
    const autoApprove = false

    let stagingGifKey: string | null = null
    let stagingPosterKey: string | null = null
    let publicGifKey: string | null = null
    let publicPosterKey: string | null = null

    try {
      if (autoApprove) {
        publicGifKey = `amber/${amberId}-1.gif`
        publicPosterKey = `amber/${amberId}-1.${posterInfo.ext}`
        await Promise.all([
          env.PUBLIC_BUCKET.put(publicGifKey, gifBytes, {
            httpMetadata: {
              contentType: 'image/gif',
              cacheControl: 'public, max-age=31536000, immutable',
            },
          }),
          env.PUBLIC_BUCKET.put(publicPosterKey, posterBytes, {
            httpMetadata: {
              contentType: posterInfo.contentType,
              cacheControl: 'public, max-age=31536000, immutable',
            },
          }),
        ])
      } else {
        // Untrusted uploads go ONLY into private STAGING_BUCKET (no public domain)
        stagingGifKey = `pending/${session.user.id}/${amberId}.gif`
        stagingPosterKey = `pending/${session.user.id}/${amberId}.${posterInfo.ext}`
        await Promise.all([
          env.STAGING_BUCKET.put(stagingGifKey, gifBytes, {
            httpMetadata: { contentType: 'image/gif' },
          }),
          env.STAGING_BUCKET.put(stagingPosterKey, posterBytes, {
            httpMetadata: { contentType: posterInfo.contentType },
          }),
        ])
      }

      const initialScore = autoApprove
        ? computeHotScore({ likeCount: 0, weightedImpressions: 0, approvedAt: now, now })
        : 0

      const insertBatch: D1PreparedStatement[] = [
        env.DB.prepare(
          `INSERT INTO ambers(
            id, author_id, title, category, caption, tags_json, bvid, bili_page, start_sec, end_sec,
            storage_rev, staging_gif_key, staging_poster_key, public_gif_key, public_poster_key,
            gif_bytes, poster_bytes, width, height, frame_count, duration_ms, preset,
            status, created_at, approved_at, updated_at, hot_score
          ) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,1,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?22,?23,?24,?23,?25)`
        ).bind(
          amberId,
          session.user.id,
          title,
          category,
          caption,
          JSON.stringify(tags),
          bvid,
          biliPage,
          startSec,
          endSec,
          stagingGifKey,
          stagingPosterKey,
          publicGifKey,
          publicPosterKey,
          gifInfo.bytes,
          posterInfo.bytes,
          gifInfo.width,
          gifInfo.height,
          gifInfo.frameCount,
          gifInfo.durationMs,
          preset,
          autoApprove ? 'approved' : 'pending',
          now,
          autoApprove ? now : null,
          initialScore
        ),
      ]
      for (const t of tags) {
        insertBatch.push(
          env.DB.prepare('INSERT OR IGNORE INTO amber_tags(amber_id, tag) VALUES(?1, ?2)').bind(
            amberId,
            t
          )
        )
      }
      for (const tz of targetZones) {
        insertBatch.push(
          env.DB.prepare(
            `INSERT OR IGNORE INTO amber_zones(zone_id, amber_id, mode, is_pinned, added_by, created_at)
             VALUES(?1, ?2, 'include', 0, ?3, ?4)`
          ).bind(tz.id, amberId, session.user.id, now)
        )
      }
      await env.DB.batch(insertBatch)
    } catch (err) {
      // Rollback R2 writes and reserved quota slot if upload or D1 insert fails
      if (reservedQuota) {
        await env.DB.prepare(
          'UPDATE rate_buckets SET count = max(0, count - 1), bytes = max(0, bytes - ?2) WHERE key = ?1'
        )
          .bind(quotaKey, gifInfo.bytes)
          .run()
          .catch(() => {})
      }
      if (stagingGifKey) await env.STAGING_BUCKET.delete(stagingGifKey).catch(() => {})
      if (stagingPosterKey) await env.STAGING_BUCKET.delete(stagingPosterKey).catch(() => {})
      if (publicGifKey) await env.PUBLIC_BUCKET.delete(publicGifKey).catch(() => {})
      if (publicPosterKey) await env.PUBLIC_BUCKET.delete(publicPosterKey).catch(() => {})
      throw err
    }

    await recordAudit(env, session.user.id, 'amber.upload', 'amber', amberId, {
      status: autoApprove ? 'approved' : 'pending',
      bvid,
      bytes: gifInfo.bytes,
    })

    return json({ id: amberId, status: autoApprove ? 'approved' : 'pending' }, 201)
  }

  // 4. GET /api/amber/mine (Authenticated uploader's own items, including pending/rejected)
  if (pathname === '/api/amber/mine' && request.method === 'GET') {
    const session = await getAuthenticatedSession(request, env)
    if (!session) throw new HttpError(401, '请先登录。', 'SESSION_REQUIRED')
    const base = env.MEDIA_PUBLIC_BASE.replace(/\/+$/, '')
    const rows = await env.DB.prepare(
      `SELECT id, title, category, caption, tags_json, bvid, bili_page, start_sec, end_sec,
              gif_bytes, status, reject_reason, like_count, public_poster_key, public_gif_key,
              created_at, approved_at
         FROM ambers WHERE author_id = ?1 AND status != 'removed'
        ORDER BY created_at DESC LIMIT 60`
    )
      .bind(session.user.id)
      .all<{ id: string } & Record<string, unknown>>()
    const zMap = await resolveAmberZoneMemberships(
      env,
      rows.results.map((r) => r.id)
    )
    const items = rows.results.map((r) => ({
      ...r,
      zoneSlugs: zMap.get(r.id) || [],
      posterUrl: r.public_poster_key ? `${base}/${r.public_poster_key}` : null,
      gifUrl: r.public_gif_key ? `${base}/${r.public_gif_key}` : null,
    }))
    return json({ items })
  }

  // 5. POST /api/amber/:id/like (Frictionless guest OR logged-in toggle like)
  const likeMatch = /^\/api\/amber\/([a-zA-Z0-9_-]{8,32})\/like$/.exec(pathname)
  if (likeMatch && request.method === 'POST') {
    if (env.VOTE_LIMITER) {
      const rl = await env.VOTE_LIMITER.limit({ key: `vote:${clientIp(request)}` })
      if (!rl.success) throw new HttpError(429, '点赞操作太快，请稍后再试。', 'RATE_LIMITED')
    }
    const amberId = likeMatch[1]
    const target = await env.DB.prepare(
      `SELECT id FROM ambers WHERE id = ?1 AND status = 'approved'`
    )
      .bind(amberId)
      .first<{ id: string }>()
    if (!target) throw new HttpError(404, '作品不存在或未公开。', 'NOT_FOUND')

    const session = await getAuthenticatedSession(request, env)
    const voter = getOrCreateVoterId(request)
    const vHash = await computeVoterHash(
      request,
      env,
      amberId,
      voter.id,
      session?.user.id ?? null
    )

    const existing = await env.DB.prepare(
      'SELECT 1 AS hit FROM amber_likes WHERE amber_id = ?1 AND voter_hash = ?2'
    )
      .bind(amberId, vHash)
      .first<{ hit: number }>()

    let liked: boolean
    if (existing) {
      await env.DB.prepare('DELETE FROM amber_likes WHERE amber_id = ?1 AND voter_hash = ?2')
        .bind(amberId, vHash)
        .run()
      liked = false
    } else {
      await env.DB.prepare(
        'INSERT OR IGNORE INTO amber_likes(amber_id, voter_hash, user_id, created_at) VALUES(?1,?2,?3,?4)'
      )
        .bind(amberId, vHash, session?.user.id ?? null, nowSeconds())
        .run()
      liked = true
    }

    const updated = await env.DB.prepare('SELECT like_count FROM ambers WHERE id = ?1')
      .bind(amberId)
      .first<{ like_count: number }>()
    await refreshAmberHotScore(env, amberId)
    await bumpSystemGen(env, 'feed_gen')

    const res = json({ id: amberId, liked, likeCount: updated?.like_count ?? 0 })
    if (voter.isNew) {
      const secure = new URL(request.url).protocol === 'https:'
      res.headers.append('Set-Cookie', buildCookie(VOTER_COOKIE, voter.id, 180 * 86400, 'Lax', secure))
    }
    return res
  }

  // 5b. Threaded comments per Cyber Amber (2-level nesting, hot/time sort, likes, owner/staff pin)
  const commentsMatch = /^\/api\/amber\/([a-zA-Z0-9_-]{8,32})\/comments$/.exec(pathname)
  if (commentsMatch && request.method === 'GET') {
    const amberId = commentsMatch[1]
    const sort = url.searchParams.get('sort') === 'time' ? 'time' : 'hot'
    const page = Math.max(1, Math.min(200, Math.floor(Number(url.searchParams.get('page')) || 1)))
    const limit = Math.max(1, Math.min(50, Math.floor(Number(url.searchParams.get('limit')) || 20)))
    const offset = (page - 1) * limit
    const amber = await env.DB.prepare(
      `SELECT id, author_id FROM ambers WHERE id = ?1 AND status = 'approved'`
    )
      .bind(amberId)
      .first<{ id: string; author_id: string }>()
    if (!amber) throw new HttpError(404, '作品不存在或未公开。', 'NOT_FOUND')

    const session = await getAuthenticatedSession(request, env)
    const isStaff = session?.user.role === 'admin' || session?.user.role === 'superadmin'
    const canPinAny = Boolean(session && (session.user.id === amber.author_id || isStaff))
    const base = env.MEDIA_PUBLIC_BASE.replace(/\/+$/, '')

    const topOrder =
      sort === 'hot'
        ? 'c.is_pinned DESC, c.like_count DESC, c.created_at DESC'
        : 'c.is_pinned DESC, c.created_at DESC'

    type CommentRow = {
      id: string
      body: string
      root_id: string | null
      reply_to_id: string | null
      like_count: number
      is_pinned: number
      created_at: number
      author_id: string
      author_name: string
      author_uid: number
      author_avatar_key: string | null
      author_role: string
      reply_to_name: string | null
    }

    const [totalRow, topCountRow, topRes] = await Promise.all([
      env.DB.prepare(
        `SELECT count(*) AS n FROM amber_comments WHERE amber_id = ?1 AND status = 'visible'`
      )
        .bind(amberId)
        .first<{ n: number }>(),
      env.DB.prepare(
        `SELECT count(*) AS n FROM amber_comments WHERE amber_id = ?1 AND status = 'visible' AND root_id IS NULL`
      )
        .bind(amberId)
        .first<{ n: number }>(),
      env.DB.prepare(
        `SELECT c.id, c.body, c.root_id, c.reply_to_id, c.like_count, c.is_pinned, c.created_at, c.author_id,
                u.display_name AS author_name, u.public_uid AS author_uid,
                u.avatar_key AS author_avatar_key, u.role AS author_role,
                NULL AS reply_to_name
           FROM amber_comments c
           JOIN users u ON u.id = c.author_id
          WHERE c.amber_id = ?1 AND c.status = 'visible' AND c.root_id IS NULL
          ORDER BY ${topOrder}
          LIMIT ?2 OFFSET ?3`
      )
        .bind(amberId, limit, offset)
        .all<CommentRow>(),
    ])

    const topRows = topRes.results
    const topIds = topRows.map((r) => r.id)

    let replyRows: CommentRow[] = []
    if (topIds.length > 0) {
      const placeholders = topIds.map((_, i) => `?${i + 2}`).join(', ')
      const rRes = await env.DB.prepare(
        `SELECT c.id, c.body, c.root_id, c.reply_to_id, c.like_count, c.is_pinned, c.created_at, c.author_id,
                u.display_name AS author_name, u.public_uid AS author_uid,
                u.avatar_key AS author_avatar_key, u.role AS author_role,
                ru.display_name AS reply_to_name
           FROM amber_comments c
           JOIN users u ON u.id = c.author_id
           LEFT JOIN amber_comments rc ON rc.id = c.reply_to_id
           LEFT JOIN users ru ON ru.id = rc.author_id
          WHERE c.amber_id = ?1 AND c.status = 'visible' AND c.root_id IN (${placeholders})
          ORDER BY c.created_at ASC`
      )
        .bind(amberId, ...topIds)
        .all<CommentRow>()
      replyRows = rRes.results
    }

    const likedSet = new Set<string>()
    const allIds = [...topIds, ...replyRows.map((r) => r.id)]
    if (session && allIds.length > 0) {
      const ph = allIds.map((_, i) => `?${i + 2}`).join(', ')
      const lRes = await env.DB.prepare(
        `SELECT comment_id FROM comment_likes WHERE user_id = ?1 AND comment_id IN (${ph})`
      )
        .bind(session.user.id, ...allIds)
        .all<{ comment_id: string }>()
      for (const row of lRes.results) likedSet.add(row.comment_id)
    }

    const repliesByRoot = new Map<string, Array<Record<string, unknown>>>()
    for (const r of replyRows) {
      const key = r.root_id || ''
      const list = repliesByRoot.get(key) || []
      list.push({
        id: r.id,
        body: r.body,
        rootId: r.root_id,
        replyToId: r.reply_to_id,
        replyToName: r.reply_to_name,
        likeCount: r.like_count ?? 0,
        liked: likedSet.has(r.id),
        isPinned: false,
        canPin: false,
        createdAt: r.created_at,
        authorId: r.author_id,
        authorName: r.author_name,
        authorUid: r.author_uid,
        authorAvatarUrl: r.author_avatar_key ? `${base}/${r.author_avatar_key}` : null,
        authorRole: r.author_role,
        isAmberAuthor: r.author_id === amber.author_id,
        canDelete: Boolean(
          session && (session.user.id === r.author_id || session.user.id === amber.author_id || isStaff)
        ),
      })
      repliesByRoot.set(key, list)
    }

    const total = totalRow?.n ?? 0
    const topTotal = topCountRow?.n ?? 0
    const items = topRows.map((r) => ({
      id: r.id,
      body: r.body,
      rootId: null,
      replyToId: null,
      replyToName: null,
      likeCount: r.like_count ?? 0,
      liked: likedSet.has(r.id),
      isPinned: Boolean(r.is_pinned),
      canPin: canPinAny,
      createdAt: r.created_at,
      authorId: r.author_id,
      authorName: r.author_name,
      authorUid: r.author_uid,
      authorAvatarUrl: r.author_avatar_key ? `${base}/${r.author_avatar_key}` : null,
      authorRole: r.author_role,
      isAmberAuthor: r.author_id === amber.author_id,
      canDelete: Boolean(
        session && (session.user.id === r.author_id || session.user.id === amber.author_id || isStaff)
      ),
      replies: repliesByRoot.get(r.id) || [],
    }))
    return json({ items, total, topTotal, sort, page, hasMore: offset + topRows.length < topTotal })
  }

  if (commentsMatch && request.method === 'POST') {
    const session = await getAuthenticatedSession(request, env)
    if (!session) throw new HttpError(401, '请先登录后再发表评论。', 'SESSION_REQUIRED')
    if (env.VOTE_LIMITER) {
      const rl = await env.VOTE_LIMITER.limit({ key: `comment:${session.user.id}` })
      if (!rl.success) throw new HttpError(429, '评论太频繁了，请稍后再试。', 'RATE_LIMITED')
    }
    const amberId = commentsMatch[1]
    const amber = await env.DB.prepare(
      `SELECT id, author_id FROM ambers WHERE id = ?1 AND status = 'approved'`
    )
      .bind(amberId)
      .first<{ id: string; author_id: string }>()
    if (!amber) throw new HttpError(404, '作品不存在或未公开。', 'NOT_FOUND')

    const reqBody = await readJson(request, 8 * 1024)
    const text = String(reqBody.body || '')
      .trim()
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    const charLen = [...text].length
    if (charLen < 1 || charLen > 300) {
      throw new HttpError(400, '评论内容需为 1–300 个字符。', 'COMMENT_INVALID')
    }

    let rootId: string | null = null
    let replyToId: string | null = null
    let replyToName: string | null = null
    let parentAuthorId: string | null = null
    if (typeof reqBody.replyToId === 'string' && reqBody.replyToId.trim()) {
      const parent = await env.DB.prepare(
        `SELECT c.id, c.root_id, c.author_id, u.display_name AS author_name
           FROM amber_comments c JOIN users u ON u.id = c.author_id
          WHERE c.id = ?1 AND c.amber_id = ?2 AND c.status = 'visible'`
      )
        .bind(reqBody.replyToId.trim(), amberId)
        .first<{ id: string; root_id: string | null; author_id: string; author_name: string }>()
      if (parent) {
        rootId = parent.root_id || parent.id
        replyToId = parent.id
        replyToName = parent.author_name
        parentAuthorId = parent.author_id
      }
    }

    const commentId = crypto.randomUUID()
    const now = nowSeconds()
    const isStaff = session.user.role === 'admin' || session.user.role === 'superadmin'
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO amber_comments(id, amber_id, author_id, root_id, reply_to_id, body, status, created_at)
         VALUES(?1,?2,?3,?4,?5,?6,'visible',?7)`
      ).bind(commentId, amberId, session.user.id, rootId, replyToId, text, now),
      env.DB.prepare('UPDATE ambers SET comment_count = comment_count + 1 WHERE id = ?1').bind(
        amberId
      ),
    ])
    await recordAudit(env, session.user.id, 'comment.create', 'comment', commentId, { amberId })
    await refreshAmberHotScore(env, amberId, now)
    await bumpSystemGen(env, 'feed_gen')
    if (parentAuthorId) {
      await pushNotification(env, {
        userId: parentAuthorId,
        actorId: session.user.id,
        type: 'reply',
        amberId,
        commentId,
        preview: text,
      })
    }
    if (amber.author_id !== session.user.id && amber.author_id !== parentAuthorId) {
      await pushNotification(env, {
        userId: amber.author_id,
        actorId: session.user.id,
        type: 'comment',
        amberId,
        commentId,
        preview: text,
      })
    }

    const base = env.MEDIA_PUBLIC_BASE.replace(/\/+$/, '')
    return json(
      {
        comment: {
          id: commentId,
          body: text,
          rootId,
          replyToId,
          replyToName,
          likeCount: 0,
          liked: false,
          isPinned: false,
          canPin: Boolean(!rootId && (session.user.id === amber.author_id || isStaff)),
          createdAt: now,
          authorId: session.user.id,
          authorName: session.user.display_name,
          authorUid: session.user.public_uid,
          authorAvatarUrl: session.user.avatar_key ? `${base}/${session.user.avatar_key}` : null,
          authorRole: session.user.role,
          isAmberAuthor: session.user.id === amber.author_id,
          canDelete: true,
          replies: rootId ? undefined : [],
        },
      },
      201
    )
  }

  // 5c. POST /api/amber/:id/comments/:commentId/like (Toggle comment like)
  const commentLikeMatch =
    /^\/api\/amber\/([a-zA-Z0-9_-]{8,32})\/comments\/([a-zA-Z0-9-]+)\/like$/.exec(pathname)
  if (commentLikeMatch && request.method === 'POST') {
    const session = await getAuthenticatedSession(request, env)
    if (!session) throw new HttpError(401, '请先登录后再点赞评论。', 'SESSION_REQUIRED')
    if (env.VOTE_LIMITER) {
      const rl = await env.VOTE_LIMITER.limit({ key: `clike:${session.user.id}` })
      if (!rl.success) throw new HttpError(429, '操作太快，请稍后再试。', 'RATE_LIMITED')
    }
    const [, amberId, commentId] = commentLikeMatch
    const target = await env.DB.prepare(
      `SELECT id, like_count FROM amber_comments WHERE id = ?1 AND amber_id = ?2 AND status = 'visible'`
    )
      .bind(commentId, amberId)
      .first<{ id: string; like_count: number }>()
    if (!target) throw new HttpError(404, '评论不存在。', 'NOT_FOUND')

    const existing = await env.DB.prepare(
      'SELECT 1 AS hit FROM comment_likes WHERE comment_id = ?1 AND user_id = ?2'
    )
      .bind(commentId, session.user.id)
      .first<{ hit: number }>()

    let liked: boolean
    if (existing) {
      await env.DB.batch([
        env.DB.prepare('DELETE FROM comment_likes WHERE comment_id = ?1 AND user_id = ?2').bind(
          commentId,
          session.user.id
        ),
        env.DB.prepare(
          'UPDATE amber_comments SET like_count = max(0, like_count - 1) WHERE id = ?1'
        ).bind(commentId),
      ])
      liked = false
    } else {
      await env.DB.batch([
        env.DB.prepare(
          'INSERT OR IGNORE INTO comment_likes(comment_id, user_id, created_at) VALUES(?1,?2,?3)'
        ).bind(commentId, session.user.id, nowSeconds()),
        env.DB.prepare(
          'UPDATE amber_comments SET like_count = (SELECT count(*) FROM comment_likes WHERE comment_id = ?1) WHERE id = ?1'
        ).bind(commentId),
      ])
      liked = true
    }
    const updated = await env.DB.prepare('SELECT like_count FROM amber_comments WHERE id = ?1')
      .bind(commentId)
      .first<{ like_count: number }>()
    return json({ id: commentId, liked, likeCount: updated?.like_count ?? 0 })
  }

  // 5d. POST /api/amber/:id/comments/:commentId/pin (Amber owner or staff pins/unpins a top-level comment)
  const commentPinMatch =
    /^\/api\/amber\/([a-zA-Z0-9_-]{8,32})\/comments\/([a-zA-Z0-9-]+)\/pin$/.exec(pathname)
  if (commentPinMatch && request.method === 'POST') {
    const session = await getAuthenticatedSession(request, env)
    if (!session) throw new HttpError(401, '请先登录。', 'SESSION_REQUIRED')
    const [, amberId, commentId] = commentPinMatch
    const row = await env.DB.prepare(
      `SELECT c.id, c.author_id, c.root_id, c.is_pinned, c.body, a.author_id AS amber_author_id
         FROM amber_comments c JOIN ambers a ON a.id = c.amber_id
        WHERE c.id = ?1 AND c.amber_id = ?2 AND c.status = 'visible'`
    )
      .bind(commentId, amberId)
      .first<{
        id: string
        author_id: string
        root_id: string | null
        is_pinned: number
        body: string
        amber_author_id: string
      }>()
    if (!row) throw new HttpError(404, '评论不存在。', 'NOT_FOUND')
    const isStaff = session.user.role === 'admin' || session.user.role === 'superadmin'
    if (session.user.id !== row.amber_author_id && !isStaff) {
      throw new HttpError(403, '仅作品作者或管理员可置顶评论。', 'FORBIDDEN')
    }
    if (row.root_id) {
      throw new HttpError(400, '仅支持置顶主评论。', 'PIN_TOP_ONLY')
    }

    const nextPinned = row.is_pinned ? 0 : 1
    if (nextPinned === 1) {
      await env.DB.batch([
        env.DB.prepare('UPDATE amber_comments SET is_pinned = 0 WHERE amber_id = ?1 AND is_pinned = 1').bind(
          amberId
        ),
        env.DB.prepare('UPDATE amber_comments SET is_pinned = 1 WHERE id = ?1').bind(commentId),
      ])
      await pushNotification(env, {
        userId: row.author_id,
        actorId: session.user.id,
        type: 'pin',
        amberId,
        commentId,
        preview: row.body,
      })
    } else {
      await env.DB.prepare('UPDATE amber_comments SET is_pinned = 0 WHERE id = ?1')
        .bind(commentId)
        .run()
    }
    await recordAudit(env, session.user.id, nextPinned ? 'comment.pin' : 'comment.unpin', 'comment', commentId, {
      amberId,
    })
    return json({ id: commentId, isPinned: Boolean(nextPinned) })
  }

  const delCommentMatch = /^\/api\/amber\/([a-zA-Z0-9_-]{8,32})\/comments\/([a-zA-Z0-9-]+)$/.exec(
    pathname
  )
  if (delCommentMatch && request.method === 'DELETE') {
    const session = await getAuthenticatedSession(request, env)
    if (!session) throw new HttpError(401, '请先登录。', 'SESSION_REQUIRED')
    const [, amberId, commentId] = delCommentMatch
    const row = await env.DB.prepare(
      `SELECT c.id, c.author_id, c.root_id, c.status, a.author_id AS amber_author_id
         FROM amber_comments c JOIN ambers a ON a.id = c.amber_id
        WHERE c.id = ?1 AND c.amber_id = ?2`
    )
      .bind(commentId, amberId)
      .first<{
        id: string
        author_id: string
        root_id: string | null
        status: string
        amber_author_id: string
      }>()
    if (!row || row.status !== 'visible') throw new HttpError(404, '评论不存在。', 'NOT_FOUND')
    const isStaff = session.user.role === 'admin' || session.user.role === 'superadmin'
    if (session.user.id !== row.author_id && session.user.id !== row.amber_author_id && !isStaff) {
      throw new HttpError(403, '无权删除他人评论。', 'FORBIDDEN')
    }
    const childCountRow = !row.root_id
      ? await env.DB.prepare(
          `SELECT count(*) AS n FROM amber_comments WHERE root_id = ?1 AND status = 'visible'`
        )
          .bind(commentId)
          .first<{ n: number }>()
      : null
    const removedTotal = 1 + (childCountRow?.n ?? 0)
    await env.DB.batch([
      env.DB.prepare(
        `UPDATE amber_comments SET status = 'removed', is_pinned = 0 WHERE id = ?1 OR root_id = ?1`
      ).bind(commentId),
      env.DB.prepare(
        'UPDATE ambers SET comment_count = max(0, comment_count - ?1) WHERE id = ?2'
      ).bind(removedTotal, amberId),
    ])
    await recordAudit(env, session.user.id, 'comment.delete', 'comment', commentId, { amberId })
    await refreshAmberHotScore(env, amberId)
    await bumpSystemGen(env, 'feed_gen')
    return json({ ok: true, removedCount: removedTotal })
  }

  // 5e. Community #Tag Voting (rank-only by likes; owner/staff explicitly adopts up to 10 tags with replace)
  const MAX_AMBER_TAGS = 10
  const tagVotesMatch = /^\/api\/amber\/([a-zA-Z0-9_-]{8,32})\/tag-votes$/.exec(pathname)
  if (tagVotesMatch && request.method === 'GET') {
    const amberId = tagVotesMatch[1]
    const amber = await env.DB.prepare(
      `SELECT id, author_id, tags_json FROM ambers WHERE id = ?1 AND status = 'approved'`
    )
      .bind(amberId)
      .first<{ id: string; author_id: string; tags_json: string }>()
    if (!amber) throw new HttpError(404, '作品不存在或未公开。', 'NOT_FOUND')
    let activeTags: string[] = []
    try {
      const parsed = JSON.parse(amber.tags_json)
      if (Array.isArray(parsed)) activeTags = parsed
    } catch {}
    const session = await getAuthenticatedSession(request, env)
    const isStaff = session?.user.role === 'admin' || session?.user.role === 'superadmin'
    const canManage = Boolean(session && (session.user.id === amber.author_id || isStaff))
    const [voteRows, myRows] = await Promise.all([
      env.DB.prepare(
        `SELECT tag, count(*) AS votes FROM amber_tag_votes WHERE amber_id = ?1 GROUP BY tag ORDER BY votes DESC, tag ASC LIMIT 30`
      )
        .bind(amberId)
        .all<{ tag: string; votes: number }>(),
      session
        ? env.DB.prepare('SELECT tag FROM amber_tag_votes WHERE amber_id = ?1 AND user_id = ?2')
            .bind(amberId, session.user.id)
            .all<{ tag: string }>()
        : Promise.resolve({ results: [] as Array<{ tag: string }> }),
    ])
    const mySet = new Set(myRows.results.map((r) => r.tag))
    const activeSet = new Set(activeTags)
    const items = voteRows.results.map((r) => ({
      tag: r.tag,
      votes: r.votes,
      voted: mySet.has(r.tag),
      promoted: activeSet.has(r.tag),
    }))
    return json({ activeTags, items, maxTags: MAX_AMBER_TAGS, canManage })
  }

  if (tagVotesMatch && request.method === 'POST') {
    const session = await getAuthenticatedSession(request, env)
    if (!session) throw new HttpError(401, '请先登录后再为标签投票。', 'SESSION_REQUIRED')
    if (env.VOTE_LIMITER) {
      const rl = await env.VOTE_LIMITER.limit({ key: `tagvote:${session.user.id}` })
      if (!rl.success) throw new HttpError(429, '操作太频繁，请稍后再试。', 'RATE_LIMITED')
    }
    const amberId = tagVotesMatch[1]
    const amber = await env.DB.prepare(
      `SELECT id, tags_json FROM ambers WHERE id = ?1 AND status = 'approved'`
    )
      .bind(amberId)
      .first<{ id: string; tags_json: string }>()
    if (!amber) throw new HttpError(404, '作品不存在或未公开。', 'NOT_FOUND')

    const body = await readJson(request, 4 * 1024)
    const tag = String(body.tag || '')
      .trim()
      .replace(/^#+/, '')
      .replace(/[\s\u0000-\u001f\u007f]/g, '')
    const tagLen = [...tag].length
    if (tagLen < 1 || tagLen > 16) {
      throw new HttpError(400, '标签需为 1–16 个字符（不含空格）。', 'TAG_INVALID')
    }

    const existing = await env.DB.prepare(
      'SELECT 1 AS hit FROM amber_tag_votes WHERE amber_id = ?1 AND tag = ?2 AND user_id = ?3'
    )
      .bind(amberId, tag, session.user.id)
      .first<{ hit: number }>()

    let voted: boolean
    if (existing) {
      await env.DB.prepare(
        'DELETE FROM amber_tag_votes WHERE amber_id = ?1 AND tag = ?2 AND user_id = ?3'
      )
        .bind(amberId, tag, session.user.id)
        .run()
      voted = false
    } else {
      await env.DB.prepare(
        'INSERT OR IGNORE INTO amber_tag_votes(amber_id, tag, user_id, created_at) VALUES(?1,?2,?3,?4)'
      )
        .bind(amberId, tag, session.user.id, nowSeconds())
        .run()
      voted = true
    }

    const countRow = await env.DB.prepare(
      'SELECT count(*) AS n FROM amber_tag_votes WHERE amber_id = ?1 AND tag = ?2'
    )
      .bind(amberId, tag)
      .first<{ n: number }>()
    const votes = countRow?.n ?? 0

    let activeTags: string[] = []
    try {
      const parsed = JSON.parse(amber.tags_json)
      if (Array.isArray(parsed)) activeTags = parsed
    } catch {}

    return json({ ok: true, tag, votes, voted, promoted: activeTags.includes(tag), activeTags })
  }

  // 5f. POST /api/amber/:id/tag-votes/adopt (Owner or staff officially adopts/replaces/removes a tag; max 10)
  const tagAdoptMatch = /^\/api\/amber\/([a-zA-Z0-9_-]{8,32})\/tag-votes\/adopt$/.exec(pathname)
  if (tagAdoptMatch && request.method === 'POST') {
    const session = await getAuthenticatedSession(request, env)
    if (!session) throw new HttpError(401, '请先登录。', 'SESSION_REQUIRED')
    const amberId = tagAdoptMatch[1]
    const amber = await env.DB.prepare(
      `SELECT id, author_id, tags_json FROM ambers WHERE id = ?1 AND status = 'approved'`
    )
      .bind(amberId)
      .first<{ id: string; author_id: string; tags_json: string }>()
    if (!amber) throw new HttpError(404, '作品不存在或未公开。', 'NOT_FOUND')
    const isStaff = session.user.role === 'admin' || session.user.role === 'superadmin'
    if (session.user.id !== amber.author_id && !isStaff) {
      throw new HttpError(403, '仅作品作者或管理员可正式启用标签。', 'FORBIDDEN')
    }

    const body = await readJson(request, 4 * 1024)
    const tag = String(body.tag || '')
      .trim()
      .replace(/^#+/, '')
      .replace(/[\s\u0000-\u001f\u007f]/g, '')
    const tagLen = [...tag].length
    if (tagLen < 1 || tagLen > 16) {
      throw new HttpError(400, '标签需为 1–16 个字符（不含空格）。', 'TAG_INVALID')
    }
    const replaceTag = typeof body.replaceTag === 'string' ? body.replaceTag.trim().replace(/^#+/, '') : ''

    let activeTags: string[] = []
    try {
      const parsed = JSON.parse(amber.tags_json)
      if (Array.isArray(parsed)) activeTags = parsed
    } catch {}

    let promoted: boolean
    if (activeTags.includes(tag)) {
      activeTags = activeTags.filter((t) => t !== tag)
      promoted = false
    } else if (activeTags.length < MAX_AMBER_TAGS) {
      activeTags = [...activeTags, tag]
      promoted = true
    } else if (replaceTag && activeTags.includes(replaceTag)) {
      activeTags = activeTags.map((t) => (t === replaceTag ? tag : t))
      promoted = true
    } else {
      return json(
        {
          error: `标签最多 ${MAX_AMBER_TAGS} 个，请先选择要替换的旧标签。`,
          code: 'TAG_LIMIT_REPLACE_REQUIRED',
          activeTags,
          maxTags: MAX_AMBER_TAGS,
        },
        409
      )
    }

    await env.DB.prepare('UPDATE ambers SET tags_json = ?1, updated_at = ?2 WHERE id = ?3')
      .bind(JSON.stringify(activeTags), nowSeconds(), amberId)
      .run()
    await syncAmberTags(env, amberId, activeTags)
    await Promise.all([bumpSystemGen(env, 'feed_gen'), bumpSystemGen(env, 'zones_gen')])
    if (promoted) {
      await pushNotification(env, {
        userId: amber.author_id,
        actorId: session.user.id,
        type: 'tag_approved',
        amberId,
        preview: `#${tag}`,
      })
    }
    await recordAudit(env, session.user.id, promoted ? 'amber.tag_adopt' : 'amber.tag_remove', 'amber', amberId, {
      tag,
      replaceTag: replaceTag || undefined,
    })
    return json({ ok: true, tag, promoted, activeTags })
  }

  // 6. POST /api/amber/:id/report (Copyright / violation report)
  const reportMatch = /^\/api\/amber\/([a-zA-Z0-9_-]{8,32})\/report$/.exec(pathname)
  if (reportMatch && request.method === 'POST') {
    if (env.VOTE_LIMITER) {
      const rl = await env.VOTE_LIMITER.limit({ key: `report:${clientIp(request)}` })
      if (!rl.success) throw new HttpError(429, '提交过于频繁，请稍后再试。', 'RATE_LIMITED')
    }
    const amberId = reportMatch[1]
    const exists = await env.DB.prepare('SELECT id FROM ambers WHERE id = ?1')
      .bind(amberId)
      .first<{ id: string }>()
    if (!exists) throw new HttpError(404, '目标作品不存在。', 'NOT_FOUND')

    const body = await readJson(request)
    const reasonRaw = String(body.reason || 'other')
    const reason = ['copyright', 'nsfw', 'spam', 'other'].includes(reasonRaw) ? reasonRaw : 'other'
    const detail = String(body.detail || '').trim().slice(0, 500)
    const contact = String(body.contact || '').trim().slice(0, 120)
    const reporterHash = await hmacHex(env.VOTE_PEPPER, `report:${clientIp(request)}:${amberId}`)
    const reportId = crypto.randomUUID()

    await env.DB.prepare(
      `INSERT INTO amber_reports(id, amber_id, reason, detail, contact, reporter_hash, status, created_at)
       VALUES(?1,?2,?3,?4,?5,?6,'open',?7)`
    )
      .bind(reportId, amberId, reason, detail, contact, reporterHash, nowSeconds())
      .run()

    return json({ ok: true, id: reportId }, 201)
  }

  // 7a. PATCH /api/amber/:id (Author or staff edits title, category, caption, tags)
  const patchMatch = /^\/api\/amber\/([a-zA-Z0-9_-]{8,32})$/.exec(pathname)
  if (patchMatch && request.method === 'PATCH') {
    const session = await getAuthenticatedSession(request, env)
    if (!session) throw new HttpError(401, '请先登录。', 'SESSION_REQUIRED')
    const amberId = patchMatch[1]
    const existing = await env.DB.prepare(
      `SELECT id, author_id, title, category, caption, tags_json, status FROM ambers WHERE id = ?1`
    )
      .bind(amberId)
      .first<{
        id: string
        author_id: string
        title: string
        category: string
        caption: string
        tags_json: string
        status: string
      }>()
    if (!existing || existing.status === 'removed') {
      throw new HttpError(404, '作品不存在。', 'NOT_FOUND')
    }
    const isStaff = session.user.role === 'admin' || session.user.role === 'superadmin'
    if (existing.author_id !== session.user.id && !isStaff) {
      throw new HttpError(403, '无权编辑他人的作品。', 'FORBIDDEN')
    }
    const body = await readJson(request, 8 * 1024)
    const nextTitle =
      typeof body.title === 'string' ? body.title.trim() : existing.title
    if ([...nextTitle].length < 1 || [...nextTitle].length > 60) {
      throw new HttpError(400, '标题需为 1–60 个字符。', 'TITLE_INVALID')
    }
    const nextCategory =
      typeof body.category === 'string' && VALID_CATEGORIES.has(body.category.trim())
        ? body.category.trim()
        : existing.category || 'other'
    const nextCaption =
      typeof body.caption === 'string'
        ? body.caption
            .trim()
            .replace(/[\u0000-\u001f\u007f]/g, '')
            .slice(0, 120)
        : existing.caption || ''

    let nextTags: string[] = []
    if (Array.isArray(body.tags)) {
      nextTags = [
        ...new Set(
          body.tags
            .map((t) =>
              String(t || '')
                .trim()
                .replace(/^#+/, '')
                .replace(/[\s\u0000-\u001f\u007f]/g, '')
            )
            .filter((t) => [...t].length >= 1 && [...t].length <= 16)
        ),
      ].slice(0, 10)
    } else {
      try {
        const parsed = JSON.parse(existing.tags_json)
        if (Array.isArray(parsed)) nextTags = parsed
      } catch {}
    }

    const now = nowSeconds()
    await env.DB.prepare(
      `UPDATE ambers SET title = ?1, category = ?2, caption = ?3, tags_json = ?4, updated_at = ?5 WHERE id = ?6`
    )
      .bind(nextTitle, nextCategory, nextCaption, JSON.stringify(nextTags), now, amberId)
      .run()
    await syncAmberTags(env, amberId, nextTags)
    const nextZoneSlugs = await syncAmberZoneSlugs(
      env,
      amberId,
      body.zoneSlugs,
      nextTags,
      session.user
    )
    await Promise.all([bumpSystemGen(env, 'feed_gen'), bumpSystemGen(env, 'zones_gen')])
    await recordAudit(env, session.user.id, 'amber.edit', 'amber', amberId, {
      category: nextCategory,
      tagCount: nextTags.length,
      zoneSlugs: nextZoneSlugs,
    })
    return json({
      ok: true,
      item: {
        id: amberId,
        title: nextTitle,
        category: nextCategory,
        caption: nextCaption,
        tags: nextTags,
        zoneSlugs: nextZoneSlugs,
      },
    })
  }

  // 7. DELETE /api/amber/:id (Uploader deletes own upload & physically purges R2 objects)
  const delMatch = /^\/api\/amber\/([a-zA-Z0-9_-]{8,32})$/.exec(pathname)
  if (delMatch && request.method === 'DELETE') {
    const session = await getAuthenticatedSession(request, env)
    if (!session) throw new HttpError(401, '请先登录。', 'SESSION_REQUIRED')
    const amberId = delMatch[1]
    const row = await env.DB.prepare(
      'SELECT author_id, staging_gif_key, staging_poster_key, public_gif_key, public_poster_key FROM ambers WHERE id = ?1'
    )
      .bind(amberId)
      .first<{
        author_id: string
        staging_gif_key: string | null
        staging_poster_key: string | null
        public_gif_key: string | null
        public_poster_key: string | null
      }>()
    if (!row) throw new HttpError(404, '作品不存在。', 'NOT_FOUND')
    if (row.author_id !== session.user.id) {
      throw new HttpError(
        403,
        session.user.role === 'admin' || session.user.role === 'superadmin'
          ? '管理员下架他人作品请使用控制台「下架」（保留 30 天回收站与风控审计）。'
          : '无权删除他人的作品。',
        'FORBIDDEN'
      )
    }
    if (row.staging_gif_key) await env.STAGING_BUCKET.delete(row.staging_gif_key).catch(() => {})
    if (row.staging_poster_key) await env.STAGING_BUCKET.delete(row.staging_poster_key).catch(() => {})
    if (row.public_gif_key) await env.PUBLIC_BUCKET.delete(row.public_gif_key).catch(() => {})
    if (row.public_poster_key) await env.PUBLIC_BUCKET.delete(row.public_poster_key).catch(() => {})
    await purgeCdnUrls(env, [row.public_gif_key, row.public_poster_key])

    await env.DB.prepare(
      `UPDATE ambers SET status = 'removed', staging_gif_key = NULL, staging_poster_key = NULL,
          public_gif_key = NULL, public_poster_key = NULL, hot_score = 0, updated_at = ?1 WHERE id = ?2`
    )
      .bind(nowSeconds(), amberId)
      .run()
    await Promise.all([bumpSystemGen(env, 'feed_gen'), bumpSystemGen(env, 'zones_gen')])
    await recordAudit(env, session.user.id, 'amber.self_delete', 'amber', amberId)
    return json({ ok: true })
  }

  throw new HttpError(404, '接口不存在。', 'NOT_FOUND')
}

const VALID_BUG_CATEGORIES = new Set(['bug', 'slice', 'suggestion', 'other'])

export async function handleFeedbackRoute(request: Request, env: ApiEnv): Promise<Response> {
  if (request.method !== 'POST') {
    throw new HttpError(405, '方法不支持。', 'METHOD_NOT_ALLOWED')
  }
  if (env.VOTE_LIMITER) {
    const rl = await env.VOTE_LIMITER.limit({ key: `feedback:${clientIp(request)}` })
    if (!rl.success) throw new HttpError(429, '提交过于频繁，请稍后再试。', 'RATE_LIMITED')
  }
  const body = await readJson(request, 16 * 1024)
  const catRaw = String(body.category || 'bug').trim()
  const category = VALID_BUG_CATEGORIES.has(catRaw) ? catRaw : 'bug'
  const detail = String(body.detail || '')
    .trim()
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
  if ([...detail].length < 3 || [...detail].length > 600) {
    throw new HttpError(400, '请填写 3–600 字的反馈内容。', 'DETAIL_INVALID')
  }
  const contact = String(body.contact || '').trim().slice(0, 120)
  const pagePath = String(body.pagePath || '').trim().slice(0, 160)

  let diagnosticsJson = '{}'
  if (body.diagnostics && typeof body.diagnostics === 'object') {
    const safeDiag: Record<string, unknown> = {}
    const diagObj = body.diagnostics as Record<string, unknown>
    for (const key of [
      'ua',
      'lang',
      'crossOriginIsolated',
      'sharedArrayBuffer',
      'bridge',
      'viewport',
      'cores',
      'memoryGB',
    ]) {
      const val = diagObj[key]
      if (typeof val === 'boolean' || typeof val === 'number') safeDiag[key] = val
      else if (typeof val === 'string') safeDiag[key] = val.slice(0, 180)
    }
    if (Array.isArray(diagObj.recentErrors)) {
      safeDiag.recentErrors = diagObj.recentErrors
        .slice(0, 5)
        .map((e) => String(e ?? '').replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 220))
        .filter(Boolean)
    }
    diagnosticsJson = JSON.stringify(safeDiag)
  }

  const session = await getAuthenticatedSession(request, env)
  const id = crypto.randomUUID()
  const now = nowSeconds()
  await env.DB.prepare(
    `INSERT INTO bug_reports(id, category, detail, contact, page_path, diagnostics_json, reporter_user_id, status, created_at)
     VALUES(?1,?2,?3,?4,?5,?6,?7,'open',?8)`
  )
    .bind(id, category, detail, contact, pagePath, diagnosticsJson, session?.user.id ?? null, now)
    .run()
  await recordAudit(env, session?.user.id ?? null, 'feedback.create', 'bug_report', id, { category })
  return json({ ok: true, id }, 201)
}
