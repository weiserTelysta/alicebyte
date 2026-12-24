import { recordAudit } from './auth'
import { HttpError, json, nowSeconds, readJson } from './http'
import { bumpSystemGen, checkDestructiveCircuitBreaker, getSystemGen } from './mfa'
import { sendSecurityAlert } from './mail'
import type { ApiEnv, UserRecord } from './types'

const VALID_BASE_CATEGORIES = new Set([
  '',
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

export interface ZoneRow {
  id: string
  slug: string
  name_zh: string
  name_en: string
  name_ja: string
  tagline_zh: string
  tagline_en: string
  tagline_ja: string
  description_zh: string
  notice_zh: string
  base_category: string
  cover_key: string | null
  accent_hex: string
  match_tags_json: string
  sub_tags_json: string
  config_json: string
  sort_order: number
  is_featured: number
  status: 'draft' | 'active' | 'archived'
  current_rev: number
  created_by: string | null
  created_at: number
  updated_at: number
}

export function parseStringArray(raw: string | null | undefined, maxLen = 16, maxItems = 12): string[] {
  try {
    const parsed = JSON.parse(raw || '[]')
    if (!Array.isArray(parsed)) return []
    return [
      ...new Set(
        parsed
          .map((x) =>
            String(x ?? '')
              .trim()
              .replace(/^#+/, '')
              .replace(/[\s\u0000-\u001f\u007f]/g, '')
          )
          .filter((x) => [...x].length >= 1 && [...x].length <= maxLen)
      ),
    ].slice(0, maxItems)
  } catch {
    return []
  }
}

export function sanitizeTagList(input: unknown, maxLen = 16, maxItems = 12): string[] {
  const arr = Array.isArray(input)
    ? input
    : typeof input === 'string'
      ? input.split(/[\s,，、]+/)
      : []
  return [
    ...new Set(
      arr
        .map((x) =>
          String(x ?? '')
            .trim()
            .replace(/^#+/, '')
            .replace(/[\s\u0000-\u001f\u007f]/g, '')
        )
        .filter((x) => [...x].length >= 1 && [...x].length <= maxLen)
    ),
  ].slice(0, maxItems)
}

export function parseConfigJson(raw: string | null | undefined): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw || '{}')
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

function normalizeTagToken(raw: string | null | undefined): string {
  return String(raw ?? '')
    .trim()
    .replace(/^#+/, '')
    .replace(/[\s\u0000-\u001f\u007f]/g, '')
}

export function effectiveZoneMatchTags(row: Pick<ZoneRow, 'slug' | 'name_zh' | 'name_en' | 'name_ja' | 'match_tags_json'>): string[] {
  const explicit = parseStringArray(row.match_tags_json, 16, 16)
  const candidates = [
    ...explicit,
    normalizeTagToken(row.name_zh),
    normalizeTagToken(row.slug),
    normalizeTagToken(row.name_ja),
  ]
  const seen = new Set<string>()
  const out: string[] = []
  for (const c of candidates) {
    if ([...c].length < 1 || [...c].length > 16) continue
    const lower = c.toLowerCase()
    if (seen.has(lower)) continue
    seen.add(lower)
    out.push(lower)
  }
  return out
}

export function buildZoneFilterClause(zone: ZoneRow, binds: Array<string | number>): string {
  binds.push(zone.id)
  const zidParam = `?${binds.length}`
  const matchLower = effectiveZoneMatchTags(zone)
  if (!matchLower.length) {
    return `EXISTS (SELECT 1 FROM amber_zones az WHERE az.zone_id = ${zidParam} AND az.amber_id = a.id AND az.mode = 'include')`
  }
  const ph = matchLower
    .map((t) => {
      binds.push(t)
      return `?${binds.length}`
    })
    .join(', ')
  return `(EXISTS (SELECT 1 FROM amber_zones az WHERE az.zone_id = ${zidParam} AND az.amber_id = a.id AND az.mode = 'include') OR (EXISTS (SELECT 1 FROM amber_tags at WHERE at.amber_id = a.id AND LOWER(at.tag) IN (${ph})) AND NOT EXISTS (SELECT 1 FROM amber_zones ex WHERE ex.zone_id = ${zidParam} AND ex.amber_id = a.id AND ex.mode = 'exclude')))`
}

export function formatZonePublic(
  row: ZoneRow,
  mediaBase: string,
  amberCount = 0,
  fallbackPosterKey: string | null = null,
  discoveredSubTags: string[] = []
) {
  const base = mediaBase.replace(/\/+$/, '')
  const explicitMatch = parseStringArray(row.match_tags_json, 16, 16)
  const explicitSub = parseStringArray(row.sub_tags_json, 16, 12)
  const coverKey = row.cover_key || fallbackPosterKey
  return {
    id: row.id,
    slug: row.slug,
    nameZh: row.name_zh,
    nameEn: row.name_en || row.name_zh,
    nameJa: row.name_ja || row.name_zh,
    taglineZh: row.tagline_zh || '',
    taglineEn: row.tagline_en || row.tagline_zh || '',
    taglineJa: row.tagline_ja || row.tagline_zh || '',
    descriptionZh: row.description_zh || '',
    noticeZh: row.notice_zh || '',
    baseCategory: row.base_category || '',
    hasCustomCover: Boolean(row.cover_key),
    coverUrl: coverKey ? `${base}/${coverKey}` : null,
    accentHex: row.accent_hex || '',
    matchTags: explicitMatch,
    effectiveMatchTags: effectiveZoneMatchTags(row),
    subTags: explicitSub.length ? explicitSub : discoveredSubTags,
    explicitSubTags: explicitSub,
    config: parseConfigJson(row.config_json),
    sortOrder: row.sort_order,
    isFeatured: Boolean(row.is_featured),
    status: row.status,
    currentRev: row.current_rev,
    amberCount,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function zoneSnapshot(row: ZoneRow): Record<string, unknown> {
  return {
    slug: row.slug,
    name_zh: row.name_zh,
    name_en: row.name_en,
    name_ja: row.name_ja,
    tagline_zh: row.tagline_zh,
    tagline_en: row.tagline_en,
    tagline_ja: row.tagline_ja,
    description_zh: row.description_zh,
    notice_zh: row.notice_zh,
    base_category: row.base_category,
    cover_key: row.cover_key,
    accent_hex: row.accent_hex,
    match_tags_json: row.match_tags_json,
    sub_tags_json: row.sub_tags_json,
    config_json: row.config_json,
    sort_order: row.sort_order,
    is_featured: row.is_featured,
    status: row.status,
  }
}

export async function countZoneAmbers(env: ApiEnv, zone: ZoneRow): Promise<number> {
  const binds: Array<string | number> = []
  const clause = buildZoneFilterClause(zone, binds)
  const row = await env.DB.prepare(
    `SELECT count(*) AS n FROM ambers a WHERE a.status = 'approved' AND ${clause}`
  )
    .bind(...binds)
    .first<{ n: number }>()
  return row?.n ?? 0
}

export async function enrichZoneDisplay(
  env: ApiEnv,
  zone: ZoneRow,
  includeAutoSubTags = false
): Promise<{ count: number; fallbackPosterKey: string | null; discoveredSubTags: string[] }> {
  const countBinds: Array<string | number> = []
  const countClause = buildZoneFilterClause(zone, countBinds)
  const topBinds: Array<string | number> = []
  const topClause = buildZoneFilterClause(zone, topBinds)

  const [cntRow, topRow] = await Promise.all([
    env.DB.prepare(`SELECT count(*) AS n FROM ambers a WHERE a.status = 'approved' AND ${countClause}`)
      .bind(...countBinds)
      .first<{ n: number }>(),
    zone.cover_key
      ? Promise.resolve(null)
      : env.DB.prepare(
          `SELECT a.public_poster_key FROM ambers a
            WHERE a.status = 'approved' AND a.public_poster_key IS NOT NULL AND ${topClause}
            ORDER BY a.hot_score DESC, a.like_count DESC, a.approved_at DESC LIMIT 1`
        )
          .bind(...topBinds)
          .first<{ public_poster_key: string }>(),
  ])

  let discoveredSubTags: string[] = []
  const explicitSub = parseStringArray(zone.sub_tags_json, 16, 12)
  if (includeAutoSubTags && !explicitSub.length && (cntRow?.n ?? 0) > 0) {
    const tagBinds: Array<string | number> = []
    const tagClause = buildZoneFilterClause(zone, tagBinds)
    const tagRows = await env.DB.prepare(
      `SELECT t.tag AS tag, count(*) AS cnt
         FROM amber_tags t
         JOIN ambers a ON a.id = t.amber_id
        WHERE a.status = 'approved' AND ${tagClause}
        GROUP BY t.tag
        ORDER BY cnt DESC, sum(a.like_count) DESC
        LIMIT 14`
    )
      .bind(...tagBinds)
      .all<{ tag: string; cnt: number }>()
    const skip = new Set([
      ...effectiveZoneMatchTags(zone),
      ...VALID_BASE_CATEGORIES,
    ])
    discoveredSubTags = tagRows.results
      .map((r) => r.tag)
      .filter((t) => !skip.has(t.toLowerCase()))
      .slice(0, 8)
  }

  return {
    count: cntRow?.n ?? 0,
    fallbackPosterKey: topRow?.public_poster_key || null,
    discoveredSubTags,
  }
}

export async function resolveAmberZoneMemberships(
  env: ApiEnv,
  amberIds: string[]
): Promise<Map<string, string[]>> {
  const result = new Map<string, string[]>()
  if (!amberIds.length) return result
  for (const id of amberIds) result.set(id, [])

  const activeZonesRes = await env.DB.prepare(
    `SELECT * FROM zones WHERE status = 'active' ORDER BY sort_order ASC, created_at DESC LIMIT 50`
  ).all<ZoneRow>()
  const zones = activeZonesRes.results
  if (!zones.length) return result

  const ph = amberIds.map((_, i) => `?${i + 1}`).join(', ')
  const [azRes, atRes] = await Promise.all([
    env.DB.prepare(
      `SELECT zone_id, amber_id, mode FROM amber_zones WHERE amber_id IN (${ph})`
    )
      .bind(...amberIds)
      .all<{ zone_id: string; amber_id: string; mode: 'include' | 'exclude' }>(),
    env.DB.prepare(`SELECT amber_id, tag FROM amber_tags WHERE amber_id IN (${ph})`)
      .bind(...amberIds)
      .all<{ amber_id: string; tag: string }>(),
  ])

  const overrides = new Map<string, 'include' | 'exclude'>()
  for (const r of azRes.results) {
    overrides.set(`${r.zone_id}:${r.amber_id}`, r.mode)
  }
  const tagsByAmber = new Map<string, Set<string>>()
  for (const r of atRes.results) {
    let set = tagsByAmber.get(r.amber_id)
    if (!set) {
      set = new Set()
      tagsByAmber.set(r.amber_id, set)
    }
    set.add(r.tag.toLowerCase())
  }

  const zoneMatchers = zones.map((z) => ({
    zone: z,
    matchSet: new Set(effectiveZoneMatchTags(z)),
  }))

  for (const amberId of amberIds) {
    const aTags = tagsByAmber.get(amberId) || new Set<string>()
    const slugs: string[] = []
    for (const { zone, matchSet } of zoneMatchers) {
      const ov = overrides.get(`${zone.id}:${amberId}`)
      if (ov === 'include') {
        slugs.push(zone.slug)
      } else if (ov !== 'exclude') {
        for (const t of aTags) {
          if (matchSet.has(t)) {
            slugs.push(zone.slug)
            break
          }
        }
      }
    }
    result.set(amberId, slugs)
  }
  return result
}

export async function syncAmberZoneSlugs(
  env: ApiEnv,
  amberId: string,
  desiredSlugsRaw: unknown,
  amberTags: string[],
  actor: UserRecord
): Promise<string[]> {
  if (!Array.isArray(desiredSlugsRaw)) {
    const map = await resolveAmberZoneMemberships(env, [amberId])
    return map.get(amberId) || []
  }
  const desiredSet = new Set(
    desiredSlugsRaw
      .map((s) => String(s ?? '').trim().toLowerCase())
      .filter((s) => /^[a-z0-9-]{2,32}$/.test(s))
  )
  const isStaff = actor.role === 'admin' || actor.role === 'superadmin'
  const [zonesRes, curRes] = await Promise.all([
    env.DB.prepare(`SELECT * FROM zones WHERE status = 'active' LIMIT 50`).all<ZoneRow>(),
    env.DB.prepare(
      `SELECT az.zone_id, az.mode, az.is_pinned, u.role AS adder_role
         FROM amber_zones az
         LEFT JOIN users u ON u.id = az.added_by
        WHERE az.amber_id = ?1`
    )
      .bind(amberId)
      .all<{ zone_id: string; mode: 'include' | 'exclude'; is_pinned: number; adder_role: string | null }>(),
  ])

  const curByZone = new Map(curRes.results.map((r) => [r.zone_id, r]))
  const tagLowerSet = new Set(amberTags.map((t) => t.toLowerCase()))
  const stmts: D1PreparedStatement[] = []
  const now = nowSeconds()

  for (const z of zonesRes.results) {
    const want = desiredSet.has(z.slug)
    const cur = curByZone.get(z.id)
    const matchSet = new Set(effectiveZoneMatchTags(z))
    let autoMatched = false
    for (const t of tagLowerSet) {
      if (matchSet.has(t)) {
        autoMatched = true
        break
      }
    }
    const blockedByStaff =
      cur?.mode === 'exclude' && (cur.adder_role === 'admin' || cur.adder_role === 'superadmin')

    if (want) {
      if (!isStaff && blockedByStaff) continue
      stmts.push(
        env.DB.prepare(
          `INSERT INTO amber_zones(zone_id, amber_id, mode, is_pinned, added_by, created_at)
           VALUES(?1, ?2, 'include', ?3, ?4, ?5)
           ON CONFLICT(zone_id, amber_id) DO UPDATE SET mode = 'include', added_by = excluded.added_by`
        ).bind(z.id, amberId, cur?.mode === 'include' ? cur.is_pinned : 0, actor.id, now)
      )
    } else if (autoMatched) {
      stmts.push(
        env.DB.prepare(
          `INSERT INTO amber_zones(zone_id, amber_id, mode, is_pinned, added_by, created_at)
           VALUES(?1, ?2, 'exclude', 0, ?3, ?4)
           ON CONFLICT(zone_id, amber_id) DO UPDATE SET mode = 'exclude', is_pinned = 0, added_by = excluded.added_by`
        ).bind(z.id, amberId, actor.id, now)
      )
    } else if (cur) {
      stmts.push(
        env.DB.prepare('DELETE FROM amber_zones WHERE zone_id = ?1 AND amber_id = ?2').bind(
          z.id,
          amberId
        )
      )
    }
  }

  if (stmts.length) await env.DB.batch(stmts)
  const map = await resolveAmberZoneMemberships(env, [amberId])
  return map.get(amberId) || []
}

export async function getActiveZoneBySlug(env: ApiEnv, slug: string): Promise<ZoneRow | null> {
  const clean = slug.trim().toLowerCase()
  if (!/^[a-z0-9-]{2,32}$/.test(clean)) return null
  return env.DB.prepare("SELECT * FROM zones WHERE slug = ?1 AND status = 'active'")
    .bind(clean)
    .first<ZoneRow>()
}

function validateAccentHex(raw: unknown): string {
  const s = String(raw || '').trim()
  if (!s) return ''
  if (!/^#[0-9a-fA-F]{6}$/.test(s)) {
    throw new HttpError(400, '强调色需为 6 位十六进制色值，如 #566fe0。', 'ACCENT_INVALID')
  }
  return s.toLowerCase()
}

function cleanText(raw: unknown, maxLen: number): string {
  return String(raw ?? '')
    .trim()
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .slice(0, maxLen)
}

export async function handlePublicZoneRoutes(
  request: Request,
  env: ApiEnv,
  pathname: string,
  url: URL,
  ctx?: ExecutionContext
): Promise<Response> {
  if (pathname === '/api/zones' && request.method === 'GET') {
    const catParam = (url.searchParams.get('category') || '').trim()
    const category = VALID_BASE_CATEGORIES.has(catParam) ? catParam : ''
    const gen = await getSystemGen(env, 'zones_gen')
    const cache =
      typeof caches !== 'undefined' ? (caches as unknown as { default?: Cache }).default : undefined
    const cacheKey = new Request(
      `${url.origin}/api/zones?v=${gen}&cat=${encodeURIComponent(category)}`,
      { method: 'GET' }
    )
    const cached = cache ? await cache.match(cacheKey) : undefined
    if (cached) return cached

    const rows = await env.DB.prepare(
      `SELECT * FROM zones WHERE status = 'active' ORDER BY is_featured DESC, sort_order ASC, created_at DESC LIMIT 40`
    ).all<ZoneRow>()

    // When filtering by a Bilibili base category, prioritize linked zones first
    const ordered = category
      ? [
          ...rows.results.filter((z) => z.base_category === category),
          ...rows.results.filter((z) => z.base_category !== category && z.is_featured === 1),
        ]
      : rows.results

    const enriched = await Promise.all(ordered.map((z) => enrichZoneDisplay(env, z, false)))
    const items = ordered.map((z, i) => ({
      ...formatZonePublic(
        z,
        env.MEDIA_PUBLIC_BASE,
        enriched[i].count,
        enriched[i].fallbackPosterKey,
        enriched[i].discoveredSubTags
      ),
      linkedToCategory: Boolean(category && z.base_category === category),
    }))
    const res = json({ items })
    res.headers.set('Cache-Control', 'public, max-age=60')
    if (cache) {
      const p = cache.put(cacheKey, res.clone())
      if (ctx?.waitUntil) ctx.waitUntil(p)
      else await p
    }
    return res
  }

  const singleMatch = /^\/api\/zones\/([a-z0-9-]{2,32})$/i.exec(pathname)
  if (singleMatch && request.method === 'GET') {
    const slug = singleMatch[1].toLowerCase()
    const zone = await getActiveZoneBySlug(env, slug)
    if (!zone) throw new HttpError(404, '该专题分区不存在或未开放。', 'NOT_FOUND')
    const info = await enrichZoneDisplay(env, zone, true)
    const res = json({
      item: formatZonePublic(
        zone,
        env.MEDIA_PUBLIC_BASE,
        info.count,
        info.fallbackPosterKey,
        info.discoveredSubTags
      ),
    })
    res.headers.set('Cache-Control', 'public, max-age=30')
    return res
  }

  throw new HttpError(404, '专题接口不存在。', 'NOT_FOUND')
}

export async function handleConsoleZoneRoutes(
  request: Request,
  env: ApiEnv,
  subPath: string,
  admin: UserRecord,
  actorIsSuper: boolean,
  requireSudo: () => Promise<void>,
  ctx?: ExecutionContext
): Promise<Response> {
  // 1. GET /api/zones — list zones (admins see active zones for curation; superadmin sees all)
  if (subPath === '/api/zones' && request.method === 'GET') {
    const sql = actorIsSuper
      ? `SELECT * FROM zones ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'draft' THEN 1 ELSE 2 END, sort_order ASC, updated_at DESC LIMIT 100`
      : `SELECT * FROM zones WHERE status = 'active' ORDER BY sort_order ASC, updated_at DESC LIMIT 100`
    const rows = await env.DB.prepare(sql).all<ZoneRow>()
    const enriched = await Promise.all(rows.results.map((z) => enrichZoneDisplay(env, z, false)))
    const items = rows.results.map((z, i) =>
      formatZonePublic(z, env.MEDIA_PUBLIC_BASE, enriched[i].count, enriched[i].fallbackPosterKey)
    )
    return json({ items })
  }

  // 2. POST /api/zones — create new zone (requires superadmin sudo)
  if (subPath === '/api/zones' && request.method === 'POST') {
    await requireSudo()
    const body = await readJson(request, 16 * 1024)
    const slug = String(body.slug || '')
      .trim()
      .toLowerCase()
    if (!/^[a-z0-9][a-z0-9-]{0,30}[a-z0-9]$/.test(slug)) {
      throw new HttpError(400, '分区标识（slug）需为 2–32 位小写字母、数字或连字符。', 'SLUG_INVALID')
    }
    const nameZh = cleanText(body.nameZh, 24)
    if ([...nameZh].length < 1) throw new HttpError(400, '请填写专题中文名称。', 'NAME_REQUIRED')
    const nameEn = cleanText(body.nameEn || nameZh, 36)
    const nameJa = cleanText(body.nameJa || nameZh, 24)
    const taglineZh = cleanText(body.taglineZh, 80)
    const taglineEn = cleanText(body.taglineEn || taglineZh, 120)
    const taglineJa = cleanText(body.taglineJa || taglineZh, 80)
    const descriptionZh = cleanText(body.descriptionZh, 400)
    const noticeZh = cleanText(body.noticeZh, 240)
    const baseCategoryRaw = String(body.baseCategory || '').trim()
    const baseCategory = VALID_BASE_CATEGORIES.has(baseCategoryRaw) ? baseCategoryRaw : ''
    const accentHex = validateAccentHex(body.accentHex)
    const matchTags = sanitizeTagList(body.matchTags, 16, 16)
    const subTags = sanitizeTagList(body.subTags, 16, 12)
    const sortOrder = Math.max(0, Math.min(9999, Math.floor(Number(body.sortOrder) || 100)))
    const isFeatured = body.isFeatured === false ? 0 : 1
    const statusRaw = String(body.status || 'active')
    const status: 'draft' | 'active' | 'archived' =
      statusRaw === 'draft' || statusRaw === 'archived' ? statusRaw : 'active'
    const configObj =
      body.config && typeof body.config === 'object' && !Array.isArray(body.config) ? body.config : {}

    const dup = await env.DB.prepare('SELECT id FROM zones WHERE slug = ?1')
      .bind(slug)
      .first<{ id: string }>()
    if (dup) throw new HttpError(409, `专题标识 "${slug}" 已存在。`, 'SLUG_EXISTS')

    const id = crypto.randomUUID().replace(/-/g, '').slice(0, 16)
    const now = nowSeconds()
    const row: ZoneRow = {
      id,
      slug,
      name_zh: nameZh,
      name_en: nameEn,
      name_ja: nameJa,
      tagline_zh: taglineZh,
      tagline_en: taglineEn,
      tagline_ja: taglineJa,
      description_zh: descriptionZh,
      notice_zh: noticeZh,
      base_category: baseCategory,
      cover_key: null,
      accent_hex: accentHex,
      match_tags_json: JSON.stringify(matchTags),
      sub_tags_json: JSON.stringify(subTags),
      config_json: JSON.stringify(configObj),
      sort_order: sortOrder,
      is_featured: isFeatured,
      status,
      current_rev: 1,
      created_by: admin.id,
      created_at: now,
      updated_at: now,
    }

    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO zones(
          id, slug, name_zh, name_en, name_ja, tagline_zh, tagline_en, tagline_ja,
          description_zh, notice_zh, base_category, cover_key, accent_hex,
          match_tags_json, sub_tags_json, config_json, sort_order, is_featured,
          status, current_rev, created_by, created_at, updated_at
        ) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,NULL,?12,?13,?14,?15,?16,?17,?18,1,?19,?20,?20)`
      ).bind(
        row.id,
        row.slug,
        row.name_zh,
        row.name_en,
        row.name_ja,
        row.tagline_zh,
        row.tagline_en,
        row.tagline_ja,
        row.description_zh,
        row.notice_zh,
        row.base_category,
        row.accent_hex,
        row.match_tags_json,
        row.sub_tags_json,
        row.config_json,
        row.sort_order,
        row.is_featured,
        row.status,
        admin.id,
        now
      ),
      env.DB.prepare(
        `INSERT INTO config_revisions(id, entity_type, entity_id, rev_no, action, snapshot_json, prev_snapshot_json, summary, actor_id, restored_from_rev, created_at)
         VALUES(?1, 'zone', ?2, 1, 'create', ?3, NULL, ?4, ?5, NULL, ?6)`
      ).bind(
        crypto.randomUUID(),
        row.id,
        JSON.stringify(zoneSnapshot(row)),
        `创建专题「${nameZh}」(${slug})`,
        admin.id,
        now
      ),
    ])

    await Promise.all([
      bumpSystemGen(env, 'zones_gen'),
      bumpSystemGen(env, 'feed_gen'),
      recordAudit(env, admin.id, 'zone.create', 'zone', row.id, { slug, nameZh }),
    ])
    const cnt = await countZoneAmbers(env, row)
    return json({ ok: true, item: formatZonePublic(row, env.MEDIA_PUBLIC_BASE, cnt) }, 201)
  }

  // 3. PATCH /api/zones/:id — update zone + write immutable config_revision
  const patchMatch = /^\/api\/zones\/([a-zA-Z0-9_-]{8,32})$/.exec(subPath)
  if (patchMatch && request.method === 'PATCH') {
    await requireSudo()
    const zoneId = patchMatch[1]
    const existing = await env.DB.prepare('SELECT * FROM zones WHERE id = ?1')
      .bind(zoneId)
      .first<ZoneRow>()
    if (!existing) throw new HttpError(404, '专题分区不存在。', 'NOT_FOUND')

    const body = await readJson(request, 16 * 1024)
    const nextStatusRaw = typeof body.status === 'string' ? body.status : existing.status
    const nextStatus: 'draft' | 'active' | 'archived' =
      nextStatusRaw === 'draft' || nextStatusRaw === 'active' || nextStatusRaw === 'archived'
        ? nextStatusRaw
        : existing.status

    if (nextStatus === 'archived' && existing.status !== 'archived') {
      try {
        await checkDestructiveCircuitBreaker(env, admin.id, 'zone_archive', 3)
      } catch (err) {
        const alert = sendSecurityAlert(
          env,
          env.ADMIN_EMAIL,
          'AliceByte 安全熔断告警：专题归档操作超限',
          `超级管理员账号在 1 小时内连续归档超过 3 个专题分区，已自动触发熔断拦截。`
        )
        if (ctx?.waitUntil) ctx.waitUntil(alert)
        throw err
      }
    }

    const nextSlug =
      typeof body.slug === 'string' && body.slug.trim()
        ? body.slug.trim().toLowerCase()
        : existing.slug
    if (!/^[a-z0-9][a-z0-9-]{0,30}[a-z0-9]$/.test(nextSlug)) {
      throw new HttpError(400, '分区标识（slug）格式无效。', 'SLUG_INVALID')
    }
    if (nextSlug !== existing.slug) {
      const dup = await env.DB.prepare('SELECT id FROM zones WHERE slug = ?1 AND id != ?2')
        .bind(nextSlug, zoneId)
        .first<{ id: string }>()
      if (dup) throw new HttpError(409, `专题标识 "${nextSlug}" 已被占用。`, 'SLUG_EXISTS')
    }

    const nextNameZh = typeof body.nameZh === 'string' ? cleanText(body.nameZh, 24) : existing.name_zh
    if ([...nextNameZh].length < 1) throw new HttpError(400, '专题名称不能为空。', 'NAME_REQUIRED')
    const nextNameEn = typeof body.nameEn === 'string' ? cleanText(body.nameEn, 36) : existing.name_en
    const nextNameJa = typeof body.nameJa === 'string' ? cleanText(body.nameJa, 24) : existing.name_ja
    const nextTaglineZh =
      typeof body.taglineZh === 'string' ? cleanText(body.taglineZh, 80) : existing.tagline_zh
    const nextTaglineEn =
      typeof body.taglineEn === 'string' ? cleanText(body.taglineEn, 120) : existing.tagline_en
    const nextTaglineJa =
      typeof body.taglineJa === 'string' ? cleanText(body.taglineJa, 80) : existing.tagline_ja
    const nextDescZh =
      typeof body.descriptionZh === 'string' ? cleanText(body.descriptionZh, 400) : existing.description_zh
    const nextNoticeZh =
      typeof body.noticeZh === 'string' ? cleanText(body.noticeZh, 240) : existing.notice_zh
    const nextBaseCat =
      typeof body.baseCategory === 'string' && VALID_BASE_CATEGORIES.has(body.baseCategory.trim())
        ? body.baseCategory.trim()
        : existing.base_category
    const nextAccent =
      body.accentHex !== undefined ? validateAccentHex(body.accentHex) : existing.accent_hex
    const nextMatchTagsJson =
      body.matchTags !== undefined
        ? JSON.stringify(sanitizeTagList(body.matchTags, 16, 16))
        : existing.match_tags_json
    const nextSubTagsJson =
      body.subTags !== undefined
        ? JSON.stringify(sanitizeTagList(body.subTags, 16, 12))
        : existing.sub_tags_json
    const nextConfigJson =
      body.config && typeof body.config === 'object' && !Array.isArray(body.config)
        ? JSON.stringify(body.config)
        : existing.config_json
    const nextSortOrder =
      body.sortOrder !== undefined
        ? Math.max(0, Math.min(9999, Math.floor(Number(body.sortOrder) || 0)))
        : existing.sort_order
    const nextFeatured =
      typeof body.isFeatured === 'boolean' ? (body.isFeatured ? 1 : 0) : existing.is_featured

    const now = nowSeconds()
    const nextRev = (existing.current_rev || 1) + 1
    const updated: ZoneRow = {
      ...existing,
      slug: nextSlug,
      name_zh: nextNameZh,
      name_en: nextNameEn,
      name_ja: nextNameJa,
      tagline_zh: nextTaglineZh,
      tagline_en: nextTaglineEn,
      tagline_ja: nextTaglineJa,
      description_zh: nextDescZh,
      notice_zh: nextNoticeZh,
      base_category: nextBaseCat,
      accent_hex: nextAccent,
      match_tags_json: nextMatchTagsJson,
      sub_tags_json: nextSubTagsJson,
      config_json: nextConfigJson,
      sort_order: nextSortOrder,
      is_featured: nextFeatured,
      status: nextStatus,
      current_rev: nextRev,
      updated_at: now,
    }

    const action = nextStatus === 'archived' && existing.status !== 'archived' ? 'archive' : 'update'
    const summary =
      cleanText(body.summary, 120) ||
      (action === 'archive' ? `归档专题「${nextNameZh}」` : `更新专题「${nextNameZh}」(v${nextRev})`)

    await env.DB.batch([
      env.DB.prepare(
        `UPDATE zones
            SET slug = ?1, name_zh = ?2, name_en = ?3, name_ja = ?4,
                tagline_zh = ?5, tagline_en = ?6, tagline_ja = ?7,
                description_zh = ?8, notice_zh = ?9, base_category = ?10,
                accent_hex = ?11, match_tags_json = ?12, sub_tags_json = ?13,
                config_json = ?14, sort_order = ?15, is_featured = ?16,
                status = ?17, current_rev = ?18, updated_at = ?19
          WHERE id = ?20`
      ).bind(
        updated.slug,
        updated.name_zh,
        updated.name_en,
        updated.name_ja,
        updated.tagline_zh,
        updated.tagline_en,
        updated.tagline_ja,
        updated.description_zh,
        updated.notice_zh,
        updated.base_category,
        updated.accent_hex,
        updated.match_tags_json,
        updated.sub_tags_json,
        updated.config_json,
        updated.sort_order,
        updated.is_featured,
        updated.status,
        nextRev,
        now,
        zoneId
      ),
      env.DB.prepare(
        `INSERT INTO config_revisions(id, entity_type, entity_id, rev_no, action, snapshot_json, prev_snapshot_json, summary, actor_id, restored_from_rev, created_at)
         VALUES(?1, 'zone', ?2, ?3, ?4, ?5, ?6, ?7, ?8, NULL, ?9)`
      ).bind(
        crypto.randomUUID(),
        zoneId,
        nextRev,
        action,
        JSON.stringify(zoneSnapshot(updated)),
        JSON.stringify(zoneSnapshot(existing)),
        summary,
        admin.id,
        now
      ),
    ])

    await Promise.all([
      bumpSystemGen(env, 'zones_gen'),
      bumpSystemGen(env, 'feed_gen'),
      recordAudit(env, admin.id, `zone.${action}`, 'zone', zoneId, {
        slug: updated.slug,
        rev: nextRev,
      }),
    ])
    const cnt = await countZoneAmbers(env, updated)
    return json({ ok: true, item: formatZonePublic(updated, env.MEDIA_PUBLIC_BASE, cnt) })
  }

  // 4. POST /api/zones/:id/cover — upload zone card cover image
  const coverMatch = /^\/api\/zones\/([a-zA-Z0-9_-]{8,32})\/cover$/.exec(subPath)
  if (coverMatch && request.method === 'POST') {
    await requireSudo()
    const zoneId = coverMatch[1]
    const existing = await env.DB.prepare('SELECT * FROM zones WHERE id = ?1')
      .bind(zoneId)
      .first<ZoneRow>()
    if (!existing) throw new HttpError(404, '专题分区不存在。', 'NOT_FOUND')

    const form = await request.formData()
    const file = form.get('cover')
    if (!file || typeof file === 'string' || typeof (file as Blob).arrayBuffer !== 'function') {
      throw new HttpError(400, '请选择专题封面图片。', 'COVER_REQUIRED')
    }
    const bytes = new Uint8Array(await (file as Blob).arrayBuffer())
    if (bytes.byteLength < 16 || bytes.byteLength > 1024 * 1024) {
      throw new HttpError(400, '专题封面需在 1 MB 以内。', 'COVER_TOO_LARGE')
    }
    let ext: 'webp' | 'png' | 'jpg' | null = null
    let contentType = ''
    if (
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    ) {
      ext = 'webp'
      contentType = 'image/webp'
    } else if (
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47
    ) {
      ext = 'png'
      contentType = 'image/png'
    } else if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      ext = 'jpg'
      contentType = 'image/jpeg'
    }
    if (!ext) throw new HttpError(400, '仅支持 WebP / PNG / JPG 封面图。', 'COVER_INVALID')

    const now = nowSeconds()
    const newKey = `zone/${zoneId}-${now}.${ext}`
    await env.PUBLIC_BUCKET.put(newKey, bytes, {
      httpMetadata: {
        contentType,
        cacheControl: 'public, max-age=31536000, immutable',
      },
    })
    const nextRev = (existing.current_rev || 1) + 1
    const updated: ZoneRow = { ...existing, cover_key: newKey, current_rev: nextRev, updated_at: now }
    await env.DB.batch([
      env.DB.prepare(
        'UPDATE zones SET cover_key = ?1, current_rev = ?2, updated_at = ?3 WHERE id = ?4'
      ).bind(newKey, nextRev, now, zoneId),
      env.DB.prepare(
        `INSERT INTO config_revisions(id, entity_type, entity_id, rev_no, action, snapshot_json, prev_snapshot_json, summary, actor_id, restored_from_rev, created_at)
         VALUES(?1, 'zone', ?2, ?3, 'update', ?4, ?5, ?6, ?7, NULL, ?8)`
      ).bind(
        crypto.randomUUID(),
        zoneId,
        nextRev,
        JSON.stringify(zoneSnapshot(updated)),
        JSON.stringify(zoneSnapshot(existing)),
        `更换专题「${existing.name_zh}」封面`,
        admin.id,
        now
      ),
    ])
    await bumpSystemGen(env, 'zones_gen')
    await recordAudit(env, admin.id, 'zone.cover', 'zone', zoneId, { newKey, rev: nextRev })
    const cnt = await countZoneAmbers(env, updated)
    return json({ ok: true, item: formatZonePublic(updated, env.MEDIA_PUBLIC_BASE, cnt) })
  }

  // 5. GET /api/zones/:id/revisions — immutable version history (superadmin only)
  const revMatch = /^\/api\/zones\/([a-zA-Z0-9_-]{8,32})\/revisions$/.exec(subPath)
  if (revMatch && request.method === 'GET') {
    if (!actorIsSuper) {
      throw new HttpError(403, '仅超级管理员可查看专题版本历史。', 'SUPERADMIN_REQUIRED')
    }
    const zoneId = revMatch[1]
    const rows = await env.DB.prepare(
      `SELECT r.id, r.rev_no, r.action, r.snapshot_json, r.prev_snapshot_json, r.summary,
              r.restored_from_rev, r.created_at,
              u.display_name AS actor_name, u.public_uid AS actor_uid
         FROM config_revisions r
         LEFT JOIN users u ON u.id = r.actor_id
        WHERE r.entity_type = 'zone' AND r.entity_id = ?1
        ORDER BY r.rev_no DESC
        LIMIT 40`
    )
      .bind(zoneId)
      .all()
    return json({ items: rows.results })
  }

  // 6. POST /api/zones/:id/rollback — atomic 1-click rollback to any historical revision
  const rbMatch = /^\/api\/zones\/([a-zA-Z0-9_-]{8,32})\/rollback$/.exec(subPath)
  if (rbMatch && request.method === 'POST') {
    await requireSudo()
    const zoneId = rbMatch[1]
    const body = await readJson(request)
    const targetRev = Math.floor(Number(body.targetRev) || 0)
    if (targetRev < 1) throw new HttpError(400, '请指定有效的目标版本号。', 'REV_INVALID')

    const existing = await env.DB.prepare('SELECT * FROM zones WHERE id = ?1')
      .bind(zoneId)
      .first<ZoneRow>()
    if (!existing) throw new HttpError(404, '专题分区不存在。', 'NOT_FOUND')

    const revRow = await env.DB.prepare(
      `SELECT rev_no, snapshot_json FROM config_revisions
        WHERE entity_type = 'zone' AND entity_id = ?1 AND rev_no = ?2`
    )
      .bind(zoneId, targetRev)
      .first<{ rev_no: number; snapshot_json: string }>()
    if (!revRow) throw new HttpError(404, `未找到版本 v${targetRev} 快照。`, 'REV_NOT_FOUND')

    let snap: Record<string, unknown>
    try {
      snap = JSON.parse(revRow.snapshot_json)
    } catch {
      throw new HttpError(500, '历史快照数据损坏。', 'SNAPSHOT_CORRUPT')
    }

    const restoredSlug = String(snap.slug || existing.slug).toLowerCase()
    if (restoredSlug !== existing.slug) {
      const dup = await env.DB.prepare('SELECT id FROM zones WHERE slug = ?1 AND id != ?2')
        .bind(restoredSlug, zoneId)
        .first<{ id: string }>()
      if (dup) {
        throw new HttpError(409, `目标版本中的标识 "${restoredSlug}" 已被其他专题占用。`, 'SLUG_EXISTS')
      }
    }

    const now = nowSeconds()
    const nextRev = (existing.current_rev || 1) + 1
    const restored: ZoneRow = {
      ...existing,
      slug: restoredSlug,
      name_zh: String(snap.name_zh || existing.name_zh),
      name_en: String(snap.name_en ?? ''),
      name_ja: String(snap.name_ja ?? ''),
      tagline_zh: String(snap.tagline_zh ?? ''),
      tagline_en: String(snap.tagline_en ?? ''),
      tagline_ja: String(snap.tagline_ja ?? ''),
      description_zh: String(snap.description_zh ?? ''),
      notice_zh: String(snap.notice_zh ?? ''),
      base_category: String(snap.base_category ?? ''),
      cover_key: typeof snap.cover_key === 'string' ? snap.cover_key : null,
      accent_hex: String(snap.accent_hex ?? ''),
      match_tags_json: String(snap.match_tags_json || '[]'),
      sub_tags_json: String(snap.sub_tags_json || '[]'),
      config_json: String(snap.config_json || '{}'),
      sort_order: Number(snap.sort_order ?? 100),
      is_featured: Number(snap.is_featured ?? 1),
      status:
        snap.status === 'draft' || snap.status === 'archived' || snap.status === 'active'
          ? snap.status
          : 'active',
      current_rev: nextRev,
      updated_at: now,
    }

    await env.DB.batch([
      env.DB.prepare(
        `UPDATE zones
            SET slug = ?1, name_zh = ?2, name_en = ?3, name_ja = ?4,
                tagline_zh = ?5, tagline_en = ?6, tagline_ja = ?7,
                description_zh = ?8, notice_zh = ?9, base_category = ?10,
                cover_key = ?11, accent_hex = ?12, match_tags_json = ?13,
                sub_tags_json = ?14, config_json = ?15, sort_order = ?16,
                is_featured = ?17, status = ?18, current_rev = ?19, updated_at = ?20
          WHERE id = ?21`
      ).bind(
        restored.slug,
        restored.name_zh,
        restored.name_en,
        restored.name_ja,
        restored.tagline_zh,
        restored.tagline_en,
        restored.tagline_ja,
        restored.description_zh,
        restored.notice_zh,
        restored.base_category,
        restored.cover_key,
        restored.accent_hex,
        restored.match_tags_json,
        restored.sub_tags_json,
        restored.config_json,
        restored.sort_order,
        restored.is_featured,
        restored.status,
        nextRev,
        now,
        zoneId
      ),
      env.DB.prepare(
        `INSERT INTO config_revisions(id, entity_type, entity_id, rev_no, action, snapshot_json, prev_snapshot_json, summary, actor_id, restored_from_rev, created_at)
         VALUES(?1, 'zone', ?2, ?3, 'rollback', ?4, ?5, ?6, ?7, ?8, ?9)`
      ).bind(
        crypto.randomUUID(),
        zoneId,
        nextRev,
        JSON.stringify(zoneSnapshot(restored)),
        JSON.stringify(zoneSnapshot(existing)),
        `回滚至版本 v${targetRev}`,
        admin.id,
        targetRev,
        now
      ),
    ])

    await Promise.all([
      bumpSystemGen(env, 'zones_gen'),
      bumpSystemGen(env, 'feed_gen'),
      recordAudit(env, admin.id, 'zone.rollback', 'zone', zoneId, {
        fromRev: existing.current_rev,
        restoredFromRev: targetRev,
        newRev: nextRev,
      }),
    ])
    const cnt = await countZoneAmbers(env, restored)
    return json({ ok: true, item: formatZonePublic(restored, env.MEDIA_PUBLIC_BASE, cnt) })
  }

  // 7. POST /api/zones/:id/ambers — staff (admin or superadmin) manually include / exclude / pin an amber in a zone
  const zoneAmberPost = /^\/api\/zones\/([a-zA-Z0-9_-]{8,32})\/ambers$/.exec(subPath)
  if (zoneAmberPost && request.method === 'POST') {
    const zoneId = zoneAmberPost[1]
    const body = await readJson(request)
    const amberId = String(body.amberId || '').trim()
    if (!/^[a-zA-Z0-9_-]{8,32}$/.test(amberId)) {
      throw new HttpError(400, '作品 ID 无效。', 'AMBER_ID_INVALID')
    }
    const mode = body.mode === 'exclude' ? 'exclude' : 'include'
    const isPinned = mode === 'include' && body.isPinned === true ? 1 : 0
    const [z, a] = await Promise.all([
      env.DB.prepare('SELECT id FROM zones WHERE id = ?1').bind(zoneId).first<{ id: string }>(),
      env.DB.prepare('SELECT id FROM ambers WHERE id = ?1').bind(amberId).first<{ id: string }>(),
    ])
    if (!z) throw new HttpError(404, '专题分区不存在。', 'NOT_FOUND')
    if (!a) throw new HttpError(404, '作品不存在。', 'NOT_FOUND')

    const now = nowSeconds()
    await env.DB.prepare(
      `INSERT INTO amber_zones(zone_id, amber_id, mode, is_pinned, added_by, created_at)
       VALUES(?1, ?2, ?3, ?4, ?5, ?6)
       ON CONFLICT(zone_id, amber_id) DO UPDATE SET mode = excluded.mode, is_pinned = excluded.is_pinned, added_by = excluded.added_by`
    )
      .bind(zoneId, amberId, mode, isPinned, admin.id, now)
      .run()

    await Promise.all([
      bumpSystemGen(env, 'zones_gen'),
      bumpSystemGen(env, 'feed_gen'),
      recordAudit(env, admin.id, 'zone.amber_bind', 'zone', zoneId, { amberId, mode, isPinned }),
    ])
    return json({ ok: true, zoneId, amberId, mode, isPinned: Boolean(isPinned) })
  }

  // 8. DELETE /api/zones/:id/ambers/:amberId — staff clear manual override
  const zoneAmberDel = /^\/api\/zones\/([a-zA-Z0-9_-]{8,32})\/ambers\/([a-zA-Z0-9_-]{8,32})$/.exec(
    subPath
  )
  if (zoneAmberDel && request.method === 'DELETE') {
    const [, zoneId, amberId] = zoneAmberDel
    await env.DB.prepare('DELETE FROM amber_zones WHERE zone_id = ?1 AND amber_id = ?2')
      .bind(zoneId, amberId)
      .run()
    await Promise.all([
      bumpSystemGen(env, 'zones_gen'),
      bumpSystemGen(env, 'feed_gen'),
      recordAudit(env, admin.id, 'zone.amber_unbind', 'zone', zoneId, { amberId }),
    ])
    return json({ ok: true })
  }

  throw new HttpError(404, '专题控制台接口不存在。', 'NOT_FOUND')
}
