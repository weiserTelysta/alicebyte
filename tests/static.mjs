import assert from 'node:assert/strict'
import { access, readFile, readdir } from 'node:fs/promises'
import { localizedPath, routes, locales } from '../src/site/routes.js'
import { pageMetadata } from '../src/site/seo.js'
import { startStaticServer } from './server.mjs'

const outputFor = (key, locale) => {
  const path = localizedPath(key, locale)
  return path === '/' ? 'out/index.html' : 'out' + path + '.html'
}
const decode = (text) =>
  text
    .replaceAll('&amp;', '&')
    .replaceAll('&quot;', '"')
    .replaceAll('&#x27;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')

for (const route of routes) {
  for (const locale of ['zh', 'en', 'ja']) {
    const file = outputFor(route.key, locale)
    const html = await readFile(file, 'utf8')
    const metadata = pageMetadata(route.key, locale)
    const ogSlug = route.ogImage || route.key
    assert.equal(html.match(/<html /g)?.length, 1)
    assert.ok(html.includes('<html lang="' + locales[locale].htmlLang + '"'))
    assert.equal(decode(html.match(/<title>(.*?)<\/title>/s)?.[1] || ''), route.titles[locale])
    const metaDesc = html.match(/<meta name="description" content="([^"]*)"/)?.[1] || ''
    assert.equal(decode(metaDesc), route.descriptions[locale], `${file}: meta description mismatch`)
    assert.ok(
      html.includes(
        '<link rel="canonical" href="https://alicebyte.com' +
          localizedPath(route.key, locale).replace(/\/$/, '') +
          '"'
      )
    )
    assert.ok(html.includes('hrefLang="zh-CN"'))
    assert.ok(html.includes('hrefLang="en"'))
    assert.ok(html.includes('hrefLang="ja"'))
    assert.ok(html.includes('hrefLang="x-default"'))
    assert.ok(html.includes('property="og:locale" content="' + metadata.openGraph.locale + '"'))
    assert.ok(html.includes('property="og:image" content="https://alicebyte.com/og/' + ogSlug + '.png"'))
    assert.ok(html.includes('name="twitter:card" content="summary_large_image"'))
    assert.ok(html.includes('href="/aster-tab-v2.svg"'))
    assert.ok(!html.includes('/aster-tab-v1.svg'))
    assert.ok(html.includes('<h1'))
    assert.ok(!html.includes('fonts.googleapis.com'))
    assert.ok(!html.includes('fonts.gstatic.com'))
    assert.ok(html.includes('alicebyte-themes'))
    assert.ok(html.includes('document.body.classList.toggle'))
    assert.ok(!html.includes('data-en='))
    assert.ok(html.length > 5000)

    if (route.key === 'products') {
      assert.ok(html.includes('CollectionPage'), 'Products page missing CollectionPage schema')
    }
    if (route.key === 'about') {
      assert.ok(html.includes('weiser@alicebyte.com'), 'About page missing studio email')
    }
    if (route.key === 'cyberAmber') {
      assert.ok(html.includes('SoftwareApplication'), 'Cyber Amber missing SoftwareApplication schema')
      assert.ok(html.includes('BreadcrumbList'), 'Cyber Amber missing BreadcrumbList schema')
      assert.ok(html.includes('FAQPage'), 'Cyber Amber missing FAQPage schema')
      assert.ok(!html.includes('application/rss+xml'), 'Cyber Amber must not link redundant RSS')
    }
    if (route.key === 'cyberAmberGallery') {
      assert.ok(html.includes('CollectionPage'), 'Cyber Amber Gallery missing CollectionPage schema')
      assert.ok(html.includes('BreadcrumbList'), 'Cyber Amber Gallery missing BreadcrumbList schema')
      assert.ok(!html.includes('application/rss+xml'), 'Cyber Amber Gallery must not link redundant RSS')
    }
    if (route.key.startsWith('guide')) {
      assert.ok(html.includes('"@type":"HowTo"'), `${file} missing HowTo schema`)
      assert.ok(html.includes('"@type":"FAQPage"'), `${file} missing FAQPage schema`)
      assert.ok(html.includes('"@type":"BreadcrumbList"'), `${file} missing BreadcrumbList schema`)
    }
  }
}

const missing = await readFile('out/404.html', 'utf8')
for (const needle of ['没有找到此页面', '返回首页', 'qq-nervous', 'noindex'])
  assert.ok(missing.includes(needle), '404 is missing ' + needle)
await access('out/404.html')
await assert.rejects(access('out/site-404.html'))
await assert.rejects(access('out/site-404'))
for (const icon of ['aster-tab-v2.ico', 'aster-tab-v2.png', 'aster-tab-v2.svg', 'apple-touch-icon.png'])
  await access('out/' + icon)

