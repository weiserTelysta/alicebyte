import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { after, before, test } from 'node:test'
import { Miniflare } from 'miniflare'

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
function generateTestTotp(secretBase32, nowSec = Math.floor(Date.now() / 1000)) {
  const clean = secretBase32.toUpperCase().replace(/[^A-Z2-7]/g, '')
  const bytes = []
  let bits = 0
  let value = 0
  for (const ch of clean) {
    value = (value << 5) | B32.indexOf(ch)
    bits += 5
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  const step = Math.floor(nowSec / 30)
  const msg = Buffer.alloc(8)
  msg.writeUInt32BE(Math.floor(step / 0x100000000), 0)
  msg.writeUInt32BE(step >>> 0, 4)
  const digest = createHmac('sha1', Buffer.from(bytes)).update(msg).digest()
  const offset = digest[digest.length - 1] & 0x0f
  const bin =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff)
  return String(bin % 1_000_000).padStart(6, '0')
}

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

// Minimal valid JPEG header (Safari/iOS fallback poster)
const VALID_JPEG = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46,
  0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01,
  0x00, 0x01, 0x00, 0x00, 0xff, 0xd9,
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
  const sql10 = await readFile('migrations/0010_zones_security_revisions.sql', 'utf8')
  const sql11 = await readFile('migrations/0011_zone_heat.sql', 'utf8')
  const sql12 = await readFile('migrations/0012_user_upload_quota.sql', 'utf8')
  const sql13 = await readFile('migrations/0013_mfa_attempts.sql', 'utf8')
  const sql14 = await readFile('migrations/0014_announcements_and_messages.sql', 'utf8')
  await db.exec(stripComments(sql1))
  await db.exec(stripComments(sql2))
  await db.exec(stripComments(sql3))
  await db.exec(stripComments(sql4))
  await db.exec(stripComments(sql5))
  await db.exec(stripComments(sql6))
  await db.exec(stripComments(sql7))
  await db.exec(stripComments(sql8))
  await db.exec(stripComments(sql9))
  await db.exec(stripComments(sql10))
  await db.exec(stripComments(sql11))
  await db.exec(stripComments(sql12))
  await db.exec(stripComments(sql13))
  await db.exec(stripComments(sql14))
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
  let adminCookie = extractCookies(adminLogin)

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

  // Run rolling score cron (hot_score is also refreshed immediately on like, so delta may be 0 or 1)
  const cronRes = await mf.dispatchFetch('http://127.0.0.1/__test/cron-rank', { method: 'POST' })
  assert.ok((await cronRes.json()).updated >= 0)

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
  assert.ok(shareHtml.includes('<a class="pill cat" href="/products/cyber-amber/gallery?category=game"'))
  assert.ok(shareHtml.includes('/products/cyber-amber/guides/bilibili-to-gif'))
  assert.ok(!shareHtml.includes('application/rss+xml'))

  const rssRes = await mf.dispatchFetch('http://127.0.0.1/feed.xml')
  assert.equal(rssRes.status, 200)
  assert.match(rssRes.headers.get('content-type') || '', /application\/rss\+xml/)
  const rssXml = await rssRes.text()
  assert.ok(rssXml.includes('<rss version="2.0"'))
  assert.ok(rssXml.includes('<dc:creator>'))
  assert.ok(!rssXml.includes('<author>'))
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
  // Soft-deleted files land in STAGING_BUCKET/trash/ for 30-day recovery
  const trashListRes = await (
    await mf.dispatchFetch('http://127.0.0.1/alicebyte-console/api/trash', {
      headers: { Cookie: adminCookie },
    })
  ).json()
  assert.equal(trashListRes.items.length, 1)
  assert.equal(trashListRes.items[0].id, amberId)

  const feedFinal = await (await mf.dispatchFetch('http://127.0.0.1/api/amber/feed')).json()
  assert.equal(feedFinal.items.length, 0)

  // 1-click restore from 30-day trash brings media back to PUBLIC_BUCKET and live feed
  const restoreRes = await mf.dispatchFetch(
    `http://127.0.0.1/alicebyte-console/api/ambers/${amberId}/restore`,
    {
      method: 'POST',
      headers: { Cookie: adminCookie, Origin: 'http://127.0.0.1' },
    }
  )
  assert.equal(restoreRes.status, 200)
  assert.equal((await pub.list()).objects.length, 2)
  const feedRestored = await (await mf.dispatchFetch('http://127.0.0.1/api/amber/feed')).json()
  assert.equal(feedRestored.items.length, 1)
  assert.equal(feedRestored.items[0].id, amberId)

  // Takedown again so subsequent staging orphan check starts clean after clearing trash
  await mf.dispatchFetch(`http://127.0.0.1/alicebyte-console/api/ambers/${amberId}/takedown`, {
    method: 'POST',
    headers: { Cookie: adminCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason: '版权方确认下架' }),
  })
  // Clear trash objects before checking orphan pending/ cleanup below
  for (const obj of (await staging.list({ prefix: 'trash/' })).objects) {
    await staging.delete(obj.key)
  }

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
  assert.equal((await staging.list({ prefix: 'pending/' })).objects.length, 0)
  assert.equal((await staging.list({ prefix: 'backups/' })).objects.length, 1)

  // Superadmin's 24h absolute session was purged by the +25h cleanup; re-authenticate cleanly
  const expiredCheck = await mf.dispatchFetch('http://127.0.0.1/alicebyte-console/api/feedback', {
    headers: { Cookie: adminCookie },
  })
  assert.equal(expiredCheck.status, 401)
  const adminRelogin = await mf.dispatchFetch('http://127.0.0.1/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'http://127.0.0.1' },
    body: JSON.stringify({ email: 'weiser@telysta.com', password: 'OwnerSecretPass_2026!' }),
  })
  adminCookie = extractCookies(adminRelogin)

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

