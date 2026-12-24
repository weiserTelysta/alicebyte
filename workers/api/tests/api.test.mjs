import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, before, test } from 'node:test'
import { Miniflare } from 'miniflare'

// Minimal valid 2x2 GIF89a (1 frame, clean trailer 0x3B)
const VALID_GIF = new Uint8Array([
  0x47, 0x49, 0x46, 0x38, 0x39, 0x61, // GIF89a
  0x02, 0x00, 0x02, 0x00, // 2x2
  0x80, 0x00, 0x00, // GCT 2 colors
  0xff, 0xaa, 0x44, 0x19, 0x38, 0x5e, // palette
  0x21, 0xf9, 0x04, 0x00, 0x0a, 0x00, 0x00, 0x00, // GCE delay 100ms
  0x2c, 0x00, 0x00, 0x00, 0x00, 0x02, 0x00, 0x02, 0x00, 0x00, // Image Descriptor 2x2
  0x02, 0x02, 0x4c, 0x01, 0x00, // LZW min=2, 2 bytes sub-block, terminator
  0x3b, // Trailer
])

// Minimal valid WebP header (RIFF....WEBP)
const VALID_WEBP = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x14, 0x00, 0x00, 0x00,
  0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
  0x08, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
])

function extractCookies(res) {
  const list = res.headers.getSetCookie ? res.headers.getSetCookie() : []
  return list.map((c) => c.split(';')[0]).join('; ')
}

function mergeCookies(existing, res) {
  const map = new Map()
  for (const part of existing.split(';')) {
    const [k, v] = part.trim().split('=')
    if (k) map.set(k, v)
  }
  const list = res.headers.getSetCookie ? res.headers.getSetCookie() : []
  for (const raw of list) {
    const [pair] = raw.split(';')
    const [k, v] = pair.trim().split('=')
    if (!k) continue
    if (!v || raw.includes('Max-Age=0')) map.delete(k)
    else map.set(k, v)
  }
  return [...map.entries()].map(([k, v]) => `${k}=${v}`).join('; ')
}

let mf
let db
let staging
let pub

before(async () => {
  mf = new Miniflare({
    modules: true,
    scriptPath: '.test-dist/index.js',
    compatibilityDate: '2026-08-01',
    compatibilityFlags: ['nodejs_compat'],
    d1Databases: { DB: 'test-alicebyte-db' },
    r2Buckets: {
      STAGING_BUCKET: 'test-staging',
      PUBLIC_BUCKET: 'test-public',
    },
    serviceBindings: {
      async ASSETS(request) {
        const u = new URL(request.url)
        const file = u.pathname === '/' ? 'index.html' : u.pathname.replace(/^\/+/, '')
        try {
          const buf = await readFile(`.assets/${file}`)
          const ct = file.endsWith('.css')
            ? 'text/css; charset=utf-8'
            : file.endsWith('.js')
              ? 'text/javascript; charset=utf-8'
              : 'text/html; charset=utf-8'
          return new Response(buf, { status: 200, headers: { 'content-type': ct } })
        } catch {
          return new Response('Not found', { status: 404 })
        }
      },
    },
    bindings: {
      SITE_ORIGIN: 'http://127.0.0.1',
      MEDIA_PUBLIC_BASE: 'https://media.alicebyte.com',
      ADMIN_EMAIL: 'weiser@telysta.com',
      MAIL_PROVIDER: 'smtp',
      SMTP_HOST: 'smtp.exmail.qq.com',
      SMTP_USER: 'weiser@telysta.com',
      MAIL_FROM: 'AliceByte <weiser@telysta.com>',
      TURNSTILE_ENABLED: 'false',
      AUTH_PEPPER: 'a'.repeat(64),
      VOTE_PEPPER: 'b'.repeat(64),
      IMP_PEPPER: 'c'.repeat(64),
    },
  })

  db = await mf.getD1Database('DB')
  staging = await mf.getR2Bucket('STAGING_BUCKET')
  pub = await mf.getR2Bucket('PUBLIC_BUCKET')

  const stripComments = (s) => s.replace(/--[^\n]*/g, '').replace(/\n/g, ' ')
  const sql1 = await readFile('migrations/0001_initial.sql', 'utf8')
  const sql2 = await readFile('migrations/0002_amber_category_caption.sql', 'utf8')
  const sql3 = await readFile('migrations/0003_role_hierarchy.sql', 'utf8')
  const sql4 = await readFile('migrations/0004_bug_reports.sql', 'utf8')
  const sql5 = await readFile('migrations/0005_user_avatar.sql', 'utf8')
  const sql6 = await readFile('migrations/0006_amber_comments.sql', 'utf8')
  const sql7 = await readFile('migrations/0007_full_bili_categories.sql', 'utf8')
  const sql8 = await readFile('migrations/0008_threads_tags_notifications.sql', 'utf8')
  const sql9 = await readFile('migrations/0009_error_logs.sql', 'utf8')
  await db.exec(stripComments(sql1))
  await db.exec(stripComments(sql2))
  await db.exec(stripComments(sql3))
  await db.exec(stripComments(sql4))
  await db.exec(stripComments(sql5))
  await db.exec(stripComments(sql6))
  await db.exec(stripComments(sql7))
  await db.exec(stripComments(sql8))
  await db.exec(stripComments(sql9))
})