const sitemap = await readFile('out/sitemap.xml', 'utf8')
assert.equal((sitemap.match(/<url>/g) || []).length, 30)
assert.equal((sitemap.match(/<xhtml:link /g) || []).length, 120)
assert.ok(
  sitemap.includes('<loc>https://alicebyte.com</loc>'),
  'Sitemap root loc must match canonical without trailing slash'
)
assert.ok(sitemap.includes('<lastmod>'), 'Sitemap missing lastmod')
assert.ok(sitemap.includes('https://alicebyte.com/products/cyber-amber'))
assert.ok(sitemap.includes('https://alicebyte.com/en/products/cyber-amber'))
assert.ok(sitemap.includes('https://alicebyte.com/ja/products/cyber-amber'))
assert.ok(sitemap.includes('https://alicebyte.com/products/cyber-amber/gallery'))
assert.ok(sitemap.includes('https://alicebyte.com/en/products/cyber-amber/gallery'))
assert.ok(sitemap.includes('https://alicebyte.com/ja/products/cyber-amber/gallery'))
assert.ok(sitemap.includes('https://alicebyte.com/products/cyber-amber/zones'))
assert.ok(sitemap.includes('https://alicebyte.com/en/products/cyber-amber/zones'))
assert.ok(sitemap.includes('https://alicebyte.com/ja/products/cyber-amber/zones'))
assert.ok(sitemap.includes('https://alicebyte.com/products/cyber-amber/guides/bilibili-to-gif'))
assert.ok(sitemap.includes('https://alicebyte.com/en/products/cyber-amber/guides/wechat-gif-1mb'))
assert.ok(sitemap.includes('https://alicebyte.com/ja/products/cyber-amber/guides/bilibili-mp4-clip'))
const robots = await readFile('out/robots.txt', 'utf8')
assert.ok(robots.includes('Sitemap: https://alicebyte.com/sitemap.xml'))

const wrangler = await readFile('wrangler.jsonc', 'utf8')
assert.ok(wrangler.includes('"directory": "./out"'))
assert.ok(wrangler.includes('"html_handling": "drop-trailing-slash"'))
assert.ok(wrangler.includes('"not_found_handling": "404-page"'))
assert.ok(!wrangler.includes('single-page-application'))

const headers = await readFile('out/_headers', 'utf8')
assert.ok(headers.includes('/_next/static/*'))
assert.ok(headers.includes('immutable'))
assert.ok(headers.includes('/products\n  Cross-Origin-Opener-Policy: same-origin'))
assert.ok(headers.includes('/products/cyber-amber\n  Cross-Origin-Opener-Policy: same-origin'))
assert.ok(headers.includes('/products/cyber-amber/gallery\n  Cross-Origin-Opener-Policy: same-origin'))
assert.ok(headers.includes('/products/cyber-amber/zones\n  Cross-Origin-Opener-Policy: same-origin'))
assert.ok(headers.includes('Cross-Origin-Embedder-Policy: require-corp'))

// Verify same-origin ffmpeg JS worker/core assets exist in out/vendor/ffmpeg and no >25MB .wasm leaked into out/
await access('out/vendor/ffmpeg/worker.js')
await access('out/vendor/ffmpeg/mt/ffmpeg-core.js')
await access('out/vendor/ffmpeg/st/ffmpeg-core.js')
await assert.rejects(access('out/vendor/ffmpeg/mt/ffmpeg-core.wasm'))

const chunks = await readdir('out/_next/static', { recursive: true })
const stylesheets = chunks.filter((name) => name.endsWith('.css'))
let fontFaceCount = 0
for (const name of stylesheets) {
  const css = await readFile('out/_next/static/' + name, 'utf8')
  assert.ok(!css.includes('fonts.googleapis.com'))
  assert.ok(!css.includes('fonts.gstatic.com'))
  fontFaceCount += (css.match(/@font-face/g) || []).length
  for (const match of css.matchAll(/url\((\/fonts\/[^)]+\.woff2)\)/g)) {
    await access('out' + match[1])
  }
}
assert.ok(fontFaceCount >= 19)

const server = await startStaticServer()
try {
  for (const route of routes) {
    for (const locale of ['zh', 'en', 'ja']) {
      const path = localizedPath(route.key, locale)
      const response = await fetch(server.url + path)
      assert.equal(response.status, 200, path)
      assert.match(response.headers.get('content-type'), /^text\/html/)
      if (
        route.key === 'products' ||
        route.key === 'cyberAmber' ||
        route.key === 'cyberAmberGallery' ||
        route.key === 'cyberAmberZones'
      ) {
        assert.equal(response.headers.get('cross-origin-opener-policy'), 'same-origin')
        assert.equal(response.headers.get('cross-origin-embedder-policy'), 'require-corp')
      }
      const body = await response.text()
      assert.ok(body.includes('alicebyte-themes'))
      assert.equal(decode(body.match(/<title>(.*?)<\/title>/s)?.[1] || ''), route.titles[locale])
      // P0-3 regression: Cyber Amber studio page must render visible SEO guide, FAQ, and footer matching FAQPage JSON-LD
      if (route.key === 'cyberAmber') {
        assert.ok(body.includes('id="amber-guide-heading"'), `${path}: missing SEO guide heading`)
        assert.ok(body.includes('id="cyber-amber-faq-0"'), `${path}: missing rendered FAQ accordion`)
        assert.ok(body.includes('weiser@alicebyte.com'), `${path}: missing studio footer`)
      }
    }
  }
  for (const path of [
    '/color/',
    '/en/color/',
    '/products/cyber-amber/',
    '/products/cyber-amber/gallery/',
    '/products/cyber-amber/zones/',
  ]) {
    const response = await fetch(server.url + path, { redirect: 'manual' })
    assert.equal(response.status, 307)
    assert.equal(response.headers.get('location'), path.slice(0, -1))
  }
  for (const path of ['/missing', '/en/missing', '/ja/missing', '/products/unknown']) {
    const response = await fetch(server.url + path)
    assert.equal(response.status, 404, path)
    assert.ok((await response.text()).includes('没有找到此页面'))
  }
  console.log('Static HTML, metadata, COOP/COEP, sitemap, 404 and route behavior passed')
} finally {
  await server.stop()
}