test('Themed zones (dual-track + Bilibili linkage + immutable rollback), /z/<slug> SSR, optional TOTP 2FA, step-up sudo, cold backup & circuit breaker', async () => {
  // Fresh superadmin login (grants 5m sudo_until)
  const adminLogin = await mf.dispatchFetch('http://127.0.0.1/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'http://127.0.0.1' },
    body: JSON.stringify({ email: 'weiser@telysta.com', password: 'OwnerSecretPass_2026!' }),
  })
  assert.equal(adminLogin.status, 200)
  let adminCookie = extractCookies(adminLogin)

  // Non-superadmin moderator login (alice2@example.com)
  const modLogin = await mf.dispatchFetch('http://127.0.0.1/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'http://127.0.0.1' },
    body: JSON.stringify({ email: 'alice2@example.com', password: 'StarPass_2026!' }),
  })
  const modCookie = extractCookies(modLogin)

  // Regular admin CAN list active zones for curation, CANNOT create zones or access /api/security/status
  const modZoneList = await mf.dispatchFetch('http://127.0.0.1/alicebyte-console/api/zones', {
    headers: { Cookie: modCookie },
  })
  assert.equal(modZoneList.status, 200)
  const modZoneCreateForbid = await mf.dispatchFetch('http://127.0.0.1/alicebyte-console/api/zones', {
    method: 'POST',
    headers: { Cookie: modCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
    body: JSON.stringify({ slug: 'illegal', nameZh: '越权专题' }),
  })
  assert.equal(modZoneCreateForbid.status, 403)
  const modSecForbid = await mf.dispatchFetch('http://127.0.0.1/alicebyte-console/api/security/status', {
    headers: { Cookie: modCookie },
  })
  assert.equal(modSecForbid.status, 403)

  // Expire superadmin sudo_until in D1 to verify Step-Up Sudo blocks zone creation until re-verified
  await db.prepare('UPDATE sessions SET sudo_until = 0').run()
  const needSudoRes = await mf.dispatchFetch('http://127.0.0.1/alicebyte-console/api/zones', {
    method: 'POST',
    headers: { Cookie: adminCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
    body: JSON.stringify({ slug: 'sf6', nameZh: '街霸 6' }),
  })
  assert.equal(needSudoRes.status, 403)
  assert.equal((await needSudoRes.json()).code, 'STEP_UP_REQUIRED')

  // Re-verify step-up sudo with current password
  const sudoGrant = await mf.dispatchFetch('http://127.0.0.1/alicebyte-console/api/security/sudo', {
    method: 'POST',
    headers: { Cookie: adminCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: 'OwnerSecretPass_2026!' }),
  })
  assert.equal(sudoGrant.status, 200)

  // Create themed zone "sf6" with EMPTY matchTags [] to prove automatic nameZh ("街霸6") & slug ("sf6") matching!
  const createZoneRes = await mf.dispatchFetch('http://127.0.0.1/alicebyte-console/api/zones', {
    method: 'POST',
    headers: { Cookie: adminCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      slug: 'sf6',
      nameZh: '街霸6',
      nameEn: 'Street Fighter 6',
      nameJa: 'スト6',
      taglineZh: '格斗名场面与读秒反杀',
      noticeZh: '带 #街霸6 标签自动收录',
      baseCategory: 'game',
      accentHex: '#566fe0',
      matchTags: [],
      subTags: [],
      sortOrder: 10,
      isFeatured: true,
    }),
  })
  assert.equal(createZoneRes.status, 201)
  const { item: sf6 } = await createZoneRes.json()
  assert.equal(sf6.slug, 'sf6')
  assert.equal(sf6.currentRev, 1)

  // Upload and approve an amber tagged #街霸6 -> auto-aggregates into sf6 zone!
  const fd = new FormData()
  fd.append('title', '梅原大吾 Evo Moment 37')
  fd.append('category', 'game')
  fd.append('bvid', 'BV1xx411c7mD')
  fd.append('biliPage', '1')
  fd.append('startSec', '30')
  fd.append('endSec', '35')
  fd.append('tags', '["街霸6","立回"]')
  fd.append('gif', new File([VALID_GIF], 'sf6.gif', { type: 'image/gif' }))
  fd.append('poster', new File([VALID_WEBP], 'sf6.webp', { type: 'image/webp' }))
  const enc = new Response(fd)
  const upRes = await mf.dispatchFetch('http://127.0.0.1/api/amber/upload', {
    method: 'POST',
    headers: {
      Cookie: adminCookie,
      Origin: 'http://127.0.0.1',
      'Content-Type': enc.headers.get('content-type'),
    },
    body: await enc.arrayBuffer(),
  })
  assert.equal(upRes.status, 201)
  const { id: sfAmberId } = await upRes.json()
  const appRes = await mf.dispatchFetch(
    `http://127.0.0.1/alicebyte-console/api/ambers/${sfAmberId}/approve`,
    {
      method: 'POST',
      headers: { Cookie: adminCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    }
  )
  assert.equal(appRes.status, 200)

  // Public /api/zones?category=game highlights sf6 as linkedToCategory = true with amberCount = 1
  const pubZones = await (
    await mf.dispatchFetch('http://127.0.0.1/api/zones?category=game')
  ).json()
  assert.equal(pubZones.items.length, 1)
  assert.equal(pubZones.items[0].slug, 'sf6')
  assert.equal(pubZones.items[0].linkedToCategory, true)
  assert.equal(pubZones.items[0].amberCount, 1)

  // Auto-aggregated feed for ?zone=sf6 includes sfAmberId; subTag filter (#立回) works
  const zFeed = await (
    await mf.dispatchFetch('http://127.0.0.1/api/amber/feed?zone=sf6&hashtag=' + encodeURIComponent('立回'))
  ).json()
  assert.equal(zFeed.items.length, 1)
  assert.equal(zFeed.items[0].id, sfAmberId)
  assert.equal(zFeed.items[0].isPinnedInZone, false)

  // Manual pin -> isPinnedInZone = true
  const pinRes = await mf.dispatchFetch(
    `http://127.0.0.1/alicebyte-console/api/zones/${sf6.id}/ambers`,
    {
      method: 'POST',
      headers: { Cookie: adminCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ amberId: sfAmberId, mode: 'include', isPinned: true }),
    }
  )
  assert.equal(pinRes.status, 200)
  const zFeedPinned = await (
    await mf.dispatchFetch('http://127.0.0.1/api/amber/feed?zone=sf6')
  ).json()
  assert.equal(zFeedPinned.items[0].isPinnedInZone, true)

  // Manual exclude overrides tag match; deleting override restores auto-match
  await mf.dispatchFetch(`http://127.0.0.1/alicebyte-console/api/zones/${sf6.id}/ambers`, {
    method: 'POST',
    headers: { Cookie: adminCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
    body: JSON.stringify({ amberId: sfAmberId, mode: 'exclude' }),
  })
  const zFeedEx = await (await mf.dispatchFetch('http://127.0.0.1/api/amber/feed?zone=sf6')).json()
  assert.equal(zFeedEx.items.length, 0)

  await mf.dispatchFetch(
    `http://127.0.0.1/alicebyte-console/api/zones/${sf6.id}/ambers/${sfAmberId}`,
    {
      method: 'DELETE',
      headers: { Cookie: adminCookie, Origin: 'http://127.0.0.1' },
    }
  )
  const zFeedBack = await (await mf.dispatchFetch('http://127.0.0.1/api/amber/feed?zone=sf6')).json()
  assert.equal(zFeedBack.items.length, 1)

  // Edge SSR /z/sf6 page + /sitemaps/ambers.xml inclusion
  const zPageRes = await mf.dispatchFetch('http://127.0.0.1/z/sf6')
  assert.equal(zPageRes.status, 200)
  const zHtml = await zPageRes.text()
  assert.ok(zHtml.includes('rel="canonical" href="http://127.0.0.1/z/sf6"'))
  assert.ok(zHtml.includes('CollectionPage'))
  assert.ok(zHtml.includes('街霸6'))
  const smXml = await (await mf.dispatchFetch('http://127.0.0.1/sitemaps/ambers.xml')).text()
  assert.ok(smXml.includes('/z/sf6'))

  // Author / staff can toggle zoneSlugs directly via PATCH /api/amber/:id (unchecking auto-matched zone excludes it cleanly!)
  const patchRemoveZone = await mf.dispatchFetch(`http://127.0.0.1/api/amber/${sfAmberId}`, {
    method: 'PATCH',
    headers: { Cookie: modCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
    body: JSON.stringify({ zoneSlugs: [] }),
  })
  assert.equal(patchRemoveZone.status, 200)
  assert.deepEqual((await patchRemoveZone.json()).item.zoneSlugs, [])
  assert.equal(
    (await (await mf.dispatchFetch('http://127.0.0.1/api/amber/feed?zone=sf6')).json()).items.length,
    0
  )

  const patchRestoreZone = await mf.dispatchFetch(`http://127.0.0.1/api/amber/${sfAmberId}`, {
    method: 'PATCH',
    headers: { Cookie: modCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
    body: JSON.stringify({ zoneSlugs: ['sf6'] }),
  })
  assert.equal(patchRestoreZone.status, 200)
  assert.deepEqual((await patchRestoreZone.json()).item.zoneSlugs, ['sf6'])

  // Update zone (v2) then 1-click atomic rollback to v1 -> produces v3 preserving full history
  const updRes = await mf.dispatchFetch(`http://127.0.0.1/alicebyte-console/api/zones/${sf6.id}`, {
    method: 'PATCH',
    headers: { Cookie: adminCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
    body: JSON.stringify({ nameZh: '街霸 6（误改名称）', summary: '测试修改' }),
  })
  assert.equal(updRes.status, 200)
  assert.equal((await updRes.json()).item.currentRev, 2)

  const rbRes = await mf.dispatchFetch(
    `http://127.0.0.1/alicebyte-console/api/zones/${sf6.id}/rollback`,
    {
      method: 'POST',
      headers: { Cookie: adminCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetRev: 1 }),
    }
  )
  assert.equal(rbRes.status, 200)
  const rbData = await rbRes.json()
  assert.equal(rbData.item.nameZh, '街霸6')
  assert.equal(rbData.item.currentRev, 3)

  const revs = await (
    await mf.dispatchFetch(`http://127.0.0.1/alicebyte-console/api/zones/${sf6.id}/revisions`, {
      headers: { Cookie: adminCookie },
    })
  ).json()
  assert.equal(revs.items.length, 3)
  assert.equal(revs.items[0].action, 'rollback')
  assert.equal(revs.items[0].restored_from_rev, 1)

  // Daily R2 NDJSON cold backup excludes secrets
  const coldRes = await mf.dispatchFetch('http://127.0.0.1/alicebyte-console/api/security/cold-backup', {
    method: 'POST',
    headers: { Cookie: adminCookie, Origin: 'http://127.0.0.1' },
  })
  assert.equal(coldRes.status, 200)
  const coldData = await coldRes.json()
  assert.ok(coldData.key.startsWith('backups/'))
  const coldObj = await staging.get(coldData.key)
  assert.ok(coldObj)
  const coldText = await coldObj.text()
  assert.ok(coldText.includes('"table":"zones"'))
  assert.ok(!coldText.includes('scrypt-v1'))

  // Optional Bitwarden-compatible TOTP 2FA: setup -> confirm -> login ticket -> recovery code -> anti-replay -> disable
  const setupMfa = await (
    await mf.dispatchFetch('http://127.0.0.1/alicebyte-console/api/security/mfa/setup', {
      method: 'POST',
      headers: { Cookie: adminCookie, Origin: 'http://127.0.0.1' },
    })
  ).json()
  assert.ok(setupMfa.secret && setupMfa.otpauthUri.startsWith('otpauth://totp/'))

  const totpCode = generateTestTotp(setupMfa.secret)
  const confirmMfa = await mf.dispatchFetch('http://127.0.0.1/alicebyte-console/api/security/mfa/confirm', {
    method: 'POST',
    headers: { Cookie: adminCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: totpCode }),
  })
  assert.equal(confirmMfa.status, 200)
  const { recoveryCodes } = await confirmMfa.json()
  assert.equal(recoveryCodes.length, 10)

  // Fresh login now returns mfaRequired + mfaTicket
  const mfaLoginRes = await mf.dispatchFetch('http://127.0.0.1/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'http://127.0.0.1' },
    body: JSON.stringify({ email: 'weiser@telysta.com', password: 'OwnerSecretPass_2026!' }),
  })
  assert.equal(mfaLoginRes.status, 200)
  const mfaPrompt = await mfaLoginRes.json()
  assert.equal(mfaPrompt.mfaRequired, true)
  assert.ok(mfaPrompt.mfaTicket)

  // Verify with recovery code #0 succeeds & burns it
  const mfaVerify = await mf.dispatchFetch('http://127.0.0.1/api/auth/mfa-verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'http://127.0.0.1' },
    body: JSON.stringify({ ticket: mfaPrompt.mfaTicket, code: recoveryCodes[0] }),
  })
  assert.equal(mfaVerify.status, 200)
  adminCookie = extractCookies(mfaVerify)

  // Same recovery code CANNOT be reused on next login
  const mfaLogin2 = await (
    await mf.dispatchFetch('http://127.0.0.1/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://127.0.0.1' },
      body: JSON.stringify({ email: 'weiser@telysta.com', password: 'OwnerSecretPass_2026!' }),
    })
  ).json()
  const replayFail = await mf.dispatchFetch('http://127.0.0.1/api/auth/mfa-verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'http://127.0.0.1' },
    body: JSON.stringify({ ticket: mfaLogin2.mfaTicket, code: recoveryCodes[0] }),
  })
  assert.equal(replayFail.status, 401)

  // Disable optional 2FA cleanly
  const disableMfa = await mf.dispatchFetch('http://127.0.0.1/alicebyte-console/api/security/mfa/disable', {
    method: 'POST',
    headers: { Cookie: adminCookie, Origin: 'http://127.0.0.1' },
  })
  assert.equal(disableMfa.status, 200)

  // Per-user daily upload quota (default 10/day, admin-adjustable without dropping active session)
  const quotaUser = await registerUser('quota@example.com', '额度测试', 'QuotaPass_2026!')
  const sessBefore = await (
    await mf.dispatchFetch('http://127.0.0.1/api/auth/session', { headers: { Cookie: quotaUser.cookie } })
  ).json()
  assert.equal(sessBefore.user.dailyUploadLimit, 10)
  assert.equal(sessBefore.user.todayUploadCount, 0)

  const setQuota1 = await mf.dispatchFetch(
    `http://127.0.0.1/alicebyte-console/api/users/${sessBefore.user.id}`,
    {
      method: 'PATCH',
      headers: { Cookie: adminCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ dailyUploadLimit: 1 }),
    }
  )
  assert.equal(setQuota1.status, 200)
  assert.equal((await setQuota1.json()).dailyUploadLimit, 1)

  const postQuotaUpload = async (title) => {
    const fd = new FormData()
    fd.append('title', title)
    fd.append('bvid', 'BV1xx411c7mD')
    fd.append('biliPage', '1')
    fd.append('startSec', '1')
    fd.append('endSec', '4')
    fd.append('preset', 'amber')
    fd.append('category', 'game')
    fd.append('gif', new File([VALID_GIF], 'q.gif', { type: 'image/gif' }))
    fd.append('poster', new File([VALID_WEBP], 'q.webp', { type: 'image/webp' }))
    const enc = new Response(fd)
    return mf.dispatchFetch('http://127.0.0.1/api/amber/upload', {
      method: 'POST',
      headers: {
        Cookie: quotaUser.cookie,
        Origin: 'http://127.0.0.1',
        'Content-Type': enc.headers.get('content-type'),
      },
      body: await enc.arrayBuffer(),
    })
  }
  const qUp1 = await postQuotaUpload('额度第 1 枚')
  assert.equal(qUp1.status, 201)

  const qUp2 = await postQuotaUpload('额度第 2 枚应被拦')
  assert.equal(qUp2.status, 429)
  assert.equal((await qUp2.json()).code, 'UPLOAD_QUOTA_EXCEEDED')

  // Raising quota to 3 immediately unblocks without forcing re-login
  const setQuota3 = await mf.dispatchFetch(
    `http://127.0.0.1/alicebyte-console/api/users/${sessBefore.user.id}`,
    {
      method: 'PATCH',
      headers: { Cookie: adminCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ dailyUploadLimit: 3 }),
    }
  )
  assert.equal(setQuota3.status, 200)
  const qUp3 = await postQuotaUpload('提额后第 2 枚')
  assert.equal(qUp3.status, 201)
  const { id: pendingBoostId } = await qUp3.json()

  // P1-4 regression: boost { hidden: false } MUST NOT approve a pending amber
  const badBoost = await mf.dispatchFetch(
    `http://127.0.0.1/alicebyte-console/api/ambers/${pendingBoostId}/boost`,
    {
      method: 'PATCH',
      headers: { Cookie: adminCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ boostFactor: 1.5, hidden: false }),
    }
  )
  assert.equal(badBoost.status, 409)
  assert.equal((await badBoost.json()).code, 'INVALID_STATE_TRANSITION')

  // P1-1 regression: Safari/iOS JPEG poster upload + approve preserves .jpg and serves image/jpeg
  const safariFd = new FormData()
  safariFd.append('title', 'Safari iOS 封面测试')
  safariFd.append('category', 'game')
  safariFd.append('bvid', 'BV1xx411c7mD')
  safariFd.append('startSec', '0')
  safariFd.append('endSec', '3')
  safariFd.append('gif', new Blob([VALID_GIF], { type: 'image/gif' }), 'ios.gif')
  safariFd.append('poster', new Blob([VALID_JPEG], { type: 'image/jpeg' }), 'poster.jpg')
  const safariEnc = new Response(safariFd)
  const safariUp = await mf.dispatchFetch('http://127.0.0.1/api/amber/upload', {
    method: 'POST',
    headers: {
      Cookie: quotaUser.cookie,
      Origin: 'http://127.0.0.1',
      'Content-Type': safariEnc.headers.get('content-type'),
    },
    body: await safariEnc.arrayBuffer(),
  })
  assert.equal(safariUp.status, 201)
  const { id: safariAmberId } = await safariUp.json()
  const safariApprove = await mf.dispatchFetch(
    `http://127.0.0.1/alicebyte-console/api/ambers/${safariAmberId}/approve`,
    {
      method: 'POST',
      headers: { Cookie: adminCookie, Origin: 'http://127.0.0.1' },
    }
  )
  assert.equal(safariApprove.status, 200)
  const safariMedia = await mf.dispatchFetch(
    `http://127.0.0.1/api/media/amber/${safariAmberId}-1.jpg?dl=1&name=evil.html`
  )
  assert.equal(safariMedia.status, 200)
  assert.equal(safariMedia.headers.get('content-type'), 'image/jpeg')
  assert.match(safariMedia.headers.get('content-disposition') || '', /filename="evil\.jpg"/)

  // P0-2 regression: superadmin is NOT blocked at 10/day by legacy UTC rate_buckets
  for (let i = 1; i <= 11; i++) {
    const fd = new FormData()
    fd.append('title', `超管不限额 #${i}`)
    fd.append('category', 'game')
    fd.append('bvid', 'BV1xx411c7mD')
    fd.append('startSec', '0')
    fd.append('endSec', '2')
    fd.append('gif', new Blob([VALID_GIF], { type: 'image/gif' }), `s${i}.gif`)
    fd.append('poster', new Blob([VALID_WEBP], { type: 'image/webp' }), 'poster.webp')
    const enc = new Response(fd)
    const r = await mf.dispatchFetch('http://127.0.0.1/api/amber/upload', {
      method: 'POST',
      headers: {
        Cookie: adminCookie,
        Origin: 'http://127.0.0.1',
        'Content-Type': enc.headers.get('content-type'),
      },
      body: await enc.arrayBuffer(),
    })
    assert.equal(r.status, 201, `superadmin upload #${i} should succeed`)
  }

  // P1-4 regression: author PATCH zoneSlugs: [] then [slug] MUST NOT clear staff exclude row
  const exclZone = await (
    await mf.dispatchFetch('http://127.0.0.1/alicebyte-console/api/zones', {
      method: 'POST',
      headers: { Cookie: adminCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ slug: 'staff-excl-test', nameZh: '屏蔽回归测试' }),
    })
  ).json()
  await mf.dispatchFetch(`http://127.0.0.1/alicebyte-console/api/zones/${exclZone.item.id}/ambers`, {
    method: 'POST',
    headers: { Cookie: adminCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
    body: JSON.stringify({ amberId: safariAmberId, mode: 'exclude' }),
  })
  await mf.dispatchFetch(`http://127.0.0.1/api/amber/${safariAmberId}`, {
    method: 'PATCH',
    headers: { Cookie: quotaUser.cookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
    body: JSON.stringify({ zoneSlugs: [] }),
  })
  const tryRejoin = await (
    await mf.dispatchFetch(`http://127.0.0.1/api/amber/${safariAmberId}`, {
      method: 'PATCH',
      headers: { Cookie: quotaUser.cookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ zoneSlugs: ['staff-excl-test'] }),
    })
  ).json()
  assert.ok(!tryRejoin.item.zoneSlugs.includes('staff-excl-test'))

  // P1-3 regression: 5 wrong Sudo attempts lock out superadmin sudo for 15 minutes
  for (let i = 1; i <= 5; i++) {
    const badSudo = await mf.dispatchFetch('http://127.0.0.1/alicebyte-console/api/security/sudo', {
      method: 'POST',
      headers: { Cookie: adminCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'WrongPassword_999!' }),
    })
    assert.equal(badSudo.status, 401)
  }
  const lockedSudo = await mf.dispatchFetch('http://127.0.0.1/alicebyte-console/api/security/sudo', {
    method: 'POST',
    headers: { Cookie: adminCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: 'WrongPassword_999!' }),
  })
  assert.equal(lockedSudo.status, 429)
  assert.equal((await lockedSudo.json()).code, 'SUDO_LOCKED')

  // 7-day rolling zone heat ranking + superadmin 2-zone pin cap
  const pinZ1 = await mf.dispatchFetch('http://127.0.0.1/alicebyte-console/api/zones', {
    method: 'POST',
    headers: { Cookie: adminCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
    body: JSON.stringify({ slug: 'pin-heat-1', nameZh: '热度置顶一', isPinned: true }),
  })
  assert.equal(pinZ1.status, 201)
  const pinZ2 = await mf.dispatchFetch('http://127.0.0.1/alicebyte-console/api/zones', {
    method: 'POST',
    headers: { Cookie: adminCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
    body: JSON.stringify({ slug: 'pin-heat-2', nameZh: '热度置顶二', isPinned: true }),
  })
  assert.equal(pinZ2.status, 201)
  const pinZ3 = await mf.dispatchFetch('http://127.0.0.1/alicebyte-console/api/zones', {
    method: 'POST',
    headers: { Cookie: adminCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
    body: JSON.stringify({ slug: 'pin-heat-3', nameZh: '超限置顶三', isPinned: true }),
  })
  assert.equal(pinZ3.status, 400)
  assert.equal((await pinZ3.json()).code, 'ZONE_PIN_LIMIT')

  const rankedZonesRes = await (
    await mf.dispatchFetch('http://127.0.0.1/api/zones?sort=heat')
  ).json()
  assert.ok(rankedZonesRes.items.length >= 2)
  assert.equal(rankedZonesRes.items[0].heatRank, 1)
  assert.equal(rankedZonesRes.items[0].isPinned, true)
  assert.equal(rankedZonesRes.items[1].isPinned, true)
  assert.equal(typeof rankedZonesRes.items[0].heatScore, 'number')

  const searchZonesRes = await (
    await mf.dispatchFetch('http://127.0.0.1/api/zones?q=%E7%83%AD%E5%BA%A6%E7%BD%AE%E9%A1%B6%E4%B8%80')
  ).json()
  assert.equal(searchZonesRes.items.length, 1)
  assert.equal(searchZonesRes.items[0].slug, 'pin-heat-1')

  // Hourly destructive circuit breaker: 4th zone archive in 1 hour -> 429 CIRCUIT_BREAKER_TRIGGERED
  for (let i = 1; i <= 4; i++) {
    const cz = await (
      await mf.dispatchFetch('http://127.0.0.1/alicebyte-console/api/zones', {
        method: 'POST',
        headers: { Cookie: adminCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug: `cb-zone-${i}`, nameZh: `熔断测试 ${i}` }),
      })
    ).json()
    const arch = await mf.dispatchFetch(
      `http://127.0.0.1/alicebyte-console/api/zones/${cz.item.id}`,
      {
        method: 'PATCH',
        headers: { Cookie: adminCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'archived' }),
      }
    )
    if (i <= 3) assert.equal(arch.status, 200)
    else {
      assert.equal(arch.status, 429)
      assert.equal((await arch.json()).code, 'CIRCUIT_BREAKER_TRIPPED')
    }
  }

  // 1-click revoke-all immediately invalidates all sessions for the user
  const revAll = await mf.dispatchFetch('http://127.0.0.1/api/auth/revoke-all', {
    method: 'POST',
    headers: { Cookie: adminCookie, Origin: 'http://127.0.0.1' },
  })
  assert.equal(revAll.status, 200)
  const afterRev = await (
    await mf.dispatchFetch('http://127.0.0.1/api/auth/session', { headers: { Cookie: adminCookie } })
  ).json()
  assert.equal(afterRev.user, null)

  // GET /api/amber/bili-meta validates BV format cleanly
  const badMeta = await mf.dispatchFetch('http://127.0.0.1/api/amber/bili-meta?bvid=invalid')
  assert.equal(badMeta.status, 400)
  assert.equal((await badMeta.json()).code, 'BVID_INVALID')
})

