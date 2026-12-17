import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { preview } from 'vite'

const server = await preview({ preview: { port: 0, host: '127.0.0.1' } })
const browser = await chromium.launch({ args: ['--disable-webgl'] })
try {
  const page = await browser.newPage({ baseURL: server.resolvedUrls.local[0] })
  await page.route('https://fonts.googleapis.com/**', (route) => route.abort())
  await page.route('https://fonts.gstatic.com/**', (route) => route.abort())
  for (const url of ['/', '/color', '/products', '/about']) {
    await page.goto(url)
    await page.waitForSelector('h1')
    if (url === '/color') await page.waitForSelector('.tile')
    if (url === '/') {
      assert.ok(await page.isVisible('.art img'))
      assert.equal(await page.isVisible('canvas'), false)
      assert.ok(await page.locator('.art img').evaluate((el) => el.naturalWidth > 0))
    }
    for (const language of ['zh-CN', 'en']) {
      if ((await page.getAttribute('html', 'lang')) !== language) await page.click('#language')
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
        assert.ok(fits, [url, language, width].join(' '))
      }
    }
  }
  console.log('CDN blocked, WebGL disabled, 40 responsive cases passed')
} finally {
  await browser.close()
  await server.close()
}
