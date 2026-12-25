import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium, webkit } from 'playwright'
import { palettes } from '../src/palette/colors.js'
import { formatValue } from '../src/palette/values.js'
import { getRoles, serializeRoles } from '../src/palette/roles.js'
import { BRIDGE_LINKS } from '../src/amber/links.js'
import { startStaticServer } from './server.mjs'

const external = process.env.SITE_URL
const server = external ? null : await startStaticServer()
const baseURL = external || server.url
console.log('Testing', baseURL)

async function mockClipboard(page) {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text) => {
          window.copied = text
        },
      },
    })
  )
}

async function settled(page, palette) {
  await page.waitForFunction(
    (id) =>
      document.documentElement.dataset.palette === id &&
      !document.documentElement.classList.contains('revealing'),
    palette
  )
}

async function fits(page) {
  assert.ok(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    'horizontal overflow at ' + page.url()
  )
}

async function paletteStyles(page) {
  return page.evaluate(() => {
    const selectors = [
      'main',
      '.palette-heading',
      '.tabs',
      '.tabs button',
      '.tools',
      '.views',
      '.tiles',
      '.tile',
      '.tile .paint',
      '.pairing',
      '.footer',
    ]
    const properties = [
      'display',
      'position',
      'marginTop',
      'marginBottom',
      'paddingTop',
      'paddingLeft',
      'gap',
      'borderRadius',
      'color',
      'backgroundColor',
    ]
    return Object.fromEntries(
      selectors.map((selector) => {
        const style = getComputedStyle(document.querySelector(selector))
        return [selector, Object.fromEntries(properties.map((property) => [property, style[property]]))]
      })
    )
  })
}

