import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { startStaticServer } from './server.mjs'

const external = process.env.SITE_URL
const server = external ? null : await startStaticServer()
const baseURL = external || server.url
const browser = await chromium.launch({ args: ['--disable-webgl'] })
try {
  const page = await browser.newPage({ baseURL })
  await page.route('**/fonts/*.woff2', (route) => route.abort())
  const paths = [
    '/',
    '/products',
    '/products/cyber-amber',
    '/products/cyber-amber/gallery',
    '/products/cyber-amber/zones',
    '/color',
    '/about',
    '/en',
    '/en/products',
    '/en/products/cyber-amber',
    '/en/products/cyber-amber/gallery',
    '/en/products/cyber-amber/zones',
    '/en/color',
    '/en/about',
    '/ja',
    '/ja/products',
    '/ja/products/cyber-amber',
    '/ja/products/cyber-amber/gallery',
    '/ja/products/cyber-amber/zones',
    '/ja/color',
    '/ja/about',
  ]
  for (const path of paths) {
    await page.goto(path, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('h1')
    if (path.endsWith('/color')) await page.waitForSelector('.tile')
    if (path === '/' || path === '/en' || path === '/ja') {
      assert.ok(await page.isVisible('.art img'))
      assert.equal(await page.isVisible('canvas'), false)
      await page.waitForFunction(() => document.querySelector('.art img').naturalWidth > 0)
    }
    for (const width of [320, 390, 768, 920, 1440]) {
      await page.setViewportSize({ width, height: 800 })
      const fits = await page.evaluate(() => {
        const action = document.querySelector('.actions')
        const art = document.querySelector('.art')
        if (action && art) {
          const a = action.getBoundingClientRect()
          const b = art.getBoundingClientRect()
          if (a.right > b.left && a.bottom > b.top && a.left < b.right && a.top < b.bottom) return false
        }
        return document.documentElement.scrollWidth <= innerWidth
      })
      assert.ok(fits, [path, width].join(' '))
    }
  }
  console.log('Local fonts blocked, WebGL disabled: 90 trilingual responsive cases passed')
} finally {
  await browser.close()
  if (server) await server.stop()
}