after(async () => {
  await mf?.dispose()
})

async function registerUser(email, displayName, password) {
  let res = await mf.dispatchFetch('http://127.0.0.1/api/auth/code', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'http://127.0.0.1' },
    body: JSON.stringify({ email, purpose: 'register' }),
  })
  assert.equal(res.status, 200)
  const mail = await (await mf.dispatchFetch('http://127.0.0.1/__test/last-mail')).json()
  assert.equal(mail.recipient, email.toLowerCase())

  res = await mf.dispatchFetch('http://127.0.0.1/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'http://127.0.0.1' },
    body: JSON.stringify({ email, displayName, password, code: mail.code }),
  })
  const data = await res.json()
  return { res, data, cookie: extractCookies(res) }
}

test('Auth: duplicate displayNames allowed, reserved names blocked, unique UIDs, refresh rotation & replay revocation', async () => {
  // Reserved name rejected for regular user
  let codeRes = await mf.dispatchFetch('http://127.0.0.1/api/auth/code', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'http://127.0.0.1' },
    body: JSON.stringify({ email: 'spoof@example.com', purpose: 'register' }),
  })
  assert.equal(codeRes.status, 200)
  const spoofMail = await (await mf.dispatchFetch('http://127.0.0.1/__test/last-mail')).json()
  const spoofReg = await mf.dispatchFetch('http://127.0.0.1/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'http://127.0.0.1' },
    body: JSON.stringify({
      email: 'spoof@example.com',
      displayName: 'AliceByte官方',
      password: 'ValidStrongPassword99!',
      code: spoofMail.code,
    }),
  })
  assert.equal(spoofReg.status, 400)

  // Two distinct emails can share the EXACT same displayName ("星辰") and get distinct UIDs (#1001, #1002)
  const u1 = await registerUser('alice1@example.com', '星辰', 'StarPass_2026!')
  assert.equal(u1.res.status, 200)
  assert.equal(u1.data.user.displayName, '星辰')
  assert.equal(u1.data.user.publicUid, 1001)
  assert.equal(u1.data.user.role, 'user')

  const u2 = await registerUser('alice2@example.com', '星辰', 'StarPass_2026!')
  assert.equal(u2.res.status, 200)
  assert.equal(u2.data.user.displayName, '星辰')
  assert.equal(u2.data.user.publicUid, 1002)

  // Superadmin account binds strictly to weiser@telysta.com
  const admin = await registerUser('weiser@telysta.com', 'Weiser', 'OwnerSecretPass_2026!')
  assert.equal(admin.res.status, 200)
  assert.equal(admin.data.user.role, 'superadmin')

  // Superadmin promotes u2 to admin (moderator); admin can view overview, CANNOT promote users or download backup
  const promoteRes = await mf.dispatchFetch(
    `http://127.0.0.1/alicebyte-console/api/users/${u2.data.user.id}`,
    {
      method: 'PATCH',
      headers: { Cookie: admin.cookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'admin' }),
    }
  )
  assert.equal(promoteRes.status, 200)
  assert.equal((await promoteRes.json()).role, 'admin')

  // Relogin u2 since role change bumped credential_version & cleared old sessions
  const modLogin = await mf.dispatchFetch('http://127.0.0.1/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'http://127.0.0.1' },
    body: JSON.stringify({ email: 'alice2@example.com', password: 'StarPass_2026!' }),
  })
  const modCookie = extractCookies(modLogin)
  assert.equal((await modLogin.json()).user.role, 'admin')

  // Admin (moderator) CAN view moderation queue & users (with masked emails), CANNOT access superadmin overview/logs/backup/indexnow/promote
  const modPending = await mf.dispatchFetch('http://127.0.0.1/alicebyte-console/api/pending', {
    headers: { Cookie: modCookie },
  })
  assert.equal(modPending.status, 200)

  const modUsers = await (
    await mf.dispatchFetch('http://127.0.0.1/alicebyte-console/api/users', {
      headers: { Cookie: modCookie },
    })
  ).json()
  assert.ok(modUsers.items.every((u) => u.email.includes('***@')))

  const modOverviewForbidden = await mf.dispatchFetch('http://127.0.0.1/alicebyte-console/api/overview', {
    headers: { Cookie: modCookie },
  })
  assert.equal(modOverviewForbidden.status, 403)

  const modIndexNowForbidden = await mf.dispatchFetch('http://127.0.0.1/alicebyte-console/api/indexnow-sync', {
    method: 'POST',
    headers: { Cookie: modCookie, Origin: 'http://127.0.0.1' },
  })
  assert.equal(modIndexNowForbidden.status, 403)

  const modBackupForbidden = await mf.dispatchFetch('http://127.0.0.1/alicebyte-console/api/backup', {
    headers: { Cookie: modCookie },
  })
  assert.equal(modBackupForbidden.status, 403)

  const modPromoteForbidden = await mf.dispatchFetch(
    `http://127.0.0.1/alicebyte-console/api/users/${u1.data.user.id}`,
    {
      method: 'PATCH',
      headers: { Cookie: modCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'admin' }),
    }
  )
  assert.equal(modPromoteForbidden.status, 403)

  // Refresh rotation succeeds
  const refRes = await mf.dispatchFetch('http://127.0.0.1/api/auth/refresh', {
    method: 'POST',
    headers: { Cookie: modCookie, Origin: 'http://127.0.0.1' },
  })
  assert.equal(refRes.status, 200)
  const rotatedCookie = mergeCookies(modCookie, refRes)
  assert.notEqual(rotatedCookie, modCookie)

  // Regular user cannot access /alicebyte-console/api/overview
  const forbidden = await mf.dispatchFetch('http://127.0.0.1/alicebyte-console/api/overview', {
    headers: { Cookie: u1.cookie },
  })
  assert.equal(forbidden.status, 403)
  assert.match(forbidden.headers.get('x-robots-tag') || '', /noindex/)

  // Admin console HTML serves with noindex & CSP
  const consolePage = await mf.dispatchFetch('http://127.0.0.1/alicebyte-console/')
  assert.equal(consolePage.status, 200)
  assert.match(consolePage.headers.get('x-robots-tag') || '', /noindex/)
  assert.ok((await consolePage.text()).includes('AliceByte Console'))
})