const browser = await chromium.launch()
try {
  const reference = await browser.newPage({
    baseURL,
    viewport: { width: 1366, height: 820 },
  })
  await reference.goto('/color#rose')
  await reference.waitForSelector('.tile')
  await reference.evaluate(() => document.fonts.ready)
  await reference.waitForTimeout(500)
  const directPaletteStyles = await paletteStyles(reference)
  await reference.close()

  const page = await browser.newPage({
    baseURL,
    viewport: { width: 1366, height: 820 },
    acceptDownloads: true,
  })
  await mockClipboard(page)
  await page.addInitScript(() => {
    const request = window.requestAnimationFrame
    const cancel = window.cancelAnimationFrame
    window.__aliceFrames = new Map()
    window.requestAnimationFrame = (callback) => {
      let id
      id = request.call(window, (time) => {
        window.__aliceFrames.delete(id)
        callback(time)
      })
      window.__aliceFrames.set(id, true)
      return id
    }
    window.cancelAnimationFrame = (id) => {
      window.__aliceFrames.delete(id)
      return cancel.call(window, id)
    }
    window.__aliceDeletedPrograms = 0
    const removeProgram = WebGL2RenderingContext.prototype.deleteProgram
    WebGL2RenderingContext.prototype.deleteProgram = function (program) {
      window.__aliceDeletedPrograms++
      return removeProgram.call(this, program)
    }
  })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })

  await page.goto('/')
  await page.waitForSelector('.swatches button')
  await page.waitForTimeout(300)
  assert.equal(await page.getAttribute('html', 'lang'), 'zh-CN')
  assert.equal(await page.getAttribute('html', 'data-palette'), 'aster')
  assert.match(await page.evaluate(() => document.body.className), /\bhome\b/)
  assert.equal(await page.evaluate(() => document.body.dataset.page), 'home')
  assert.equal(await page.textContent('h1'), 'AliceByte')
  assert.equal(await page.locator('#nav a[aria-current="page"]').getAttribute('href'), '/')
  assert.deepEqual(
    await page.locator('#nav a').evaluateAll((links) => links.map((link) => link.getAttribute('href'))),
    ['/', '/products', '/color', '/about', '/', '/en', '/ja']
  )
  await fits(page)
  await page.waitForSelector('.art.ready canvas', { timeout: 20000 })
  assert.ok((await page.evaluate(() => window.__aliceFrames.size)) > 0)
  assert.deepEqual(
    await page.locator('#theme').evaluate((element) => {
      const style = getComputedStyle(element)
      const disc = getComputedStyle(element, '::before')
      const box = element.getBoundingClientRect()
      return {
        hitArea: [box.width, box.height],
        background: style.backgroundColor,
        shadow: style.boxShadow,
        border: style.borderWidth,
        disc: [disc.width, disc.height, disc.borderRadius, disc.backgroundColor],
      }
    }),
    {
      hitArea: [32, 40],
      background: 'rgba(0, 0, 0, 0)',
      shadow: 'none',
      border: '0px',
      disc: ['32px', '32px', '999px', 'rgba(0, 0, 0, 0)'],
    }
  )

  await page.evaluate(() => {
    window.__aliceMarker = 'kept'
  })
  await page.locator('.swatches button').nth(1).click()
  await settled(page, 'rose')
  assert.equal(await page.evaluate(() => window.__aliceMarker), 'kept')
  assert.match(await page.evaluate(() => document.body.className), /\bhome\b/)
  assert.equal(await page.locator('.art img').getAttribute('src'), '/art/rose.webp')
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('alicebyte'))), {
    palette: 'rose',
  })
  assert.equal(await page.locator('.feature .text-link').getAttribute('href'), '/color#rose')

  // Use a link that is already in view at the bottom of the page.
  await page.evaluate(() => scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }))
  await page.waitForTimeout(200)
  const homeBottom = await page.evaluate(() => scrollY)
  assert.ok(homeBottom > 0)
  await page.locator('.studio-note .text-link').click()
  await page.waitForURL('**/about')
  await page.waitForTimeout(400)
  assert.equal(await page.evaluate(() => scrollY), 0)
  assert.equal(await page.evaluate(() => window.__aliceMarker), 'kept')
  assert.equal(await page.locator('canvas').count(), 0)
  assert.ok((await page.evaluate(() => window.__aliceDeletedPrograms)) > 0)
  assert.equal(await page.evaluate(() => window.__aliceFrames.size), 0)
  assert.equal(await page.evaluate(() => document.body.dataset.page), 'about')
  assert.equal(await page.locator('#nav a[aria-current="page"]').getAttribute('href'), '/about')
  await page.goBack()
  await page.waitForURL('**/')
  await page.waitForTimeout(700)
  assert.equal(await page.evaluate(() => scrollY), homeBottom)
  assert.equal(await page.evaluate(() => window.__aliceMarker), 'kept')
  assert.match(await page.evaluate(() => document.body.className), /\bhome\b/)

  // Navigate to the color tool with the palette hash still in the URL.
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }))
  await page.locator('.feature .text-link').click()
  await page.waitForURL('**/color#rose')
  await page.waitForSelector('.tiles .tile')
  await page.waitForTimeout(300)
  await page.evaluate(() => document.fonts.ready)
  assert.equal(await page.evaluate(() => window.__aliceMarker), 'kept')
  assert.equal(await page.getAttribute('html', 'data-palette'), 'rose')
  assert.equal(await page.evaluate(() => document.body.dataset.page), 'color')
  assert.equal(await page.locator('#languages a[hreflang="en"]').getAttribute('href'), '/en/color#rose')
  assert.equal(await page.locator('.tiles .tile').count(), 13)
  assert.equal(await page.locator('.tabs button').count(), 4)
  assert.deepEqual(
    await paletteStyles(page),
    directPaletteStyles,
    'CSS from the home page leaked into a later client navigation'
  )

  const rose = palettes[1]
  const roseRoles = getRoles('rose')
  await page.locator('.tiles .tile').first().click()
  await page.waitForTimeout(80)
  assert.equal(await page.evaluate(() => window.copied), '#' + roseRoles.accent)
  assert.ok((await page.locator('#notice').textContent()).includes('#' + roseRoles.accent))
  assert.equal(await page.locator('#notice').getAttribute('class'), 'show')

  await page.click('#save')
  let pending = page.waitForEvent('download')
  await page.click('[data-format="css"]')
  let download = await pending
  assert.equal(await download.suggestedFilename(), 'alicebyte-rose-light.css')
  assert.equal(await readFile(await download.path(), 'utf8'), serializeRoles(roseRoles, 'css'))

  await page.click('[data-view="colors"]')
  assert.equal(await page.locator('.tiles .tile').count(), 12)
  assert.equal(await page.locator('.tiles').getAttribute('data-view'), 'colors')
  await page.click('.formats button:text("RGB")')
  const first = rose.colors[0]
  await page.locator('.tiles .tile').first().click()
  await page.waitForTimeout(80)
  assert.equal(await page.evaluate(() => window.copied), formatValue(first[2], 'RGB'))
  await page.selectOption('#fg', first[2])
  await page.selectOption('#bg', first[2])
  assert.equal(await page.locator('.ratio strong').textContent(), '1.00 : 1')
  await page.click('#swap')
  assert.equal(await page.inputValue('#fg'), first[2])

  await page.locator('.tabs button').nth(2).click()
  await settled(page, 'matcha')
  assert.equal(new URL(page.url()).hash, '#matcha')
  assert.equal(await page.locator('#languages a[hreflang="en"]').getAttribute('href'), '/en/color#matcha')
  await page.locator('.tabs button').nth(2).focus()
  await page.keyboard.press('ArrowRight')
  await settled(page, 'midnight')
  assert.equal(new URL(page.url()).hash, '#midnight')
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('alicebyte'))), {
    palette: 'midnight',
  })
  assert.equal(
    await page.locator('#languages a[hreflang="en"]').getAttribute('href'),
    '/en/color#midnight'
  )
  await page.click('#save')
  await page.keyboard.press('Escape')
  assert.equal(await page.isVisible('#downloads'), false)

  // Language dropdown opens on click, navigates across root layouts, and keeps the hash.
  await page.locator('#language').click()
  assert.equal(await page.getAttribute('#language', 'aria-expanded'), 'true')
  await page.locator('#languages a[hreflang="en"]').click()
  await page.waitForURL('**/en/color#midnight')
  await page.waitForSelector('.tiles .tile')
  await page.waitForTimeout(400)
  assert.equal(await page.getAttribute('html', 'lang'), 'en')
  assert.equal(await page.getAttribute('html', 'data-palette'), 'midnight')
  assert.equal(await page.locator('h1').textContent(), 'Colors')
  assert.equal(await page.title(), 'Color palettes and contrast checker — AliceByte')
  assert.equal(await page.locator('.tabs button').count(), 4)
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('alicebyte'))), {
    palette: 'midnight',
  })

  await page.evaluate(() => {
    window.__aliceMarker = 'same-locale'
  })
  await page.locator('#nav a[href="/en/about"]').click()
  await page.waitForURL('**/en/about')
  await page.waitForTimeout(300)
  assert.equal(await page.evaluate(() => window.__aliceMarker), 'same-locale')
  assert.equal(await page.locator('h1').textContent(), 'About us')
  assert.equal(await page.locator('#nav a[aria-current="page"]').getAttribute('href'), '/en/about')
  assert.equal(await page.locator('#languages a[hreflang="zh"]').getAttribute('href'), '/about')
  assert.ok((await page.locator('.contact-value').first().textContent()).includes('weiser@alicebyte.com'))

  await page.locator('#nav a[href="/en"]').click()
  await page.waitForURL('**/en')
  await page.waitForSelector('.swatches button')
  await page.waitForTimeout(300)
  assert.match(await page.evaluate(() => document.body.className), /\bhome\b/)
  assert.equal(await page.evaluate(() => document.body.dataset.page), 'home')
  assert.equal(await page.evaluate(() => window.__aliceMarker), 'same-locale')

  await page.click('#theme')
  assert.equal(await page.locator('#themes button').count(), 4)
  await page.waitForFunction(() => {
    const color = getComputedStyle(document.querySelector('#theme'), '::before').backgroundColor
    const alpha = color.match(/\/\s*([\d.]+)\)$/)?.[1]
    return alpha !== undefined && Number(alpha) > 0.09
  })
  const openTheme = await page.locator('#theme').evaluate((element) => {
    const style = getComputedStyle(element)
    const disc = getComputedStyle(element, '::before')
    return {
      expanded: element.getAttribute('aria-expanded'),
      shadow: style.boxShadow,
      discBackground: disc.backgroundColor,
    }
  })
  assert.equal(openTheme.expanded, 'true')
  assert.equal(openTheme.shadow, 'none')
  assert.ok(Number(openTheme.discBackground.match(/\/\s*([\d.]+)\)$/)?.[1]) > 0.09)
  await page.keyboard.press('Escape')
  assert.equal(await page.isVisible('#themes'), false)
  await page.locator('.swatches button').nth(2).click()
  await settled(page, 'matcha')
  assert.match(await page.evaluate(() => document.body.className), /\bhome\b/)
  assert.equal(await page.evaluate(() => document.body.dataset.page), 'home')

  // Legacy fragment bookmarks must use replace, not create a forward-bounce loop.
  await page.goto('/#products')
  await page.waitForURL('**/products')
  await page.waitForSelector('h1')
  assert.equal(await page.locator('h1').textContent(), '产品')
  assert.equal(await page.locator('#nav a[aria-current="page"]').getAttribute('href'), '/products')

  // Click flagship Cyber Amber card -> immersive page with Home logo, Studio/Gallery switcher, COOP/COEP isolation, and reserved dock.
  await page.locator('.product-card').first().click()
  await page.waitForURL('**/products/cyber-amber')
  await page.waitForSelector('h1')
  assert.equal(await page.evaluate(() => document.body.dataset.page), 'cyber-amber')
  assert.equal(await page.evaluate(() => window.crossOriginIsolated), true)
  assert.equal(await page.locator('.masthead.immersive-head .brand').count(), 1)
  assert.equal(
    await page.locator('.masthead.immersive-head .brand').getAttribute('href'),
    '/products/cyber-amber'
  )
  assert.deepEqual(
    await page
      .locator('.immersive-switch a')
      .evaluateAll((links) => links.map((l) => l.getAttribute('href'))),
    ['/products/cyber-amber', '/products/cyber-amber/gallery']
  )
  assert.equal(
    await page.locator('.immersive-switch a[aria-current="page"]').getAttribute('href'),
    '/products/cyber-amber'
  )
  assert.equal(await page.locator('#nav').count(), 0)
  assert.equal(await page.locator('.community-bar').count(), 0)
  assert.equal(
    await page.locator('.gallery-more-link').getAttribute('href'),
    '/products/cyber-amber/gallery'
  )
  assert.ok((await page.locator('.output-dock').boundingBox()).height >= 340)
  await fits(page)

  await page.getByRole('button', { name: '安装插件' }).click()
  await page.waitForSelector('dialog[open]')
  assert.equal(await page.locator('dialog[open] use[href="#diagonal"]').count(), 0)
  const installStoreLinks = page.locator('dialog[open] a.install-card-store')
  assert.deepEqual(
    await installStoreLinks.evaluateAll((links) => links.map((link) => link.getAttribute('href'))),
    [BRIDGE_LINKS.edgeStore, BRIDGE_LINKS.chromeStore]
  )
  const storeBox = await page.locator('dialog[open]').boundingBox()
  assert.ok(storeBox.height <= 768 && storeBox.width <= 560)
  await page.locator('dialog[open] .install-tabs button').nth(1).click()
  const installLocalLinks = page.locator('dialog[open] a.install-card-local')
  assert.equal(await installLocalLinks.count(), 3)
  assert.deepEqual(
    await installLocalLinks.evaluateAll((links) => links.map((link) => link.getAttribute('href'))),
    [BRIDGE_LINKS.chromium, BRIDGE_LINKS.firefox, BRIDGE_LINKS.userscript]
  )
  assert.equal(await page.locator('dialog[open] details').evaluate((details) => details.open), false)
  const dialogBox = await page.locator('dialog[open]').boundingBox()
  assert.ok(dialogBox.height <= 768 && dialogBox.width <= 560)
  await page.locator('dialog[open] .dialog-close').click()
  await page.waitForSelector('dialog[open]', { state: 'detached' })

  await page.goto('/en#about')
  await page.waitForURL('**/en/about')
  assert.equal(await page.locator('h1').textContent(), 'About us')

  // Deep links render their language on the first response.
  const direct = await browser.newPage({ baseURL })
  await direct.goto('/en/color#matcha')
  assert.equal(await direct.getAttribute('html', 'lang'), 'en')
  assert.equal(await direct.locator('h1').textContent(), 'Colors')
  assert.equal(await direct.getAttribute('html', 'data-palette'), 'matcha')
  // Re-entry uses the client cache, even if the static host requires revalidation.
  const started = await direct.evaluate(() => performance.timeOrigin)
  const repeated = []
  for (let turn = 0; turn < 2; turn++) {
    if (turn)
      direct.on('request', (request) => {
        if (/^\/en\/(about|products)\.txt$/.test(new URL(request.url()).pathname))
          repeated.push(request.url())
      })
    for (const key of ['products', 'about']) {
      await direct.locator('#nav a[href="/en/' + key + '"]').click()
      await direct.waitForFunction((expected) => document.body.dataset.page === expected, key)
      assert.equal(await direct.evaluate(() => performance.timeOrigin), started)
      assert.equal(
        new URL(await direct.locator('link[rel=canonical]').getAttribute('href')).pathname,
        '/en/' + key
      )
    }
  }
  assert.deepEqual(repeated, [])
  await direct.close()

  // A long nowrap title must not widen its own CSS-grid column (the bug was
  // visible in every browser, not only WebKit).
  const galleryItem = (id, title, likeCount) => ({
    id,
    title,
    category: 'game',
    caption: '经典名场面',
    tags: ['game', '街霸6'],
    bvid: 'BV1xx411c7mD',
    biliPage: 1,
    startSec: 6,
    endSec: 11,
    gifUrl: '/og/cyber-amber.png',
    posterUrl: '/og/cyber-amber.png',
    gifBytes: 180000,
    width: 640,
    height: 360,
    likeCount,
    commentCount: 0,
    approvedAt: 1766500000,
    authorName: 'weiser',
    authorUid: 1,
    authorAvatarUrl: null,
    isFresh: false,
    liked: false,
    impToken: '',
  })
  const gallery = await browser.newPage({ baseURL, viewport: { width: 1279, height: 900 } })
  const sf6Zone = {
    id: 'zone-sf6-test',
    slug: 'sf6',
    nameZh: '街霸 6',
    nameEn: 'Street Fighter 6',
    nameJa: 'スト6',
    taglineZh: '格斗名场面与极限反杀',
    noticeZh: '带 #街霸6 标签投稿将自动汇聚到本专题',
    baseCategory: 'game',
    coverUrl: null,
    accentHex: '#566fe0',
    matchTags: ['街霸6'],
    subTags: ['立回', '绿冲'],
    amberCount: 3,
    linkedToCategory: true,
    status: 'active',
    currentRev: 1,
  }
  await gallery.route('**/api/zones**', (route) => {
    const reqUrl = new URL(route.request().url())
    if (reqUrl.pathname === '/api/zones/sf6') {
      return route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({ item: sf6Zone }),
      })
    }
    return route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ items: [sf6Zone] }),
    })
  })
  await gallery.route('**/api/announcements', (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        items: [
          {
            id: 'ann-test-1',
            title: '测试公告',
            body: '赛博琥珀新版本上线',
            level: 'notice',
            linkUrl: '/products/cyber-amber/gallery',
            startsAt: 1700000000,
            expiresAt: null,
            createdAt: 1700000000,
          },
        ],
      }),
    })
  )
  await gallery.route('**/api/amber/showcase', (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        hot: [
          { ...galleryItem('layout-1', '24下晃拆-草薙真吾', 1), isFeatured: true, isFresh: true },
          galleryItem('layout-2', '梅原大吾 Evo Moment 37 背水一战【AI修复+4k】', 0),
          galleryItem('layout-3', '紧张哥绿冲捡手柄', 0),
        ],
        latest: [],
      }),
    })
  )
  await gallery.route('**/api/amber/feed**', (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        items: [
          { ...galleryItem('layout-1', '24下晃拆-草薙真吾', 1), isFeatured: true, isFresh: true },
          galleryItem('layout-2', '梅原大吾 Evo Moment 37 背水一战【AI修复+4k】', 0),
          galleryItem('layout-3', '紧张哥绿冲捡手柄', 0),
        ],
        total: 3,
        totalPages: 1,
      }),
    })
  )
  await gallery.goto('/products/cyber-amber')
  await gallery.waitForSelector('.site-announcement-bar')
  await gallery.locator('.site-announcement-close').click()
  assert.equal(await gallery.locator('.site-announcement-bar').count(), 0)
  await gallery.waitForSelector('.amber-card')
  assert.equal(await gallery.locator('.amber-card').first().locator('.card-badge').count(), 2)
  await gallery.locator('.community-section').scrollIntoViewIfNeeded()
  await gallery.waitForTimeout(400)

  // Verify hovering an amber card does NOT shift .amber-media upward (prevents paint-containment border clip)
  const firstMedia = gallery.locator('.amber-card .amber-media').first()
  const beforeTop = (await firstMedia.boundingBox()).y
  await gallery.locator('.amber-card').first().hover()
  await gallery.waitForTimeout(260)
  const afterTop = (await firstMedia.boundingBox()).y
  assert.ok(Math.abs(afterTop - beforeTop) < 0.5, 'amber-media must not jump vertically on hover')

  const cards = await gallery.evaluate(() =>
    [...document.querySelectorAll('.amber-card')].map((card) => {
      const title = card.querySelector('.amber-title-row h3')
      const media = card.querySelector('.amber-media')
      return {
        width: card.getBoundingClientRect().width,
        mediaWidth: media.getBoundingClientRect().width,
        titleRight: title.getBoundingClientRect().right,
        cardRight: card.getBoundingClientRect().right,
        titleClientWidth: title.clientWidth,
        titleScrollWidth: title.scrollWidth,
        textOverflow: getComputedStyle(title).textOverflow,
      }
    })
  )
  assert.equal(cards.length, 3)
  assert.ok(
    Math.max(...cards.map((card) => card.width)) - Math.min(...cards.map((card) => card.width)) < 1
  )
  assert.ok(cards.every((card) => card.mediaWidth <= card.width + 0.5))
  assert.ok(cards.every((card) => card.titleRight <= card.cardRight + 0.5))
  assert.ok(cards[1].titleScrollWidth > cards[1].titleClientWidth)
  assert.equal(cards[1].textOverflow, 'ellipsis')

  // Studio page must NOT show themed zones (only tool + compact gallery preview)
  assert.equal(await gallery.locator('.zones-below-section').count(), 0)

  // Verify segmented MM:SS time input (impossible to delete colon), custom width/FPS popover, and multi-format local video magic-byte gate
  assert.equal(await gallery.locator('#amber-start').inputValue(), '00')
  assert.equal(await gallery.locator('#amber-start-sec').inputValue(), '10')
  assert.equal(await gallery.locator('#amber-end').inputValue(), '00')
  assert.equal(await gallery.locator('#amber-end-sec').inputValue(), '15')
  const acceptAttr = await gallery.locator('input[type="file"]').getAttribute('accept')
  assert.ok(acceptAttr.includes('.mkv') && acceptAttr.includes('.flv') && acceptAttr.includes('.gif'))
  await gallery.locator('input[type="file"]').setInputFiles({
    name: 'not-a-video.mp4',
    mimeType: 'video/mp4',
    buffer: Buffer.from('plain text masquerading as mp4 file'),
  })
  await gallery.locator('p[role="alert"]').waitFor()
  assert.ok((await gallery.locator('p[role="alert"]').textContent()).includes('MP4'))
  await gallery.getByRole('radio', { name: '自定义' }).click()
  await gallery.getByRole('button', { name: '15 fps' }).click()
  assert.match(await gallery.getByRole('radio', { checked: true }).textContent(), /640p·15/)

  // P0-3 regression: Studio SEO guide, FAQ accordion & footer must be visible
  assert.equal(await gallery.locator('#amber-guide-heading').isVisible(), true)
  assert.equal(await gallery.locator('#cyber-amber-faq-0').count(), 1)

  // P0-1 regression: Mock Cyber Amber Bridge protocol to verify GET_PLAYINFO (no play.mode, segmentBase.*)
  // and FETCH_MEDIA_RANGE ({ url, start, end, mediaToken }) + parseSidxBox(idxBytes, idxRange.end) contract
  await gallery.evaluate(() => {
    window.__bridgeRangeCalls = []
    // Build minimal valid 44-byte ISO BMFF sidx v0 box (1 segment: 0..20s, 128 bytes)
    const sidx = new Uint8Array(44)
    const dv = new DataView(sidx.buffer)
    dv.setUint32(0, 44) // size
    dv.setUint32(4, 0x73696478) // 'sidx'
    dv.setUint32(8, 0) // v0 + flags
    dv.setUint32(12, 1) // refId
    dv.setUint32(16, 1000) // timescale
    dv.setUint32(20, 0) // ept
    dv.setUint32(24, 0) // firstOffset
    dv.setUint16(28, 0) // reserved
    dv.setUint16(30, 1) // 1 segment
    dv.setUint32(32, 128) // referencedSize = 128 bytes
    dv.setUint32(36, 20000) // duration = 20s
    dv.setUint32(40, 0x80000000) // startsWithSap
    const initStub = new Uint8Array([0x00, 0x00, 0x00, 0x08, 0x66, 0x74, 0x79, 0x70])
    const combinedHead = new Uint8Array(initStub.length + sidx.length)
    combinedHead.set(initStub, 0)
    combinedHead.set(sidx, initStub.length)
    window.addEventListener('message', (e) => {
      const msg = e.data
      if (!msg || msg.channel !== 'alicebyte:cyber-amber:v1' || msg.source !== 'alicebyte-page') return
      const reply = (ok, data, errorMsg) =>
        window.postMessage(
          {
            channel: 'alicebyte:cyber-amber:v1',
            source: 'cyber-amber-bridge',
            id: msg.id,
            ok,
            data,
            ...(errorMsg ? { error: { code: errorMsg, message: errorMsg } } : {}),
          },
          window.location.origin
        )
      if (msg.action === 'PING') {
        reply(true, { version: '1.0.4', kind: 'extension' })
      } else if (msg.action === 'GET_VIDEO_META') {
        reply(true, {
          bvid: msg.payload.bvid,
          cid: 123456,
          title: 'Mock Bridge Test',
          tid: 4,
          tname: '游戏',
          pages: [{ cid: 123456, page: 1, part: 'P1' }],
        })
      } else if (msg.action === 'GET_PLAYINFO') {
        reply(true, {
          format: 'dash',
          mediaToken: 'tok_bridge_contract',
          dash: {
            video: [
              {
                codecid: 7,
                width: 1280,
                baseUrl: 'https://upos-sz-mirrorcos.bilivideo.com/mock.m4s',
                segmentBase: { initialization: '0-7', indexRange: '8-51' },
              },
            ],
          },
        })
      } else if (msg.action === 'FETCH_MEDIA_RANGE') {
        window.__bridgeRangeCalls.push({
          url: msg.payload?.url,
          start: msg.payload?.start,
          end: msg.payload?.end,
          mediaToken: msg.payload?.mediaToken,
        })
        if (msg.payload?.start === 0 && msg.payload?.end === 51) {
          reply(true, { buffer: combinedHead.buffer.slice(0) })
        } else {
          // Stop cleanly right after verifying the resolved segment byte range (52..179)
          reply(false, null, 'MOCK_RANGE_VERIFIED')
        }
      }
    })
  })
  await gallery.locator('#amber-url').fill('BV1xx411c7mD')
  await gallery.locator('form button[type="submit"]').click()
  await gallery.locator('p[role="alert"]').filter({ hasText: 'MOCK_RANGE_VERIFIED' }).waitFor()
  const bridgeCalls = await gallery.evaluate(() => window.__bridgeRangeCalls)
  assert.deepEqual(bridgeCalls, [
    {
      url: 'https://upos-sz-mirrorcos.bilivideo.com/mock.m4s',
      start: 0,
      end: 51,
      mediaToken: 'tok_bridge_contract',
    },
    {
      url: 'https://upos-sz-mirrorcos.bilivideo.com/mock.m4s',
      start: 52,
      end: 179,
      mediaToken: 'tok_bridge_contract',
    },
  ])

  // Dedicated gallery page: wide full showcase with filters, language switcher in top-right, pure-typography split zones + heatboard BELOW gallery, and COOP/COEP.
  await gallery.locator('.gallery-more-link').click()
  await gallery.waitForURL('**/products/cyber-amber/gallery')
  await gallery.waitForSelector('.amber-card')
  await gallery.waitForSelector('.zones-editorial-split .zone-editorial-row')
  await gallery.waitForSelector('.zones-heat-col .zone-heat-row')
  assert.equal(await gallery.evaluate(() => document.body.dataset.page), 'cyber-amber-gallery')
  assert.equal(await gallery.evaluate(() => window.crossOriginIsolated), true)
  assert.equal(await gallery.locator('h1').textContent(), '琥珀陈列')
  assert.equal(await gallery.locator('.masthead.immersive-head #language').count(), 1)
  assert.equal(await gallery.locator('.community-bar').count(), 1)
  // Pure typography — no 16:9 thumbnail images inside zones section
  assert.equal(await gallery.locator('.zones-below-section img').count(), 0)

  // Verify themed zones sit strictly BELOW the amber showcase grid
  const stageBox = await gallery.locator('.community-stage').boundingBox()
  const zonesBox = await gallery.locator('.zones-below-section').boundingBox()
  assert.ok(zonesBox.y >= stageBox.y + stageBox.height - 2, 'Themed zones must appear below gallery grid')

  // Verify registration code button immediately enters 60s countdown on click before network finishes
  await gallery.route('**/api/auth/code', async (route) => {
    await new Promise((r) => setTimeout(r, 600))
    await route.fulfill({ contentType: 'application/json', body: '{"ok":true}' })
  })
  await gallery.locator('.top-login-btn').click()
  await gallery.locator('.auth-tabs button').nth(1).click()
  await gallery.locator('.modal-form input[type="email"]').fill('test60s@example.com')
  await gallery.locator('.code-send-btn').click()
  assert.match(await gallery.locator('.code-send-btn').textContent(), /\d+s 后重发/)
  assert.equal(await gallery.locator('.code-send-btn').isDisabled(), true)
  await gallery.locator('.modal-card .dialog-close').click()

  assert.equal(
    await gallery.locator('.immersive-switch a[aria-current="page"]').getAttribute('href'),
    '/products/cyber-amber/gallery'
  )
  await fits(gallery)

  // Click zone editorial row -> enters magazine masthead ?zone=sf6 space (zero giant glass box!)
  await gallery.locator('.zones-editorial-split .zone-editorial-row').first().click()
  await gallery.waitForURL('**/products/cyber-amber/gallery?zone=sf6')
  await gallery.waitForSelector('.zone-masthead')
  assert.equal(await gallery.locator('.zone-hero').count(), 0)
  assert.equal(await gallery.locator('.zone-masthead h1').textContent(), '街霸 6')
  assert.ok((await gallery.locator('.zone-inline-note').textContent()).includes('街霸6'))
  assert.ok(
    (await gallery.locator('.zone-submit-pill').getAttribute('href')).includes(
      '/products/cyber-amber?zone=sf6&category=game'
    )
  )
  await fits(gallery)

  // Dedicated All Zones directory page (/products/cyber-amber/zones) with logged-in avatar + particle backdrop
  await gallery.route('**/api/auth/session', (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        user: {
          id: 'u1',
          publicUid: 1001,
          displayName: 'weiser',
          role: 'superadmin',
          avatarUrl:
            'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="%23566fe0"/></svg>',
        },
      }),
    })
  )
  await gallery.locator('.zone-masthead a[href="/products/cyber-amber/zones"]').click()
  await gallery.waitForURL('**/products/cyber-amber/zones')
  await gallery.waitForSelector('.zones-page-shell .zone-editorial-row')
  await gallery.waitForSelector('.avatar-circle img')
  assert.equal(await gallery.evaluate(() => document.body.dataset.page), 'cyber-amber-zones')
  assert.equal(await gallery.evaluate(() => window.crossOriginIsolated), true)
  assert.equal(await gallery.locator('h1').textContent(), '全部专题')
  assert.equal(await gallery.locator('.immersive-backdrop canvas').count(), 1)
  const avatarBox = await gallery.locator('.avatar-circle img').boundingBox()
  const headerBox = await gallery.locator('.masthead.immersive-head').boundingBox()
  const crumbBox = await gallery.locator('.zones-page-shell .zone-crumb-row').boundingBox()
  assert.ok(
    avatarBox.width <= 32 && avatarBox.height <= 32,
    'Avatar must be constrained inside 28px circle'
  )
  assert.ok(headerBox.height <= 96, 'Header must stay compact when logged in')
  assert.ok(crumbBox.y >= headerBox.y + headerBox.height - 2, 'Breadcrumb must not collide with header')
  await fits(gallery)
  await gallery.close()

  assert.deepEqual(errors, [])
  console.log('Chromium desktop interactions passed')
} finally {
  await browser.close()
}

