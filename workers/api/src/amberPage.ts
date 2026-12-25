import { getSystemGen } from './mfa'
import type { ApiEnv } from './types'
import { buildZoneFilterClause, getActiveZoneBySlug, parseStringArray } from './zones'

const CATEGORY_LABELS: Record<string, string> = {
  anime: '番剧',
  douga: '动画',
  game: '游戏',
  kichiku: '鬼畜',
  dance: '舞蹈',
  film: '影视',
  music: '音乐',
  ent: '娱乐',
  tech: '科技',
  knowledge: '知识',
  food: '美食',
  pet: '动物圈',
  sports: '运动',
  life: '生活',
  fashion: '时尚',
  car: '汽车',
  other: '其他',
}

function escHtml(str: string): string {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function fmtBytes(b: number): string {
  return b >= 1048576 ? `${(b / 1048576).toFixed(2)} MB` : `${Math.round((b || 0) / 1024)} KB`
}

function fmtSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0))
  const m = Math.floor(s / 60)
  const r = s % 60
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
}

export async function pingIndexNow(env: ApiEnv, urls: string[]): Promise<boolean> {
  const key = env.INDEXNOW_KEY?.trim()
  if (!key || !urls.length) return false
  const siteOrigin = env.SITE_ORIGIN.replace(/\/+$/, '')
  let host = 'alicebyte.com'
  try {
    host = new URL(siteOrigin).host
  } catch {}
  try {
    const res = await fetch('https://api.indexnow.org/indexnow', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({
        host,
        key,
        keyLocation: `${siteOrigin}/${key}.txt`,
        urlList: urls.slice(0, 100),
      }),
    })
    return res.ok || res.status === 202
  } catch {
    return false
  }
}

function escXml(str: string): string {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}

export async function handleAmberRssFeed(
  request: Request,
  env: ApiEnv,
  ctx?: ExecutionContext
): Promise<Response> {
  const siteOrigin = env.SITE_ORIGIN.replace(/\/+$/, '')
  const mediaBase = env.MEDIA_PUBLIC_BASE.replace(/\/+$/, '')

  const cache =
    typeof caches !== 'undefined' ? (caches as unknown as { default?: Cache }).default : undefined
  const feedGen = await getSystemGen(env, 'feed_gen')
  const cacheKey = new Request(`${siteOrigin}/feed.xml?v=${feedGen}`, { method: 'GET' })
  const cached = cache ? await cache.match(cacheKey) : undefined
  if (cached) {
    return request.method === 'HEAD' ? new Response(null, cached) : cached
  }

  const rows = await env.DB.prepare(
    `SELECT a.id, a.title, a.category, a.caption, a.tags_json, a.bvid, a.bili_page, a.start_sec,
            a.public_gif_key, a.public_poster_key, a.gif_bytes, a.width, a.height, a.approved_at,
            u.display_name AS author_name
       FROM ambers a JOIN users u ON u.id = a.author_id
      WHERE a.status = 'approved' AND a.public_gif_key IS NOT NULL
      ORDER BY a.approved_at DESC
      LIMIT 50`
  ).all<{
    id: string
    title: string
    category: string
    caption: string
    tags_json: string
    bvid: string
    bili_page: number
    start_sec: number
    public_gif_key: string
    public_poster_key: string
    gif_bytes: number
    width: number
    height: number
    approved_at: number
    author_name: string
  }>()

  const lastBuild = rows.results[0]?.approved_at
    ? new Date(rows.results[0].approved_at * 1000).toUTCString()
    : new Date().toUTCString()

  const itemsXml = rows.results
    .map((r) => {
      let tags: string[] = []
      try {
        const parsed = JSON.parse(r.tags_json)
        if (Array.isArray(parsed)) tags = parsed
      } catch {}
      const link = `${siteOrigin}/g/${encodeURIComponent(r.id)}`
      const gifUrl = `${mediaBase}/${r.public_gif_key}`
      const posterUrl = `${mediaBase}/${r.public_poster_key}`
      const catLabel = CATEGORY_LABELS[r.category] || CATEGORY_LABELS.other
      const pubDate = new Date((r.approved_at || 0) * 1000).toUTCString()
      const descHtml = `<p><img src="${escHtml(gifUrl)}" width="${r.width}" height="${r.height}" alt="${escHtml(r.title)}" /></p>${
        r.caption ? `<p>${escHtml(r.caption)}</p>` : ''
      }<p>${escHtml(catLabel)} · ${escHtml(r.author_name)} · <a href="https://www.bilibili.com/video/${escHtml(r.bvid)}?p=${r.bili_page || 1}&amp;t=${Math.floor(r.start_sec || 0)}">${escHtml(r.bvid)}</a></p>`
      const catsXml = [catLabel, ...tags]
        .map((c) => `      <category>${escXml(c)}</category>`)
        .join('\n')
      return [
        '    <item>',
        `      <title>${escXml(r.title)}</title>`,
        `      <link>${escXml(link)}</link>`,
        `      <guid isPermaLink="true">${escXml(link)}</guid>`,
        `      <pubDate>${escXml(pubDate)}</pubDate>`,
        `      <dc:creator>${escXml(r.author_name)}</dc:creator>`,
        catsXml,
        `      <description><![CDATA[${descHtml.replaceAll(']]>', ']]]]><![CDATA[>')}]]></description>`,
        `      <enclosure url="${escXml(gifUrl)}" length="${r.gif_bytes}" type="image/gif" />`,
        `      <media:content url="${escXml(gifUrl)}" type="image/gif" width="${r.width}" height="${r.height}" />`,
        `      <media:thumbnail url="${escXml(posterUrl)}" width="${r.width}" height="${r.height}" />`,
        '    </item>',
      ].join('\n')
    })
    .join('\n')

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:media="http://search.yahoo.com/mrss/">',
    '  <channel>',
    '    <title>AliceByte · 赛博琥珀</title>',
    `    <link>${escXml(`${siteOrigin}/products/cyber-amber`)}</link>`,
    `    <atom:link href="${escXml(`${siteOrigin}/feed.xml`)}" rel="self" type="application/rss+xml" />`,
    '    <description>社区精选与最新收录的 B 站高压缩赛博琥珀动图（GIF）陈列。</description>',
    '    <language>zh-CN</language>',
    `    <lastBuildDate>${escXml(lastBuild)}</lastBuildDate>`,
    itemsXml,
    '  </channel>',
    '</rss>',
  ].join('\n')

  const res = new Response(request.method === 'HEAD' ? null : xml, {
    status: 200,
    headers: {
      'Content-Type': 'application/rss+xml; charset=utf-8',
      'Cache-Control': 'public, max-age=600',
    },
  })
  if (cache && request.method === 'GET') {
    const putPromise = cache.put(cacheKey, res.clone())
    if (ctx?.waitUntil) ctx.waitUntil(putPromise)
    else await putPromise
  }
  return res
}