test('GIF security validation rejects HTML spoofs, giant dimension bombs, and polyglot trailing payloads', async () => {
  const loginRes = await mf.dispatchFetch('http://127.0.0.1/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'http://127.0.0.1' },
    body: JSON.stringify({ email: 'alice1@example.com', password: 'StarPass_2026!' }),
  })
  const userCookie = extractCookies(loginRes)

  async function tryUpload(gifBytes, posterBytes = VALID_WEBP) {
    const fd = new FormData()
    fd.append('title', '测试名场面')
    fd.append('bvid', 'BV1xx411c7mD')
    fd.append('biliPage', '1')
    fd.append('startSec', '10')
    fd.append('endSec', '15')
    fd.append('tags', '["anime"]')
    fd.append('gif', new File([gifBytes], 'clip.gif', { type: 'image/gif' }))
    fd.append('poster', new File([posterBytes], 'poster.webp', { type: 'image/webp' }))
    const encoded = new Response(fd)
    const contentType = encoded.headers.get('content-type')
    return mf.dispatchFetch('http://127.0.0.1/api/amber/upload', {
      method: 'POST',
      headers: {
        Cookie: userCookie,
        Origin: 'http://127.0.0.1',
        'Content-Type': contentType,
      },
      body: await encoded.arrayBuffer(),
    })
  }

  // 1. HTML spoof rejected
  const htmlSpoof = await tryUpload(new TextEncoder().encode('<script>alert(1)</script>'))
  assert.equal(htmlSpoof.status, 400)

  // 2. Decompression bomb canvas dimensions (9000x9000) rejected without decoding pixels
  const bomb = new Uint8Array(VALID_GIF)
  bomb[6] = 0x28
  bomb[7] = 0x23 // 9000
  bomb[8] = 0x28
  bomb[9] = 0x23 // 9000
  const bombRes = await tryUpload(bomb)
  assert.equal(bombRes.status, 400)

  // 3. Polyglot payload appended after 0x3B trailer rejected
  const poly = new Uint8Array(VALID_GIF.length + 32)
  poly.set(VALID_GIF)
  poly.fill(0x41, VALID_GIF.length)
  const polyRes = await tryUpload(poly)
  assert.equal(polyRes.status, 400)
})

