import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium, webkit } from 'playwright'
import { preview } from 'vite'
import { palettes } from '../src/palette/colors.js'
import { serialize, formatValue } from '../src/palette/values.js'
import { getRoles, serializeRoles } from '../src/palette/roles.js'
import { pages } from '../src/shared/pages.js'

const server = process.env.SITE_URL ? null : await preview({ preview: { port: 0, host: '127.0.0.1' } })
const baseURL = process.env.SITE_URL || server.resolvedUrls.local[0]
console.log('Testing', baseURL)

async function layout(page) {
  assert.ok(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    'Horizontal overflow on ' + page.url()
  )
}

async function checkNavigation(page, path) {
  assert.equal(await page.locator('#nav a[aria-current="page"]').getAttribute('href'), path)
  assert.deepEqual(
    await page.locator('#nav a').evaluateAll((links) => links.map((a) => a.getAttribute('href'))),
    pages.map((p) => p.path)
  )
  assert.equal(new URL(page.url()).pathname, path)
  assert.equal(
    await page.locator('.masthead').evaluate((el) => getComputedStyle(el).position),
    'relative'
  )
  await layout(page)
  assert.equal(await page.getAttribute('link[rel=apple-touch-icon]', 'href'), '/apple-touch-icon.png')
  assert.equal(
    await page.getAttribute('link[rel=icon][sizes=any]', 'href'),
    '/brand/AliceByte_Emblem_Color.svg'
  )
  assert.equal(await page.locator('img[src*="Emblem"]').count(), 1)
  assert.equal(await page.isVisible('.top'), false)
}
async function checkExports(page, expected) {
  for (const fmt of ['css', 'json']) {
    await page.click('#save')
    const pending = page.waitForEvent('download')
    await page.click('[data-format="' + fmt + '"]')
    const download = await pending
    assert.equal(await readFile(await download.path(), 'utf8'), expected(fmt))
  }
}
async function settled(page) {
  await page.waitForFunction(() => !document.documentElement.classList.contains('revealing'))
}
async function exercise(engine, mobile) {
  const browser = await engine.launch()
  try {
    const page = await browser.newPage({
      baseURL,
      viewport: mobile ? { width: 390, height: 844 } : { width: 1366, height: 820 },
      reducedMotion: mobile ? 'reduce' : 'no-preference',
    })
    page.setDefaultTimeout(12000)
    const issues = []
    page.on('pageerror', (e) => issues.push(e.message))
    page.on('response', (res) => {
      if (res.status() >= 400) issues.push([res.url(), res.status()])
    })
    // Avoid changing the user's real system clipboard.
    await page.addInitScript(() =>
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: async (text) => {
            window.copied = text
          },
        },
      })
    )
    await page.goto('/')
    await layout(page)
    await page.waitForSelector('.swatches button')
    assert.ok(await page.isVisible('.brand .original'))
    await checkNavigation(page, '/')
    assert.ok(await page.isVisible('.emblem'))
    assert.equal(await page.textContent('h1'), 'AliceByte')
    assert.equal(await page.textContent('.slogan'), 'The world is beautiful!')
    assert.equal(await page.locator('#play').count(), 0)
    assert.deepEqual(
      await page
        .locator('.palette-samples a')
        .evaluateAll((links) => links.map((a) => a.getAttribute('href'))),
      palettes.map((p) => '/color#' + p.id)
    )
    assert.equal(await page.locator('.swatches button').count(), 3)
    if (mobile) {
      assert.ok(await page.locator('.art img').isVisible())
      assert.ok(!(await page.locator('.art canvas').isVisible()))
      await page.click('#menu')
      await page.keyboard.press('Escape')
      assert.equal(await page.getAttribute('#menu', 'aria-expanded'), 'false')
      await page.click('#menu')
      await page.click('#nav a[href="/products"]')
      await page.waitForURL('**/products')
      await checkNavigation(page, '/products')
      await page.click('.brand')
      await page.waitForURL('**/')
    } else {
      await page.waitForSelector('.art.ready canvas')
      const box = await page.locator('canvas').boundingBox()
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      await page.mouse.down()
      await page.mouse.move(box.x + box.width * 0.68, box.y + box.height * 0.68, { steps: 5 })
      await page.mouse.up()
    }
    await page.locator('.swatches button').last().click()
    await settled(page)
    assert.equal(await page.locator('#current-color').textContent(), palettes[2].title)
    await page.click('#theme')
    await settled(page)
    assert.ok(await page.isVisible('.brand .reverse'))
    assert.equal(await page.isVisible('.brand .original'), false)
    await page.click('#language')
    const studioName = page.locator('.positioning [lang="zh-CN"]')
    assert.ok(await studioName.isVisible())
    assert.equal(await studioName.textContent(), '绮境数语')
    await page.click('.actions .secondary')
    await page.waitForURL('**/color#matcha')
    await page.waitForSelector('.tile')
    assert.equal(await page.getAttribute('html', 'data-theme'), 'dark')
    assert.equal(await page.getAttribute('html', 'lang'), 'en')
    await checkNavigation(page, '/color')
    assert.deepEqual(await page.locator('.tabs button b').allTextContents(), [
      'Aster',
      'Camellia',
      'Matcha',
    ])
    assert.equal(await page.getAttribute('.modes [aria-pressed=true]', 'data-mode'), 'dark')
    await page.click('[data-mode="light"]')
    await settled(page)
    assert.equal(await page.getAttribute('html', 'data-theme'), 'light')
    await page.focus('[data-mode="light"]')
    await page.keyboard.press('ArrowRight')
    await settled(page)
    assert.equal(await page.getAttribute('html', 'data-theme'), 'dark')
    const darkMatcha = getRoles('matcha', true)
    const accent = page.locator('.tile[data-role="accent"]')
    assert.equal(await accent.locator('code').textContent(), '#' + darkMatcha.accent)
    await accent.click()
    assert.equal(await page.evaluate(() => window.copied), '#' + darkMatcha.accent)
    await checkExports(page, (fmt) => serializeRoles(darkMatcha, fmt))
    await page.click('#theme')
    await settled(page)
    assert.equal(await accent.locator('code').textContent(), '#' + getRoles('matcha').accent)
    await page.click('.action-demo button')
    assert.equal(await page.inputValue('#fg'), getRoles('matcha').onAccent)
    assert.equal(await page.inputValue('#bg'), getRoles('matcha').accent)
    await page.click('.views [data-view="colors"]')
    assert.equal(await page.locator('.tile code').first().textContent(), '#' + palettes[2].colors[0][2])
    assert.equal(await page.locator('.tile').count(), 12)
    await layout(page)
    await page.locator('.tabs button').nth(1).click()
    await settled(page)
    const first = palettes[1].colors[0]
    assert.equal(await page.locator('.tile b').first().textContent(), first[0])
    await page.click('.formats button:text("RGB")')
    await page.locator('.tile').first().click()
    assert.equal(await page.evaluate(() => window.copied), formatValue(first[2], 'RGB'))
    await page.click('.formats button:text("HSL")')
    await page.selectOption('#fg', palettes[1].colors[3][2])
    assert.equal(await page.locator('.ratio strong').textContent(), '1.00 : 1')
    await page.selectOption('#fg', first[2])
    await page.click('#swap')
    assert.equal(await page.inputValue('#bg'), first[2])
    await page.click('#language')
    assert.equal(await page.inputValue('#bg'), first[2])
    await checkExports(page, (fmt) => serialize(palettes[1], fmt))
    await page.setViewportSize({ width: 320, height: 660 })
    await page.click('[data-view=roles]')
    await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }))
    await page.waitForSelector('.top.visible')
    await page.click('.top')
    await page.waitForFunction(() => window.scrollY === 0)
    await layout(page)
    await page.click('#menu')
    await page.click('#nav a[href="/about"]')
    await page.waitForURL('**/about')
    await checkNavigation(page, '/about')
    assert.equal(await page.getAttribute('html', 'data-palette'), 'rose')
    await page.click('.brand')
    await page.waitForSelector('.swatches button')
    assert.equal(await page.locator('#current-color').textContent(), palettes[1].title)
    await page.click('.actions .primary')
    await page.waitForURL('**/products')
    await checkNavigation(page, '/products')
    await page.goto('/#matcha')
    await page.waitForSelector('.swatches button')
    assert.equal(await page.locator('#current-color').textContent(), palettes[2].title)
    await page.goto('/#about')
    await page.waitForURL('**/about')
    await checkNavigation(page, '/about')
    assert.deepEqual(issues, [])
    console.log(engine.name(), mobile ? 'mobile' : 'desktop', 'passed')
  } finally {
    await browser.close()
  }
}

try {
  await exercise(chromium, false)
  await exercise(webkit, true)
} finally {
  await server?.close()
}