test('Engagement-driven 7d ranking, 72h isFresh, isFeatured badge, showcase dedupe, admin messages & superadmin announcements', async () => {
  // Fresh superadmin login (test 4 revoked sessions at the end)
  const superLoginRes = await mf.dispatchFetch('http://127.0.0.1/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'http://127.0.0.1' },
    body: JSON.stringify({ email: 'weiser@telysta.com', password: 'OwnerSecretPass_2026!' }),
  })
  assert.equal(superLoginRes.status, 200)
  let superCookie = extractCookies(superLoginRes)
  const superLoginBody = await superLoginRes.json()
  if (superLoginBody.mfaRequired && superLoginBody.mfaTicket) {
    await db
      .prepare('UPDATE user_mfa SET enabled = 0 WHERE user_id IN (SELECT id FROM users WHERE email = ?1)')
      .bind('weiser@telysta.com')
      .run()
    const retryLogin = await mf.dispatchFetch('http://127.0.0.1/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://127.0.0.1' },
      body: JSON.stringify({ email: 'weiser@telysta.com', password: 'OwnerSecretPass_2026!' }),
    })
    assert.equal(retryLogin.status, 200)
    superCookie = extractCookies(retryLogin)
  }

  // Register a regular user and an admin user
  const regular = await registerUser('regular-msg@example.com', '普通小珀', 'RegularPass!2026')
  assert.equal(regular.res.status, 200)
  const mod = await registerUser('mod-msg@example.com', '值班助手', 'ModPass!2026')
  assert.equal(mod.res.status, 200)
  await db.prepare("UPDATE users SET role = 'admin' WHERE email = ?1").bind('mod-msg@example.com').run()

  // Seed 4 approved ambers with controlled timestamps & likes to verify 7d hot ranking + 72h isFresh + isFeatured + showcase dedupe
  const nowSec = Math.floor(Date.now() / 1000)
  const authorRow = await db.prepare('SELECT id FROM users WHERE email = ?1').bind('regular-msg@example.com').first()
  const seedAmber = async ({ id, title, likeCount, approvedAt, boostFactor = 1.0 }) => {
    await db
      .prepare(
        `INSERT INTO ambers(
           id, author_id, title, category, caption, tags_json, bvid, bili_page, start_sec, end_sec,
           public_gif_key, public_poster_key, gif_bytes, poster_bytes, width, height, frame_count, duration_ms, preset,
           status, created_at, approved_at, updated_at, like_count, raw_impressions, weighted_impressions, boost_factor, hot_score
         ) VALUES(?1,?2,?3,'game','','[]','BV1KMNq6cE7m',1,0,5,?4,?5,1024,512,640,360,24,2000,'amber','approved',?6,?6,?6,?7,10,10,?8,0)`
      )
      .bind(id, authorRow.id, title, `amber/${id}.gif`, `amber/${id}.webp`, approvedAt, likeCount, boostFactor)
      .run()
  }
  await seedAmber({ id: 'rank_old_hot_1', title: '两天前十赞爆款', likeCount: 10, approvedAt: nowSec - 48 * 3600, boostFactor: 2.0 })
  await seedAmber({ id: 'rank_old_mid_2', title: '三天半五赞旧帖', likeCount: 5, approvedAt: nowSec - 80 * 3600, boostFactor: 1.0 })
  await seedAmber({ id: 'rank_new_zero_3', title: '刚发布零赞新帖', likeCount: 0, approvedAt: nowSec - 60, boostFactor: 1.0 })
  await seedAmber({ id: 'rank_new_zero_4', title: '一分钟前零赞帖', likeCount: 0, approvedAt: nowSec - 120, boostFactor: 1.0 })

  // Trigger superadmin score recomputation
  const recompRes = await mf.dispatchFetch('http://127.0.0.1/alicebyte-console/api/recompute-scores', {
    method: 'POST',
    headers: { Cookie: superCookie, Origin: 'http://127.0.0.1' },
  })
  assert.equal(recompRes.status, 200)

  // Verify 7d hot board: 10-like (48h) MUST beat 5-like (80h) MUST beat 0-like brand-new (1m)!
  const hot7d = await (await mf.dispatchFetch('http://127.0.0.1/api/amber/feed?sort=hot&period=7d')).json()
  const ids7d = hot7d.items.map((x) => x.id)
  assert.ok(ids7d.indexOf('rank_old_hot_1') < ids7d.indexOf('rank_old_mid_2'))
  assert.ok(ids7d.indexOf('rank_old_mid_2') < ids7d.indexOf('rank_new_zero_3'))
  // Featured flag & 72h pure isFresh rule
  const hot1 = hot7d.items.find((x) => x.id === 'rank_old_hot_1')
  const mid2 = hot7d.items.find((x) => x.id === 'rank_old_mid_2')
  const new3 = hot7d.items.find((x) => x.id === 'rank_new_zero_3')
  assert.equal(hot1.isFeatured, true)
  assert.equal(hot1.isFresh, true) // 48h < 72h
  assert.equal(mid2.isFeatured, false)
  assert.equal(mid2.isFresh, false) // 80h > 72h even though raw_impressions === 10 < 50!
  assert.equal(new3.isFresh, true)

  // Verify /api/amber/showcase: Row 1 hot (3), Row 2 latest (deduped from Row 1)
  const showcase = await (await mf.dispatchFetch('http://127.0.0.1/api/amber/showcase')).json()
  assert.equal(showcase.hot.length, 3)
  assert.equal(showcase.hot[0].id, 'rank_old_hot_1')
  const hotSet = new Set(showcase.hot.map((x) => x.id))
  for (const item of showcase.latest) {
    assert.equal(hotSet.has(item.id), false, 'Showcase row 2 must dedupe against row 1')
  }

  // Admin direct message: regular user 403, XSS/scheme injection rejected 400, admin succeeds 201
  const regMsgTry = await mf.dispatchFetch('http://127.0.0.1/alicebyte-console/api/messages', {
    method: 'POST',
    headers: { Cookie: regular.cookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
    body: JSON.stringify({ publicUid: regular.data.user.publicUid, title: 'Hack', body: 'Nope' }),
  })
  assert.equal(regMsgTry.status, 403)

  const xssLinkTry = await mf.dispatchFetch('http://127.0.0.1/alicebyte-console/api/messages', {
    method: 'POST',
    headers: { Cookie: mod.cookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      publicUid: regular.data.user.publicUid,
      title: '恶意链接测试',
      body: '内容',
      linkUrl: 'javascript:alert(1)',
    }),
  })
  assert.equal(xssLinkTry.status, 400)
  assert.equal((await xssLinkTry.json()).code, 'LINK_INVALID')

  const protoRelTry = await mf.dispatchFetch('http://127.0.0.1/alicebyte-console/api/messages', {
    method: 'POST',
    headers: { Cookie: mod.cookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      publicUid: regular.data.user.publicUid,
      title: '协议相对链接测试',
      body: '内容',
      linkUrl: '//evil.example/phish',
    }),
  })
  assert.equal(protoRelTry.status, 400)

  const backslashTry = await mf.dispatchFetch('http://127.0.0.1/alicebyte-console/api/messages', {
    method: 'POST',
    headers: { Cookie: mod.cookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      publicUid: regular.data.user.publicUid,
      title: '反斜杠开放重定向测试',
      body: '内容',
      linkUrl: '/\\evil.example/phish',
    }),
  })
  assert.equal(backslashTry.status, 400)
  assert.equal((await backslashTry.json()).code, 'LINK_INVALID')

  const sendMsgRes = await mf.dispatchFetch('http://127.0.0.1/alicebyte-console/api/messages', {
    method: 'POST',
    headers: { Cookie: mod.cookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      publicUid: regular.data.user.publicUid,
      title: '欢迎投稿赛博琥珀',
      body: '你的作品已进入精选候选，欢迎继续创作！',
      linkUrl: '/products/cyber-amber/gallery',
    }),
  })
  assert.equal(sendMsgRes.status, 201)

  // Sitewide announcements: admin 403, superadmin 201, public GET visible, bell dynamically merges
  const modAnnTry = await mf.dispatchFetch('http://127.0.0.1/alicebyte-console/api/announcements', {
    method: 'POST',
    headers: { Cookie: mod.cookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: '越权公告', body: '管理员不能发全站公告' }),
  })
  assert.equal(modAnnTry.status, 403)
  assert.equal((await modAnnTry.json()).code, 'SUPERADMIN_REQUIRED')

  const createAnnRes = await mf.dispatchFetch('http://127.0.0.1/alicebyte-console/api/announcements', {
    method: 'POST',
    headers: { Cookie: superCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: '扩展 v1.0.5 上线通知',
      body: '升级浏览器扩展即可自动识别所有 B 站视频分区。',
      level: 'notice',
      linkUrl: '/products/cyber-amber',
      expiresInHours: 72,
    }),
  })
  assert.equal(createAnnRes.status, 201)
  const annCreated = await createAnnRes.json()

  // Unauthenticated visitor sees active announcement via /api/announcements
  const pubAnn = await (await mf.dispatchFetch('http://127.0.0.1/api/announcements')).json()
  assert.equal(pubAnn.items.length, 1)
  assert.equal(pubAnn.items[0].id, annCreated.id)
  assert.equal(pubAnn.items[0].level, 'notice')

  // Recipient user sees BOTH direct admin_message AND dynamically merged announcement in /api/notifications
  const notifBefore = await (
    await mf.dispatchFetch('http://127.0.0.1/api/notifications', { headers: { Cookie: regular.cookie } })
  ).json()
  assert.equal(notifBefore.unreadCount, 2)
  assert.ok(notifBefore.items.some((n) => n.type === 'admin_message' && n.title === '欢迎投稿赛博琥珀'))
  assert.ok(notifBefore.items.some((n) => n.type === 'announcement' && n.id === annCreated.id))

  // Mark announcement read -> unreadCount drops from 2 to 1
  const readAnn = await mf.dispatchFetch('http://127.0.0.1/api/notifications/read', {
    method: 'POST',
    headers: { Cookie: regular.cookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: annCreated.id, kind: 'announcement' }),
  })
  assert.equal(readAnn.status, 200)
  assert.equal((await readAnn.json()).unreadCount, 1)

  // Mark all read -> unreadCount drops to 0
  const readAll = await mf.dispatchFetch('http://127.0.0.1/api/notifications/read', {
    method: 'POST',
    headers: { Cookie: regular.cookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  })
  assert.equal(readAll.status, 200)
  assert.equal((await readAll.json()).unreadCount, 0)

  // Superadmin archives announcement -> disappears from public /api/announcements immediately
  const archAnn = await mf.dispatchFetch(
    `http://127.0.0.1/alicebyte-console/api/announcements/${annCreated.id}`,
    {
      method: 'PATCH',
      headers: { Cookie: superCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'archived' }),
    }
  )
  assert.equal(archAnn.status, 200)
  const pubAnnAfter = await (await mf.dispatchFetch('http://127.0.0.1/api/announcements')).json()
  assert.equal(pubAnnAfter.items.length, 0)

  // Re-activating an expired announcement clears stale expires_at so it becomes visible again
  await db
    .prepare('UPDATE announcements SET expires_at = ?1 WHERE id = ?2')
    .bind(nowSec - 3600, annCreated.id)
    .run()
  const reactivateAnn = await mf.dispatchFetch(
    `http://127.0.0.1/alicebyte-console/api/announcements/${annCreated.id}`,
    {
      method: 'PATCH',
      headers: { Cookie: superCookie, Origin: 'http://127.0.0.1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'active' }),
    }
  )
  assert.equal(reactivateAnn.status, 200)
  const pubAnnRestored = await (await mf.dispatchFetch('http://127.0.0.1/api/announcements')).json()
  assert.equal(pubAnnRestored.items.length, 1)
  assert.equal(pubAnnRestored.items[0].expiresAt, null)
})
