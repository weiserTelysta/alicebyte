import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  SITE_URL,
  bodyPageForPathname,
  localizedPath,
  navRoutes,
  routeByKey,
  routeFromPathname,
  routes,
} from '../src/site/routes.js'
import { pageMetadata } from '../src/site/seo.js'

const pages = [
  'home',
  'products',
  'color',
  'about',
  'cyberAmber',
  'cyberAmberGallery',
  'cyberAmberZones',
  'guideBiliGif',
  'guideWechat1mb',
  'guideBiliMp4',
]

test('Chinese keeps its original URLs and English/Japanese live under /en and /ja', () => {
  assert.deepEqual(
    pages.flatMap((key) => [localizedPath(key, 'zh'), localizedPath(key, 'en')]),
    [
      '/',
      '/en',
      '/products',
      '/en/products',
      '/color',
      '/en/color',
      '/about',
      '/en/about',
      '/products/cyber-amber',
      '/en/products/cyber-amber',
      '/products/cyber-amber/gallery',
      '/en/products/cyber-amber/gallery',
      '/products/cyber-amber/zones',
      '/en/products/cyber-amber/zones',
      '/products/cyber-amber/guides/bilibili-to-gif',
      '/en/products/cyber-amber/guides/bilibili-to-gif',
      '/products/cyber-amber/guides/wechat-gif-1mb',
      '/en/products/cyber-amber/guides/wechat-gif-1mb',
      '/products/cyber-amber/guides/bilibili-mp4-clip',
      '/en/products/cyber-amber/guides/bilibili-mp4-clip',
    ]
  )
  assert.equal(routes.length, 10)
  assert.equal(navRoutes.length, 4)
  assert.equal(routeFromPathname('/en/').locale, 'en')
  assert.equal(routeFromPathname('/ja/products/cyber-amber').route.key, 'cyberAmber')
  assert.equal(routeFromPathname('/ja/products/cyber-amber/gallery').route.key, 'cyberAmberGallery')
  assert.equal(routeFromPathname('/ja/products/cyber-amber/zones').route.key, 'cyberAmberZones')
  assert.equal(
    routeFromPathname('/ja/products/cyber-amber/guides/bilibili-to-gif').route.key,
    'guideBiliGif'
  )
  assert.equal(bodyPageForPathname('/'), 'home')
  assert.equal(bodyPageForPathname('/en'), 'home')
  assert.equal(bodyPageForPathname('/products/cyber-amber'), 'cyber-amber')
  assert.equal(bodyPageForPathname('/products/cyber-amber/gallery'), 'cyber-amber-gallery')
  assert.equal(bodyPageForPathname('/products/cyber-amber/zones'), 'cyber-amber-zones')
  assert.equal(bodyPageForPathname('/products/cyber-amber/guides/bilibili-to-gif'), 'cyber-amber-guide')
  assert.equal(bodyPageForPathname('/unknown'), 'not-found')
})

test('Every page has self canonical and reciprocal language links', () => {
  for (const key of pages) {
    for (const locale of ['zh', 'en', 'ja']) {
      const meta = pageMetadata(key, locale)
      const other = locale === 'zh' ? 'en' : 'zh'
      const ogSlug = routeByKey[key].ogImage || key
      assert.equal(meta.alternates.canonical, localizedPath(key, locale))
      assert.deepEqual(meta.alternates.languages, {
        'zh-CN': localizedPath(key, 'zh'),
        en: localizedPath(key, 'en'),
        ja: localizedPath(key, 'ja'),
        'x-default': localizedPath(key, 'zh'),
      })
      assert.notEqual(meta.alternates.canonical, localizedPath(key, other))
      assert.equal(meta.openGraph.locale, locale === 'zh' ? 'zh_CN' : locale === 'ja' ? 'ja_JP' : 'en_US')
      assert.equal(meta.openGraph.url, localizedPath(key, locale))
      assert.equal(meta.openGraph.images[0].url, '/og/' + ogSlug + '.png')
      assert.equal(meta.twitter.card, 'summary_large_image')
    }
  }
  assert.equal(SITE_URL, 'https://alicebyte.com')
})