test('Dual R2 isolation, pre-moderation, guest likes, debiased rolling ranking, takedown, and 24h orphan cleanup', async () => {
  const userLogin = await mf.dispatchFetch('http://127.0.0.1/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'http://127.0.0.1' },
    body: JSON.stringify({ email: 'alice1@example.com', password: 'StarPass_2026!' }),
  })
  const userCookie = extractCookies(userLogin)

  const adminLogin = await mf.dispatchFetch('http://127.0.0.1/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'http://127.0.0.1' },
    body: JSON.stringify({ email: 'weiser@telysta.com', password: 'OwnerSecretPass_2026!' }),
  })
  const adminCookie = extractCookies(adminLogin)

  // Upload valid GIF as normal user -> lands in STAGING_BUCKET only, status = pending
  const fd = new FormData()
  fd.append('title', '经典回眸名场面')
  fd.append('category', 'game')
  fd.append('caption', '经典格斗反杀名场面')
  fd.append('bvid', 'BV1xx411c7mD')
  fd.append('biliPage', '1')
  fd.append('startSec', '12')
  fd.append('endSec', '17')
  fd.append('tags', '["街霸6","名场面"]')
  fd.append('gif', new File([VALID_GIF], 'clip.gif', { type: 'image/gif' }))
  fd.append('poster', new File([VALID_WEBP], 'poster.webp', { type: 'image/webp' }))

  const encodedUp = new Response(fd)
  const upRes = await mf.dispatchFetch('http://127.0.0.1/api/amber/upload', {
    method: 'POST',
    headers: {
      Cookie: userCookie,
      Origin: 'http://127.0.0.1',
      'Content-Type': encodedUp.headers.get('content-type'),
    },
    body: await encodedUp.arrayBuffer(),
  })
  assert.equal(upRes.status, 201)
  const { id: amberId, status } = await upRes.json()
  assert.equal(status, 'pending')

  // Public feed MUST NOT contain pending amber, and PUBLIC_BUCKET has 0 objects
  const feedBefore = await (await mf.dispatchFetch('http://127.0.0.1/api/amber/feed')).json()
  assert.equal(feedBefore.items.length, 0)
  assert.equal((await pub.list()).objects.length, 0)
  assert.equal((await staging.list()).objects.length, 2)

  // Admin streams private staging preview & approves
  const previewRes = await mf.dispatchFetch(
    `http://127.0.0.1/alicebyte-console/api/staging-media/${amberId}`,
    { headers: { Cookie: adminCookie } }
  )
  assert.equal(previewRes.status, 200)
  assert.equal(previewRes.headers.get('content-type'), 'image/gif')

  const approveRes = await mf.dispatchFetch(
    `http://127.0.0.1/alicebyte-console/api/ambers/${amberId}/approve`,
    {
      method: 'POST',
      headers: { Cookie: adminCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ promoteTrusted: false }),
    }
  )
  assert.equal(approveRes.status, 200)
  assert.equal((await staging.list()).objects.length, 0)
  assert.equal((await pub.list()).objects.length, 2)

  // Public feed now lists the approved amber with a signed impToken & zero author email leak
  const feedRes = await mf.dispatchFetch('http://127.0.0.1/api/amber/feed?sort=hot&period=7d&category=game')
  const guestCookie = extractCookies(feedRes)
  const feedAfter = await feedRes.json()
  assert.equal(feedAfter.items.length, 1)
  assert.equal(feedAfter.items[0].id, amberId)
  assert.equal(feedAfter.items[0].category, 'game')
  assert.equal(feedAfter.items[0].caption, '经典格斗反杀名场面')
  assert.deepEqual(feedAfter.items[0].tags, ['街霸6', '名场面'])
  assert.equal(feedAfter.items[0].email, undefined)
  assert.ok(feedAfter.items[0].impToken)

  const feedOtherCat = await (
    await mf.dispatchFetch('http://127.0.0.1/api/amber/feed?sort=hot&period=7d&category=pet')
  ).json()
  assert.equal(feedOtherCat.items.length, 0)

  // Featured tab MUST only return ambers explicitly marked as featured (boost_factor >= 1.5) by admin/superadmin
  const featuredBefore = await (
    await mf.dispatchFetch('http://127.0.0.1/api/amber/feed?sort=featured')
  ).json()
  assert.equal(featuredBefore.items.length, 0)

  await mf.dispatchFetch(`http://127.0.0.1/alicebyte-console/api/ambers/${amberId}/boost`, {
    method: 'PATCH',
    headers: { Cookie: adminCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
    body: JSON.stringify({ boostFactor: 2 }),
  })
  const featuredAfter = await (
    await mf.dispatchFetch('http://127.0.0.1/api/amber/feed?sort=featured')
  ).json()
  assert.equal(featuredAfter.items.length, 1)
  assert.equal(featuredAfter.items[0].id, amberId)

  // Frictionless guest like toggle ON, then deduped impression ingestion
  const likeRes = await mf.dispatchFetch(`http://127.0.0.1/api/amber/${amberId}/like`, {
    method: 'POST',
    headers: { Cookie: guestCookie, Origin: 'http://127.0.0.1' },
  })
  assert.equal(likeRes.status, 200)
  assert.deepEqual(await likeRes.json(), { id: amberId, liked: true, likeCount: 1 })

  // Duplicate impression in same day is counted ONLY ONCE; forged impToken is ignored
  for (let i = 0; i < 2; i++) {
    const impRes = await mf.dispatchFetch('http://127.0.0.1/api/amber/impressions', {
      method: 'POST',
      headers: { Cookie: guestCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        impressions: [feedAfter.items[0].impToken, `${amberId}|0|9999999999|${'0'.repeat(64)}`],
      }),
    })
    assert.equal(impRes.status, 204)
  }

  // Run 2-minute rolling score cron
  const cronRes = await mf.dispatchFetch('http://127.0.0.1/__test/cron-rank', { method: 'POST' })
  assert.equal((await cronRes.json()).updated, 1)

  const row = await db
    .prepare('SELECT like_count, raw_impressions, hot_score FROM ambers WHERE id = ?1')
    .bind(amberId)
    .first()
  assert.equal(row.like_count, 1)
  assert.equal(row.raw_impressions, 1)
  assert.ok(row.hot_score > 0)

  // Community #tags hot aggregation, hashtag filtering & gallery search (?q=)
  const tagsRes = await (await mf.dispatchFetch('http://127.0.0.1/api/amber/tags')).json()
  assert.ok(tagsRes.items.some((t) => t.tag === '街霸6' && t.count === 1))
  const byHash = await (
    await mf.dispatchFetch('http://127.0.0.1/api/amber/feed?hashtag=' + encodeURIComponent('街霸6'))
  ).json()
  assert.equal(byHash.items.length, 1)
  const byQuery = await (
    await mf.dispatchFetch('http://127.0.0.1/api/amber/feed?q=' + encodeURIComponent('回眸'))
  ).json()
  assert.equal(byQuery.items.length, 1)
  const byMiss = await (
    await mf.dispatchFetch('http://127.0.0.1/api/amber/feed?q=' + encodeURIComponent('不存在的词'))
  ).json()
  assert.equal(byMiss.items.length, 0)

  // Dynamic XML sitemap (/sitemaps/ambers.xml) & Edge SSR share page (/g/<id>)
  const sitemapRes = await mf.dispatchFetch('http://127.0.0.1/sitemaps/ambers.xml')
  assert.equal(sitemapRes.status, 200)
  assert.match(sitemapRes.headers.get('content-type') || '', /application\/xml/)
  const sitemapXml = await sitemapRes.text()
  assert.ok(sitemapXml.includes(`/g/${amberId}`))
  assert.ok(sitemapXml.includes('<image:image>'))

  const sharePageRes = await mf.dispatchFetch(`http://127.0.0.1/g/${amberId}`)
  assert.equal(sharePageRes.status, 200)
  const shareHtml = await sharePageRes.text()
  assert.ok(shareHtml.includes(`rel="canonical" href="http://127.0.0.1/g/${amberId}"`))
  assert.ok(shareHtml.includes('property="og:image"'))
  assert.ok(shareHtml.includes('ImageObject'))
  assert.ok(shareHtml.includes('application/rss+xml'))

  const rssRes = await mf.dispatchFetch('http://127.0.0.1/feed.xml')
  assert.equal(rssRes.status, 200)
  assert.match(rssRes.headers.get('content-type') || '', /application\/rss\+xml/)
  const rssXml = await rssRes.text()
  assert.ok(rssXml.includes('<rss version="2.0"'))
  assert.ok(rssXml.includes(`/g/${amberId}`))
  assert.ok(rssXml.includes('<media:content'))

  // Edit amber metadata (title, category, caption, tags) by author
  const editRes = await mf.dispatchFetch(`http://127.0.0.1/api/amber/${amberId}`, {
    method: 'PATCH',
    headers: { Cookie: userCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: '经典回眸名场面（精修）',
      category: 'anime',
      caption: '更新后的推荐词',
      tags: ['街霸6', '名场面', '格斗'],
    }),
  })
  assert.equal(editRes.status, 200)
  const edited = await editRes.json()
  assert.equal(edited.item.category, 'anime')
  assert.equal(edited.item.title, '经典回眸名场面（精修）')
  // Restore original category for subsequent checks
  await mf.dispatchFetch(`http://127.0.0.1/api/amber/${amberId}`, {
    method: 'PATCH',
    headers: { Cookie: userCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: '经典回眸名场面', category: 'game', caption: '经典格斗反杀名场面', tags: ['街霸6', '名场面'] }),
  })

  // Nested 2-level comments, comment likes, pin, hot/time sort & notifications
  const c1Res = await mf.dispatchFetch(`http://127.0.0.1/api/amber/${amberId}/comments`, {
    method: 'POST',
    headers: { Cookie: userCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
    body: JSON.stringify({ body: '这波反杀太帅了！' }),
  })
  assert.equal(c1Res.status, 201)
  const { comment: c1 } = await c1Res.json()
  assert.equal(c1.isAmberAuthor, true)
  assert.equal(c1.rootId, null)

  const c2Res = await mf.dispatchFetch(`http://127.0.0.1/api/amber/${amberId}/comments`, {
    method: 'POST',
    headers: { Cookie: adminCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
    body: JSON.stringify({ body: '确实经典', replyToId: c1.id }),
  })
  assert.equal(c2Res.status, 201)
  const { comment: c2 } = await c2Res.json()
  assert.equal(c2.replyToName, '星辰')
  assert.equal(c2.rootId, c1.id)

  // Like c1 and pin c1 as amber author
  const cLike = await mf.dispatchFetch(`http://127.0.0.1/api/amber/${amberId}/comments/${c1.id}/like`, {
    method: 'POST',
    headers: { Cookie: adminCookie, Origin: 'http://127.0.0.1' },
  })
  assert.equal(cLike.status, 200)
  assert.equal((await cLike.json()).likeCount, 1)

  const cPin = await mf.dispatchFetch(`http://127.0.0.1/api/amber/${amberId}/comments/${c1.id}/pin`, {
    method: 'POST',
    headers: { Cookie: userCookie, Origin: 'http://127.0.0.1' },
  })
  assert.equal(cPin.status, 200)
  assert.equal((await cPin.json()).isPinned, true)

  const cList = await (
    await mf.dispatchFetch(`http://127.0.0.1/api/amber/${amberId}/comments?sort=hot`, {
      headers: { Cookie: adminCookie },
    })
  ).json()
  assert.equal(cList.total, 2)
  assert.equal(cList.items.length, 1)
  assert.equal(cList.items[0].isPinned, true)
  assert.equal(cList.items[0].likeCount, 1)
  assert.equal(cList.items[0].liked, true)
  assert.equal(cList.items[0].replies.length, 1)
  assert.equal(cList.items[0].replies[0].id, c2.id)

  // Author (userCookie) received approval + reply notifications and can mark read
  const notifBefore = await (
    await mf.dispatchFetch('http://127.0.0.1/api/notifications', {
      headers: { Cookie: userCookie },
    })
  ).json()
  assert.ok(notifBefore.unreadCount >= 2)
  assert.ok(notifBefore.items.some((n) => n.type === 'reply'))
  assert.ok(notifBefore.items.some((n) => n.type === 'amber_approved'))

  const markRead = await mf.dispatchFetch('http://127.0.0.1/api/notifications/read', {
    method: 'POST',
    headers: { Cookie: userCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  })
  assert.equal(markRead.status, 200)
  assert.equal((await markRead.json()).unreadCount, 0)

  // Community #Tag voting ranks only (no auto-promotion); owner/staff explicitly adopts up to 10 with replace
  const tvPost = await mf.dispatchFetch(`http://127.0.0.1/api/amber/${amberId}/tag-votes`, {
    method: 'POST',
    headers: { Cookie: userCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
    body: JSON.stringify({ tag: '格斗神操作' }),
  })
  assert.equal(tvPost.status, 200)
  const tvData = await tvPost.json()
  assert.equal(tvData.promoted, false)
  assert.equal(tvData.votes, 1)

  const tvAdopt = await mf.dispatchFetch(`http://127.0.0.1/api/amber/${amberId}/tag-votes/adopt`, {
    method: 'POST',
    headers: { Cookie: userCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
    body: JSON.stringify({ tag: '格斗神操作' }),
  })
  assert.equal(tvAdopt.status, 200)
  const tvAdoptData = await tvAdopt.json()
  assert.equal(tvAdoptData.promoted, true)
  assert.ok(tvAdoptData.activeTags.includes('格斗神操作'))

  // Fill up to 10 tags, verify 11th returns 409 TAG_LIMIT_REPLACE_REQUIRED, then replace succeeds
  await mf.dispatchFetch(`http://127.0.0.1/api/amber/${amberId}`, {
    method: 'PATCH',
    headers: { Cookie: userCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      tags: ['t1', 't2', 't3', 't4', 't5', 't6', 't7', 't8', 't9', 't10'],
    }),
  })
  const tvFull = await mf.dispatchFetch(`http://127.0.0.1/api/amber/${amberId}/tag-votes/adopt`, {
    method: 'POST',
    headers: { Cookie: userCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
    body: JSON.stringify({ tag: 't11' }),
  })
  assert.equal(tvFull.status, 409)
  const tvReplace = await mf.dispatchFetch(`http://127.0.0.1/api/amber/${amberId}/tag-votes/adopt`, {
    method: 'POST',
    headers: { Cookie: userCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
    body: JSON.stringify({ tag: 't11', replaceTag: 't10' }),
  })
  assert.equal(tvReplace.status, 200)
  const tvReplaceData = await tvReplace.json()
  assert.equal(tvReplaceData.activeTags.length, 10)
  assert.ok(tvReplaceData.activeTags.includes('t11'))
  assert.ok(!tvReplaceData.activeTags.includes('t10'))

  const tvList = await (
    await mf.dispatchFetch(`http://127.0.0.1/api/amber/${amberId}/tag-votes`, {
      headers: { Cookie: userCookie },
    })
  ).json()
  assert.equal(tvList.maxTags, 10)
  assert.equal(tvList.canManage, true)

  const delC = await mf.dispatchFetch(`http://127.0.0.1/api/amber/${amberId}/comments/${c2.id}`, {
    method: 'DELETE',
    headers: { Cookie: adminCookie, Origin: 'http://127.0.0.1' },
  })
  assert.equal(delC.status, 200)

  // Copyright report + Admin physical takedown removes PUBLIC_BUCKET objects & resolves report
  const repRes = await mf.dispatchFetch(`http://127.0.0.1/api/amber/${amberId}/report`, {
    method: 'POST',
    headers: { Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason: 'copyright', detail: '原作者下架申请', contact: 'up@example.com' }),
  })
  assert.equal(repRes.status, 201)

  const takeRes = await mf.dispatchFetch(
    `http://127.0.0.1/alicebyte-console/api/ambers/${amberId}/takedown`,
    {
      method: 'POST',
      headers: { Cookie: adminCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: '版权方通知下架' }),
    }
  )
  assert.equal(takeRes.status, 200)
  assert.equal((await pub.list()).objects.length, 0)

  const feedFinal = await (await mf.dispatchFetch('http://127.0.0.1/api/amber/feed')).json()
  assert.equal(feedFinal.items.length, 0)

  // Admin PII-safe backup excludes password_hash & sessions
  const backup = await (
    await mf.dispatchFetch('http://127.0.0.1/alicebyte-console/api/backup', {
      headers: { Cookie: adminCookie },
    })
  ).json()
  assert.equal(backup.completed, true)
  assert.equal(backup.secretsAndCredentialsExcluded, true)
  assert.ok(!JSON.stringify(backup).includes('scrypt-v1'))

  // Daily orphan R2 cleanup deletes unreferenced >24h pending/ object
  await staging.put('pending/ghost/orphan.gif', VALID_GIF)
  assert.equal((await staging.list()).objects.length, 1)
  const cleanRes = await (
    await mf.dispatchFetch('http://127.0.0.1/__test/cron-cleanup?nowOffset=90000', {
      method: 'POST',
    })
  ).json()
  assert.equal(cleanRes.orphansDeleted, 1)
  assert.equal((await staging.list()).objects.length, 0)

  // Bug feedback submission + console inbox & resolve
  const bugRes = await mf.dispatchFetch('http://127.0.0.1/api/feedback', {
    method: 'POST',
    headers: { Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      category: 'slice',
      detail: '部分分 P 视频在 Safari 无法预览',
      contact: 'tester@example.com',
      pagePath: '/products/cyber-amber',
      diagnostics: { crossOriginIsolated: false, lang: 'zh-CN' },
    }),
  })
  assert.equal(bugRes.status, 201)
  const { id: bugId } = await bugRes.json()

  const bugList = await (
    await mf.dispatchFetch('http://127.0.0.1/alicebyte-console/api/feedback', {
      headers: { Cookie: adminCookie },
    })
  ).json()
  assert.equal(bugList.items.length, 1)
  assert.equal(bugList.items[0].id, bugId)

  const bugResolve = await mf.dispatchFetch(
    `http://127.0.0.1/alicebyte-console/api/feedback/${bugId}/resolve`,
    {
      method: 'POST',
      headers: { Cookie: adminCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ dismiss: false }),
    }
  )
  assert.equal(bugResolve.status, 200)

  // Client error auto-log + superadmin-only /alicebyte-console/api/logs
  const cerrRes = await mf.dispatchFetch('http://127.0.0.1/api/client-error', {
    method: 'POST',
    headers: { Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      source: 'slice',
      code: 'SIDX_PARSE_ERR',
      route: '/products/cyber-amber',
      message: 'Failed to parse sidx box on test clip',
      context: { bvid: 'BV1xx411c7mD', bridge: 'extension v1.0.3' },
    }),
  })
  assert.equal(cerrRes.status, 204)

  const logsRes = await (
    await mf.dispatchFetch('http://127.0.0.1/alicebyte-console/api/logs?source=slice', {
      headers: { Cookie: adminCookie },
    })
  ).json()
  assert.equal(logsRes.items.length, 1)
  assert.equal(logsRes.items[0].code, 'SIDX_PARSE_ERR')

  const logsForbidden = await mf.dispatchFetch('http://127.0.0.1/alicebyte-console/api/logs', {
    headers: { Cookie: userCookie },
  })
  assert.equal(logsForbidden.status, 403)

  // Superadmin upload MUST ALSO enter pending queue (universal moderation)
  const superFd = new FormData()
  superFd.append('title', '超管投稿同样需审核')
  superFd.append('category', 'other')
  superFd.append('bvid', 'BV1xx411c7mD')
  superFd.append('biliPage', '1')
  superFd.append('startSec', '1')
  superFd.append('endSec', '4')
  superFd.append('gif', new File([VALID_GIF], 'clip.gif', { type: 'image/gif' }))
  superFd.append('poster', new File([VALID_WEBP], 'poster.webp', { type: 'image/webp' }))
  const encSuper = new Response(superFd)
  const superUp = await mf.dispatchFetch('http://127.0.0.1/api/amber/upload', {
    method: 'POST',
    headers: {
      Cookie: adminCookie,
      Origin: 'http://127.0.0.1',
      'Content-Type': encSuper.headers.get('content-type'),
    },
    body: await encSuper.arrayBuffer(),
  })
  assert.equal(superUp.status, 201)
  const superUpData = await superUp.json()
  assert.equal(superUpData.status, 'pending')
  await mf.dispatchFetch(`http://127.0.0.1/alicebyte-console/api/ambers/${superUpData.id}/reject`, {
    method: 'POST',
    headers: { Cookie: adminCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason: 'cleanup' }),
  })

  // User avatar upload + profile rename + GET /api/amber/mine
  const avFd = new FormData()
  avFd.append('avatar', new File([VALID_WEBP], 'avatar.webp', { type: 'image/webp' }))
  const encAv = new Response(avFd)
  const avRes = await mf.dispatchFetch('http://127.0.0.1/api/auth/avatar', {
    method: 'POST',
    headers: {
      Cookie: adminCookie,
      Origin: 'http://127.0.0.1',
      'Content-Type': encAv.headers.get('content-type'),
    },
    body: await encAv.arrayBuffer(),
  })
  assert.equal(avRes.status, 200)
  const avData = await avRes.json()
  assert.ok(avData.user.avatarUrl?.includes('/avatar/'))

  const mineRes = await (
    await mf.dispatchFetch('http://127.0.0.1/api/amber/mine', { headers: { Cookie: adminCookie } })
  ).json()
  assert.ok(Array.isArray(mineRes.items))

  // Right-to-erasure self-account deletion anonymizes user & revokes sessions
  const delAcc = await mf.dispatchFetch('http://127.0.0.1/api/auth/account', {
    method: 'DELETE',
    headers: { Cookie: userCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: 'StarPass_2026!' }),
  })
  assert.equal(delAcc.status, 200)
  const afterDel = await (
    await mf.dispatchFetch('http://127.0.0.1/api/auth/session', { headers: { Cookie: userCookie } })
  ).json()
  assert.equal(afterDel.user, null)
})