export async function handleAmberSharePage(
  request: Request,
  env: ApiEnv,
  amberId: string,
  ctx?: ExecutionContext
): Promise<Response> {
  const siteOrigin = env.SITE_ORIGIN.replace(/\/+$/, '')
  const mediaBase = env.MEDIA_PUBLIC_BASE.replace(/\/+$/, '')

  const cache =
    typeof caches !== 'undefined' ? (caches as unknown as { default?: Cache }).default : undefined
  const feedGen = await getSystemGen(env, 'feed_gen')
  const cacheKey = new Request(`${siteOrigin}/g/${amberId}?v=${feedGen}`, { method: 'GET' })
  const cached = cache ? await cache.match(cacheKey) : undefined
  if (cached) {
    return request.method === 'HEAD' ? new Response(null, cached) : cached
  }

  const row = await env.DB.prepare(
    `SELECT a.id, a.title, a.category, a.caption, a.tags_json, a.bvid, a.bili_page, a.start_sec, a.end_sec,
            a.public_gif_key, a.public_poster_key, a.gif_bytes, a.width, a.height,
            a.like_count, a.comment_count, a.approved_at, a.updated_at,
            u.display_name AS author_name, u.public_uid AS author_uid
       FROM ambers a JOIN users u ON u.id = a.author_id
      WHERE a.id = ?1 AND a.status = 'approved' AND a.public_gif_key IS NOT NULL AND a.public_poster_key IS NOT NULL`
  )
    .bind(amberId)
    .first<{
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
      approved_at: number
      updated_at: number
      author_name: string
      author_uid: number
    }>()

  if (!row) {
    return new Response(
      `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>未找到该赛博琥珀 · AliceByte</title></head><body style="font-family:system-ui;display:grid;place-items:center;min-height:100svh;margin:0;background:#f3f6fc;color:#19385e"><div style="text-align:center"><h1 style="font-weight:500">未找到该赛博琥珀</h1><p><a href="/products/cyber-amber" style="color:#566fe0">返回赛博琥珀 →</a></p></div></body></html>`,
      { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
    )
  }

  let tags: string[] = []
  try {
    const parsed = JSON.parse(row.tags_json)
    if (Array.isArray(parsed)) tags = parsed
  } catch {}

  const canonical = `${siteOrigin}/g/${encodeURIComponent(row.id)}`
  const gifUrl = `${mediaBase}/${row.public_gif_key}`
  const posterUrl = `${mediaBase}/${row.public_poster_key}`
  const posterType = row.public_poster_key.endsWith('.jpg')
    ? 'image/jpeg'
    : row.public_poster_key.endsWith('.png')
      ? 'image/png'
      : 'image/webp'
  const catLabel = CATEGORY_LABELS[row.category] || CATEGORY_LABELS.other
  const pageTitle = `${row.title} · 赛博琥珀 · AliceByte`
  const richSummary = `${catLabel}分区高压缩 B 站动图（${row.width}×${row.height}，${fmtBytes(row.gif_bytes)}），由 ${row.author_name} 制作于 AliceByte 赛博琥珀。`
  const descBase =
    row.caption && [...row.caption].length >= 24
      ? row.caption
      : row.caption
        ? `${row.caption} — ${richSummary}`
        : `${row.title} — ${richSummary}`
  const biliUrl = `https://www.bilibili.com/video/${encodeURIComponent(row.bvid)}?p=${row.bili_page || 1}&t=${Math.floor(row.start_sec || 0)}`
  const studioUrl = `/products/cyber-amber/gallery?amber=${encodeURIComponent(row.id)}`
  const dlUrl = `${siteOrigin}/api/media/${row.public_gif_key}?dl=1&name=${encodeURIComponent(`${row.bvid}-${row.id}.gif`)}`
  const publishedIso = new Date((row.approved_at || row.updated_at || 0) * 1000).toISOString()

  const zoneRows = await env.DB.prepare(
    `SELECT z.slug, z.name_zh
       FROM amber_zones az
       JOIN zones z ON z.id = az.zone_id
      WHERE az.amber_id = ?1 AND az.mode = 'include' AND z.status = 'active'
      ORDER BY z.sort_order ASC LIMIT 4`
  )
    .bind(row.id)
    .all<{ slug: string; name_zh: string }>()
  const memberZones = zoneRows.results || []

  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'ImageObject',
        name: row.title,
        description: descBase,
        contentUrl: gifUrl,
        thumbnailUrl: posterUrl,
        encodingFormat: 'image/gif',
        width: row.width,
        height: row.height,
        uploadDate: publishedIso,
        url: canonical,
        creator: { '@type': 'Person', name: row.author_name },
        creditText: `${row.author_name} · AliceByte 赛博琥珀 (${row.bvid})`,
        copyrightNotice: `原片版权归原视频创作者所有（${row.bvid}）；本动图由 ${row.author_name} 制作于 AliceByte 赛博琥珀，版权与下架请联系 weiser@alicebyte.com。`,
        license: `${siteOrigin}/about`,
        acquireLicensePage: `${siteOrigin}/about`,
        keywords: [catLabel, ...tags].join(', '),
        interactionStatistic: [
          {
            '@type': 'InteractionCounter',
            interactionType: 'https://schema.org/LikeAction',
            userInteractionCount: row.like_count ?? 0,
          },
          {
            '@type': 'InteractionCounter',
            interactionType: 'https://schema.org/CommentAction',
            userInteractionCount: row.comment_count ?? 0,
          },
        ],
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'AliceByte', item: siteOrigin },
          {
            '@type': 'ListItem',
            position: 2,
            name: '赛博琥珀',
            item: `${siteOrigin}/products/cyber-amber`,
          },
          { '@type': 'ListItem', position: 3, name: row.title, item: canonical },
        ],
      },
    ],
  }).replaceAll('<', '\\u003c')

  const tagHtml = [
    `<a class="pill cat" href="/products/cyber-amber/gallery?category=${encodeURIComponent(row.category || 'other')}">${escHtml(catLabel)}</a>`,
    ...memberZones.map(
      (z) => `<a class="pill zone" href="/z/${encodeURIComponent(z.slug)}">${escHtml(z.name_zh)}专题</a>`
    ),
    ...tags.map(
      (t) => `<a class="pill" href="/products/cyber-amber/gallery?hashtag=${encodeURIComponent(t)}">#${escHtml(t)}</a>`
    ),
  ].join('')

  const paletteBootScript = `try{var raw=localStorage.getItem('alicebyte'),p='';if(raw){var o=JSON.parse(raw);var m={aster:'aster',rose:'camellia',matcha:'verdure',midnight:'nocturne'};if(o&&m[o.palette])p=m[o.palette]}if(!p)p=localStorage.getItem('alicebyte-palette')||'';if(p)document.documentElement.dataset.palette=p}catch(e){}`

  const html = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escHtml(pageTitle)}</title>
  <meta name="description" content="${escHtml(descBase)}" />
  <link rel="canonical" href="${escHtml(canonical)}" />
  <link rel="icon" href="/aster-tab-v2.svg" type="image/svg+xml" />
  <link rel="icon" href="/favicon.ico" sizes="any" />
  <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
  <meta property="og:type" content="article" />
  <meta property="og:locale" content="zh_CN" />
  <meta property="og:site_name" content="AliceByte" />
  <meta property="og:title" content="${escHtml(row.title)}" />
  <meta property="og:description" content="${escHtml(descBase)}" />
  <meta property="og:url" content="${escHtml(canonical)}" />
  <meta property="og:image" content="${escHtml(posterUrl)}" />
  <meta property="og:image:type" content="${posterType}" />
  <meta property="og:image:width" content="${row.width}" />
  <meta property="og:image:height" content="${row.height}" />
  <meta property="og:image:alt" content="${escHtml(row.title)}" />
  <meta property="og:image" content="${escHtml(gifUrl)}" />
  <meta property="og:image:type" content="image/gif" />
  <meta property="og:image:width" content="${row.width}" />
  <meta property="og:image:height" content="${row.height}" />
  <meta property="og:image:alt" content="${escHtml(row.title)}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escHtml(row.title)}" />
  <meta name="twitter:description" content="${escHtml(descBase)}" />
  <meta name="twitter:image" content="${escHtml(posterUrl)}" />
  <meta name="twitter:image:alt" content="${escHtml(row.title)}" />
  <script type="application/ld+json">${jsonLd}</script>
  <style>
    :root,:root[data-palette='aster']{--bg:#f3f6fc;--surface:rgba(255,255,255,.8);--ink:#19385e;--muted:#627490;--rule:rgba(25,56,94,.12);--accent:#566fe0;--on-accent:#fff;--g1:rgba(128,155,203,.16);--g2:rgba(239,202,169,.14)}
    :root[data-palette='camellia']{--bg:#fbf6f7;--surface:rgba(255,255,255,.82);--ink:#44242d;--muted:#7f6068;--rule:rgba(68,36,45,.12);--accent:#be546c;--on-accent:#fff;--g1:rgba(226,155,170,.16);--g2:rgba(242,206,176,.14)}
    :root[data-palette='verdure']{--bg:#111815;--surface:rgba(24,33,29,.82);--ink:#e4eee7;--muted:#8ea598;--rule:rgba(228,238,231,.12);--accent:#8fc47a;--on-accent:#102014;--g1:rgba(126,179,106,.12);--g2:rgba(173,198,156,.08)}
    :root[data-palette='nocturne']{--bg:#111320;--surface:rgba(24,27,44,.82);--ink:#e8ecfb;--muted:#939bb8;--rule:rgba(232,236,251,.12);--accent:#b6b1ff;--on-accent:#16182c;--g1:rgba(154,134,242,.14);--g2:rgba(114,153,224,.1)}
    *{box-sizing:border-box}
    body{margin:0;min-height:100svh;font:15px/1.6 system-ui,-apple-system,'PingFang SC',sans-serif;color:var(--ink);background:radial-gradient(60% 50% at 10% 0%,var(--g1),transparent 70%),radial-gradient(50% 45% at 95% 10%,var(--g2),transparent 70%),var(--bg);display:grid;grid-template-rows:auto 1fr auto}
    a{color:inherit;text-decoration:none}
    header{max-width:860px;width:92%;margin:0 auto;padding:20px 0;display:flex;align-items:center;justify-content:space-between;gap:12px}
    .brand{display:inline-flex;align-items:center;gap:8px;font-weight:600;letter-spacing:.04em}
    .back-links{display:inline-flex;align-items:center;gap:14px}
    .back{font-size:13.5px;color:var(--muted)}
    .back:hover{color:var(--accent)}
    main{max-width:860px;width:92%;margin:6px auto 48px}
    .card{background:var(--surface);border:1px solid var(--rule);border-radius:20px;padding:clamp(18px,3vw,28px);backdrop-filter:blur(16px);box-shadow:0 4px 12px -2px rgba(25,56,94,.06),0 20px 44px -18px rgba(25,56,94,.12);display:grid;gap:16px}
    h1{margin:0;font-size:clamp(20px,2.4vw,26px);font-weight:560;line-height:1.3}
    .stage{border-radius:14px;overflow:hidden;background:#0a0f1c;display:grid;place-items:center;max-height:64svh}
    .stage img{max-width:100%;max-height:64svh;object-fit:contain;display:block}
    .caption{margin:0;color:var(--ink);font-size:14.5px}
    .meta{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 16px;font-size:13px;color:var(--muted)}
    .mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px}
    .meta a{color:var(--accent)}
    .tags{display:flex;flex-wrap:wrap;gap:7px}
    .pill{font-size:12px;padding:2px 9px;border-radius:999px;background:color-mix(in srgb,var(--accent) 11%,transparent);color:var(--accent);font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
    .pill.cat,.pill.zone{font-family:inherit;color:var(--ink);background:color-mix(in srgb,var(--ink) 8%,transparent)}
    .pill:hover{opacity:.82}
    .actions{display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding-top:4px}
    .btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:40px;padding:0 18px;border-radius:10px;font-size:14px;font-weight:520;border:1px solid var(--rule);cursor:pointer;background:transparent;color:var(--ink)}
    .btn.primary{background:var(--accent);border-color:var(--accent);color:var(--on-accent)}
    .btn:hover{opacity:.9}
    footer{max-width:860px;width:92%;margin:0 auto 24px;font-size:12px;color:var(--muted);display:flex;justify-content:space-between;gap:10px 16px;flex-wrap:wrap}
    .foot-links{display:inline-flex;flex-wrap:wrap;gap:8px 14px;opacity:.82}
    .foot-links a:hover{color:var(--accent)}
  </style>
  <script>${paletteBootScript}</script>
</head>
<body>
  <header>
    <a class="brand" href="/products/cyber-amber">
      <img src="/brand/AliceByte_Emblem_Color.svg" width="26" height="24" alt="" />
      <span>ALICEBYTE</span>
    </a>
    <div class="back-links">
      <a class="back" href="/products/cyber-amber">工坊</a>
      <a class="back" href="/products/cyber-amber/gallery">陈列</a>
    </div>
  </header>
  <main>
    <article class="card">
      <h1>${escHtml(row.title)}</h1>
      <div class="stage">
        <img src="${escHtml(gifUrl)}" width="${row.width}" height="${row.height}" alt="${escHtml(row.title)}" />
      </div>
      ${row.caption ? `<p class="caption">${escHtml(row.caption)}</p>` : ''}
      <div class="meta">
        <span>${escHtml(row.author_name)} <span class="mono">#${row.author_uid}</span></span>
        <span class="mono">${row.width}×${row.height} · ${fmtBytes(row.gif_bytes)} · <a href="${escHtml(biliUrl)}" target="_blank" rel="noopener noreferrer">${escHtml(row.bvid)} · ${fmtSec(row.start_sec)}</a></span>
      </div>
      <div class="tags">${tagHtml}</div>
      <div class="actions">
        <a class="btn primary" href="${escHtml(dlUrl)}" download="${escHtml(`${row.bvid}-${row.id}.gif`)}">下载 GIF</a>
        <a class="btn" href="${escHtml(studioUrl)}">评论与标签 (${row.comment_count ?? 0})</a>
      </div>
    </article>
  </main>
  <footer>
    <span>AliceByte · 赛博琥珀</span>
    <span class="foot-links">
      <a href="/products/cyber-amber">制作你的赛博琥珀</a>
      <a href="/products/cyber-amber/guides/bilibili-to-gif">B 站转 GIF</a>
      <a href="/products/cyber-amber/guides/wechat-gif-1mb">1MB 微信表情</a>
      <a href="/products/cyber-amber/guides/bilibili-mp4-clip">原画 MP4 截取</a>
    </span>
  </footer>
</body>
</html>`

  const res = new Response(request.method === 'HEAD' ? null : html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
    },
  })
  if (cache && request.method === 'GET') {
    const putPromise = cache.put(cacheKey, res.clone())
    if (ctx?.waitUntil) ctx.waitUntil(putPromise)
    else await putPromise
  }
  return res
}

export async function handleZoneSharePage(
  request: Request,
  env: ApiEnv,
  slug: string,
  ctx?: ExecutionContext
): Promise<Response> {
  const siteOrigin = env.SITE_ORIGIN.replace(/\/+$/, '')
  const mediaBase = env.MEDIA_PUBLIC_BASE.replace(/\/+$/, '')

  const cache =
    typeof caches !== 'undefined' ? (caches as unknown as { default?: Cache }).default : undefined
  const [feedGen, zonesGen] = await Promise.all([
    getSystemGen(env, 'feed_gen'),
    getSystemGen(env, 'zones_gen'),
  ])
  const cacheKey = new Request(
    `${siteOrigin}/z/${encodeURIComponent(slug)}?fg=${feedGen}&zg=${zonesGen}`,
    { method: 'GET' }
  )
  const cached = cache ? await cache.match(cacheKey) : undefined
  if (cached) {
    return request.method === 'HEAD' ? new Response(null, cached) : cached
  }

  const zone = await getActiveZoneBySlug(env, slug)

  if (!zone) {
    return new Response(
      `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>未找到该专题分区 · AliceByte</title></head><body style="font-family:system-ui;display:grid;place-items:center;min-height:100svh;margin:0;background:#f3f6fc;color:#19385e"><div style="text-align:center"><h1 style="font-weight:500">未找到该专题分区</h1><p><a href="/products/cyber-amber/gallery" style="color:#566fe0">返回琥珀陈列</a></p></div></body></html>`,
      { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
    )
  }

  const subTags = parseStringArray(zone.sub_tags_json, 16, 12)
  const whereBinds: Array<string | number> = []
  const filterSql = buildZoneFilterClause(zone, whereBinds)
  whereBinds.push(zone.id)
  const pinBindIdx = whereBinds.length

  const rows = await env.DB.prepare(
    `SELECT a.id, a.title, a.caption, a.public_poster_key, a.width, a.height, a.like_count,
            u.display_name AS author_name
       FROM ambers a JOIN users u ON u.id = a.author_id
      WHERE a.status = 'approved' AND a.public_poster_key IS NOT NULL AND ${filterSql}
      ORDER BY COALESCE((SELECT azp.is_pinned FROM amber_zones azp WHERE azp.zone_id = ?${pinBindIdx} AND azp.amber_id = a.id AND azp.mode = 'include'), 0) DESC,
               a.hot_score DESC, a.like_count DESC, a.approved_at DESC
      LIMIT 24`
  )
    .bind(...whereBinds)
    .all<{
      id: string
      title: string
      caption: string
      public_poster_key: string
      width: number
      height: number
      like_count: number
      author_name: string
    }>()

  const canonical = `${siteOrigin}/z/${encodeURIComponent(zone.slug)}`
  const galleryUrl = `/products/cyber-amber/gallery?zone=${encodeURIComponent(zone.slug)}`
  const studioSubmitUrl = `/products/cyber-amber?zone=${encodeURIComponent(zone.slug)}${zone.base_category ? `&category=${encodeURIComponent(zone.base_category)}` : ''}`
  const pageTitle = `${zone.name_zh}专题 · 赛博琥珀 · AliceByte`
  const desc =
    zone.description_zh ||
    zone.tagline_zh ||
    `浏览 AliceByte 赛博琥珀「${zone.name_zh}」专题收录的 B 站高压缩名场面动图。`
  const ogImage = zone.cover_key
    ? `${mediaBase}/${zone.cover_key}`
    : rows.results[0]?.public_poster_key
      ? `${mediaBase}/${rows.results[0].public_poster_key}`
      : `${siteOrigin}/og/cyber-amber.png`
  const catLabel = zone.base_category ? CATEGORY_LABELS[zone.base_category] || '' : ''

  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'CollectionPage',
        name: `${zone.name_zh} · 赛博琥珀`,
        description: desc,
        url: canonical,
        inLanguage: 'zh-CN',
        mainEntity: {
          '@type': 'ItemList',
          numberOfItems: rows.results.length,
          itemListElement: rows.results.map((r, i) => ({
            '@type': 'ListItem',
            position: i + 1,
            name: r.title,
            url: `${siteOrigin}/g/${encodeURIComponent(r.id)}`,
          })),
        },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'AliceByte', item: siteOrigin },
          { '@type': 'ListItem', position: 2, name: '琥珀陈列', item: `${siteOrigin}/products/cyber-amber/gallery` },
          { '@type': 'ListItem', position: 3, name: zone.name_zh, item: canonical },
        ],
      },
    ],
  }).replaceAll('<', '\\u003c')

  const cardsHtml = rows.results.length
    ? rows.results
        .map(
          (r) =>
            `<a class="card" href="/g/${encodeURIComponent(r.id)}"><img src="${escHtml(`${mediaBase}/${r.public_poster_key}`)}" width="${r.width}" height="${r.height}" alt="${escHtml(r.title)}" loading="lazy" /><strong>${escHtml(r.title)}</strong><span>${escHtml(r.author_name)} · ♥ ${r.like_count}</span></a>`
        )
        .join('')
    : `<p class="empty">本专题正在征集第一批赛博琥珀。</p>`

  const subTagsHtml = subTags
    .map(
      (t) =>
        `<a class="pill" href="/products/cyber-amber/gallery?zone=${encodeURIComponent(zone.slug)}&amp;hashtag=${encodeURIComponent(t)}">#${escHtml(t)}</a>`
    )
    .join('')

  const zonePaletteBootScript = `try{var raw=localStorage.getItem('alicebyte'),p='';if(raw){var o=JSON.parse(raw);var m={aster:'aster',rose:'camellia',matcha:'verdure',midnight:'nocturne'};if(o&&m[o.palette])p=m[o.palette]}if(!p)p=localStorage.getItem('alicebyte-palette')||'';if(p)document.documentElement.dataset.palette=p}catch(e){}`

  const html = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escHtml(pageTitle)}</title>
  <meta name="description" content="${escHtml(desc)}" />
  <link rel="canonical" href="${escHtml(canonical)}" />
  <link rel="icon" href="/aster-tab-v2.svg" type="image/svg+xml" />
  <link rel="icon" href="/favicon.ico" sizes="any" />
  <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
  <meta property="og:type" content="website" />
  <meta property="og:locale" content="zh_CN" />
  <meta property="og:site_name" content="AliceByte" />
  <meta property="og:title" content="${escHtml(pageTitle)}" />
  <meta property="og:description" content="${escHtml(desc)}" />
  <meta property="og:url" content="${escHtml(canonical)}" />
  <meta property="og:image" content="${escHtml(ogImage)}" />
  <meta property="og:image:alt" content="${escHtml(zone.name_zh)}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escHtml(pageTitle)}" />
  <meta name="twitter:description" content="${escHtml(desc)}" />
  <meta name="twitter:image" content="${escHtml(ogImage)}" />
  <meta name="twitter:image:alt" content="${escHtml(zone.name_zh)}" />
  <script type="application/ld+json">${jsonLd}</script>
  <style>
    :root,:root[data-palette='aster']{--bg:#f3f6fc;--surface:rgba(255,255,255,.82);--ink:#19385e;--muted:#627490;--rule:rgba(25,56,94,.12);--accent:${escHtml(zone.accent_hex || '#566fe0')};--on-accent:#fff}
    :root[data-palette='camellia']{--bg:#fbf6f7;--surface:rgba(255,255,255,.82);--ink:#44242d;--muted:#7f6068;--rule:rgba(68,36,45,.12);--accent:${escHtml(zone.accent_hex || '#be546c')};--on-accent:#fff}
    :root[data-palette='verdure']{--bg:#111815;--surface:rgba(24,33,29,.82);--ink:#e4eee7;--muted:#8ea598;--rule:rgba(228,238,231,.12);--accent:${escHtml(zone.accent_hex || '#8fc47a')};--on-accent:#102014}
    :root[data-palette='nocturne']{--bg:#111320;--surface:rgba(24,27,44,.82);--ink:#e8ecfb;--muted:#939bb8;--rule:rgba(232,236,251,.12);--accent:${escHtml(zone.accent_hex || '#b6b1ff')};--on-accent:#16182c}
    *{box-sizing:border-box}
    body{margin:0;min-height:100svh;font:15px/1.6 system-ui,-apple-system,'PingFang SC',sans-serif;color:var(--ink);background:var(--bg)}
    a{color:inherit;text-decoration:none}
    header,main,footer{max-width:1080px;width:92%;margin:0 auto}
    header{padding:20px 0;display:flex;align-items:center;justify-content:space-between;gap:12px}
    .brand{display:inline-flex;align-items:center;gap:8px;font-weight:600;letter-spacing:.04em}
    .nav{display:inline-flex;gap:14px;font-size:13.5px;color:var(--muted)}
    .nav a:hover{color:var(--accent)}
    .hero{padding:clamp(14px,2.4vw,24px) 0 22px;border-bottom:1px solid var(--rule);display:grid;gap:12px;margin-bottom:28px;background:radial-gradient(64% 120% at 12% 0%,color-mix(in srgb,var(--accent) 12%,transparent),transparent 70%)}
    .hero-kicker{font-size:12px;font-family:ui-monospace,monospace;letter-spacing:.08em;color:var(--muted);display:flex;align-items:center;gap:10px}
    .hero h1{margin:0;font-family:'Songti SC','Noto Serif SC',Georgia,serif;font-size:clamp(32px,4.8vw,48px);font-weight:500;letter-spacing:-.02em;line-height:1.12}
    .hero p{margin:0;color:var(--muted);max-width:44em}
    .notice{padding:10px 14px;border-radius:12px;background:color-mix(in srgb,var(--accent) 9%,transparent);font-size:13.5px;color:var(--ink)}
    .tags{display:flex;flex-wrap:wrap;gap:6px}
    .pill{font-size:12px;padding:2px 9px;border-radius:999px;background:color-mix(in srgb,var(--accent) 11%,transparent);color:var(--accent);font-family:ui-monospace,monospace}
    .pill:hover{opacity:.82}
    .actions{display:flex;flex-wrap:wrap;gap:10px;padding-top:4px}
    .btn{display:inline-flex;align-items:center;height:38px;padding:0 16px;border-radius:999px;font-size:13.5px;font-weight:520;border:1px solid var(--rule)}
    .btn.primary{background:var(--accent);border-color:var(--accent);color:var(--on-accent)}
    .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,240px),1fr));gap:20px;margin-bottom:44px}
    .card{display:grid;gap:6px}
    .card img{width:100%;aspect-ratio:16/10;object-fit:cover;border-radius:12px;border:1px solid var(--rule);display:block}
    .card strong{font-size:14px;font-weight:520;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .card span{font-size:12px;color:var(--muted)}
    .empty{color:var(--muted);text-align:center;padding:36px 0}
    footer{padding:20px 0 32px;font-size:12px;color:var(--muted);display:flex;justify-content:space-between;gap:10px 16px;flex-wrap:wrap;border-top:1px solid var(--rule)}
    .foot-links{display:inline-flex;flex-wrap:wrap;gap:8px 14px;opacity:.82}
    .foot-links a:hover{color:var(--accent)}
  </style>
  <script>${zonePaletteBootScript}</script>
</head>
<body>
  <header>
    <a class="brand" href="/products/cyber-amber">
      <img src="/brand/AliceByte_Emblem_Color.svg" width="26" height="24" alt="" />
      <span>ALICEBYTE</span>
    </a>
    <div class="nav">
      <a href="/products/cyber-amber">工坊</a>
      <a href="/products/cyber-amber/gallery">全部陈列</a>
      <a href="/products/cyber-amber/zones">全部专题</a>
    </div>
  </header>
  <main>
    <section class="hero">
      <div class="hero-kicker">
        <span>专题${catLabel ? ` · ${escHtml(catLabel)}` : ''}</span>
        <span>${rows.results.length} 枚作品</span>
        ${zone.heat_score ? `<span>近 7 日热度 ${Math.round(zone.heat_score)}</span>` : ''}
      </div>
      <h1>${escHtml(zone.name_zh)}</h1>
      <p>${escHtml(desc)}</p>
      ${zone.notice_zh ? `<div class="notice">${escHtml(zone.notice_zh)}</div>` : ''}
      ${subTagsHtml ? `<div class="tags">${subTagsHtml}</div>` : ''}
      <div class="actions">
        <a class="btn primary" href="${escHtml(galleryUrl)}">进入交互专题空间</a>
        <a class="btn" href="${escHtml(studioSubmitUrl)}">向本专题投稿</a>
      </div>
    </section>
    <section class="grid">${cardsHtml}</section>
  </main>
  <footer>
    <span>AliceByte · 赛博琥珀</span>
    <span class="foot-links">
      <a href="/products/cyber-amber/gallery">浏览全部陈列</a>
      <a href="/products/cyber-amber/guides/bilibili-to-gif">B 站转 GIF</a>
      <a href="/products/cyber-amber/guides/wechat-gif-1mb">1MB 微信表情</a>
      <a href="/products/cyber-amber/guides/bilibili-mp4-clip">原画 MP4 截取</a>
    </span>
  </footer>
</body>
</html>`

  const res = new Response(request.method === 'HEAD' ? null : html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=180',
    },
  })
  if (cache && request.method === 'GET') {
    const putPromise = cache.put(cacheKey, res.clone())
    if (ctx?.waitUntil) ctx.waitUntil(putPromise)
    else await putPromise
  }
  return res
}