const mobileBrowser = await webkit.launch()
try {
  const page = await mobileBrowser.newPage({
    baseURL,
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
  })
  await page.goto('/en')
  await page.waitForSelector('.swatches button')
  assert.ok(await page.locator('.art img').isVisible())
  assert.equal(await page.isVisible('canvas'), false)
  assert.match(await page.evaluate(() => document.body.className), /\bhome\b/)
  await fits(page)
  await page.click('#menu')
  assert.equal(await page.getAttribute('#menu', 'aria-expanded'), 'true')
  assert.match(await page.locator('.masthead').getAttribute('class'), /\bopen\b/)
  await page.keyboard.press('Escape')
  assert.equal(await page.getAttribute('#menu', 'aria-expanded'), 'false')
  await page.click('#menu')
  await page.locator('#nav a[href="/en/color"]').click()
  await page.waitForURL('**/en/color')
  await page.waitForSelector('.tiles .tile')
  await fits(page)
  assert.equal(await page.evaluate(() => document.body.dataset.page), 'color')
  await page.evaluate(() => scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }))
  await page.waitForSelector('.top.visible')
  await page.click('.top')
  await page.waitForFunction(() => scrollY === 0)
  await page.waitForTimeout(300)
  assert.equal(new URL(page.url()).hash, '#top')
  await fits(page)
  await page.click('#menu')
  await page.locator('.language-menu a[hreflang="ja"]').click()
  await page.waitForURL((url) => url.pathname === '/ja/color')
  assert.equal(await page.locator('html').getAttribute('lang'), 'ja')
  assert.equal(await page.locator('h1').textContent(), '色見本')
  const lost = await page.goto('/ja/missing')
  assert.equal(lost.status(), 404)
  await page.getByText('ページが見つかりません').waitFor()
  assert.equal(await page.locator('main a').getAttribute('href'), '/ja')

  // The 360px class of Android phones must not get a horizontal scrollbar on
  // either Cyber Amber Studio or Gallery, and the logo must return to Cyber Amber Studio.
  await page.setViewportSize({ width: 360, height: 844 })
  await page.goto('/en/products/cyber-amber')
  await page.waitForSelector('h1')
  await fits(page)
  assert.equal(
    await page.locator('.masthead.immersive-head .brand').getAttribute('href'),
    '/en/products/cyber-amber'
  )
  await page.goto('/en/products/cyber-amber/gallery')
  await page.waitForSelector('h1')
  await fits(page)
  assert.equal(
    await page.locator('.masthead.immersive-head .brand').getAttribute('href'),
    '/en/products/cyber-amber'
  )

  // Dedicated mobile phone UA: verify album-first Studio UI, 480p safe default, BV link toggle, and custom popover fit at 360px
  const phone = await mobileBrowser.newPage({
    baseURL,
    viewport: { width: 360, height: 844 },
    hasTouch: true,
    isMobile: true,
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
    reducedMotion: 'reduce',
  })
  await phone.goto('/products/cyber-amber')
  await phone.getByRole('button', { name: /选择手机视频或录屏/ }).waitFor()
  assert.equal(await phone.locator('#amber-url').count(), 0)
  assert.equal(await phone.getByRole('radio', { name: '480p' }).getAttribute('aria-checked'), 'true')
  await phone.getByRole('radio', { name: '自定义' }).click()
  await fits(phone)
  await phone.getByRole('button', { name: 'BV 链接' }).click()
  await phone.locator('#amber-url').waitFor()
  await fits(phone)
  await phone.getByRole('button', { name: '相册制作' }).click()
  assert.equal(await phone.locator('#amber-url').count(), 0)
  await phone.close()
  console.log('WebKit mobile navigation passed')
} finally {
  await mobileBrowser.close()
}

if (!external) await server.stop()
