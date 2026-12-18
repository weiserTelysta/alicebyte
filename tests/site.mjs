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
  assert.deepEqual(
    await page
      .locator('link[rel=icon]')
      .evaluateAll((links) => links.map((link) => new URL(link.href).pathname)),
    ['/aster-tab-v1.ico', '/aster-tab-v1.png', '/aster-tab-v1.svg']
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
      await page.locator('.palette-name').allTextContents(),
      palettes.map((p) => p.title)
    )
    assert.equal(await page.locator('.chip').count(), 24)
    assert.equal(await page.locator('.swatches button').count(), 4)
    if (mobile) {
      assert.ok(await page.locator('.art img').isVisible())
      assert.ok(!(await page.locator('.art canvas').isVisible()))
      const lastChip = page.locator('.chip').last()
      await lastChip.focus()
      await page.waitForSelector('.chip-tip.open')
      await page.waitForTimeout(280)
      const readout = await page.locator('.chip-tip').boundingBox()
      const browse = await page.locator('.feature .text-link').boundingBox()
      assert.ok(readout.y >= browse.y + browse.height)
      await lastChip.click()
      assert.equal(await page.evaluate(() => window.copied), '#' + palettes[3].colors[5][2])
      await layout(page)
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
      const strip = page.locator('.palette-row').nth(1)
      const swatch = strip.locator('.chip').nth(1)
      await strip.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
      await page.mouse.move(0, 0)
      await page.waitForTimeout(300)
      const base = await swatch.boundingBox()
      await strip.locator('.palette-name').hover()
      await page.waitForTimeout(350)
      assert.deepEqual(await swatch.boundingBox(), base)
      await swatch.hover()
      await page.waitForTimeout(320)
      const raised = await swatch.boundingBox()
      assert.ok(raised.width > base.width)
      assert.ok(raised.y < base.y)
      assert.match(await page.textContent('.chip-tip.open'), /#BF4050.*oklch/)
      const hint = await page.locator('.chip-tip.open').boundingBox()
      const grid = await page.locator('.palette-samples').boundingBox()
      assert.ok(hint.y + hint.height <= grid.y || hint.y >= grid.y + grid.height)
      await swatch.click()
      assert.equal(await page.evaluate(() => window.copied), '#BF4050')
      assert.equal(await page.getAttribute('html', 'data-palette'), 'aster')
      assert.ok((await page.textContent('.chip-tip.open')).includes('已复制'))
      await strip.locator('.palette-name').click()
      await settled(page)
      assert.equal(await page.getAttribute('html', 'data-palette'), 'rose')
      assert.equal(await page.getAttribute('.feature .text-link', 'href'), '/color#rose')
      assert.equal(new URL(page.url()).pathname, '/')
      await page.mouse.move(0, 0)
      await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }))
      await page.waitForSelector('.art.ready canvas')
      const box = await page.locator('canvas').boundingBox()
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      await page.mouse.down()
      await page.mouse.move(box.x + box.width * 0.68, box.y + box.height * 0.68, { steps: 5 })
      await page.mouse.up()
    }

    await page.locator('.swatches button').last().click()
    await settled(page)
    assert.equal(await page.textContent('#current-color'), palettes[3].title)
    await page.click('#theme')
    assert.equal(await page.locator('#themes button').count(), 4)
    await page.keyboard.press('Escape')
    assert.equal(await page.isVisible('#themes'), false)
    await page.click('#theme')
    await page.locator('#themes button').nth(2).click()
    await settled(page)
    assert.equal(await page.textContent('#current-color'), palettes[2].title)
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

    assert.deepEqual(
      await page.locator('.tabs button b').allTextContents(),
      palettes.map((item) => item.title)
    )
    assert.equal(await page.locator('.modes').count(), 0)
    await page.locator('.tabs button').nth(1).click()
    await settled(page)
    assert.equal(await page.getAttribute('html', 'data-theme'), 'light')
    await page.locator('.tabs button').nth(1).focus()
    await page.keyboard.press('ArrowRight')
    await settled(page)
    assert.equal(await page.getAttribute('html', 'data-theme'), 'dark')
    const darkMatcha = getRoles('matcha')
    const accent = page.locator('.tile[data-role="accent"]')
    assert.equal(await accent.locator('code').textContent(), '#' + darkMatcha.accent)
    await accent.click()
    assert.equal(await page.evaluate(() => window.copied), '#' + darkMatcha.accent)
    await checkExports(page, (fmt) => serializeRoles(darkMatcha, fmt))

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
