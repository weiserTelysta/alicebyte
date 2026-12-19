export const SITE_URL = 'https://alicebyte.com'

export const locales = {
  zh: {
    id: 'zh',
    prefix: '',
    htmlLang: 'zh-CN',
    ogLocale: 'zh_CN',
    switchLabel: 'EN',
    switchTitle: 'Switch to English',
  },
  en: {
    id: 'en',
    prefix: '/en',
    htmlLang: 'en',
    ogLocale: 'en_US',
    switchLabel: '中文',
    switchTitle: '切换到简体中文',
  },
}

export const routes = [
  {
    key: 'home',
    segment: '',
    zh: '首页',
    en: 'Home',
    titles: {
      zh: 'AliceByte 绮境数语 — 独立软件与创意科技工作室',
      en: 'AliceByte — Independent Software & Creative Technology',
    },
    descriptions: {
      zh: '绮境数语 AliceByte 是一家独立软件与创意科技工作室，专注于软件开发、界面设计与交互体验。探索 AliceByte 的产品与色板。',
      en: 'AliceByte is an independent software and creative technology studio focused on software development, interface design, and interactive experiences. Explore our products and color palettes.',
    },
  },
  {
    key: 'products',
    segment: 'products',
    zh: '产品',
    en: 'Products',
    titles: {
      zh: '产品 — 绮境数语 AliceByte',
      en: 'Products — AliceByte',
    },
    descriptions: {
      zh: '绮境数语 AliceByte 的独立软件产品与创意工具。',
      en: 'Independent software products and creative tools from AliceByte.',
    },
  },
  {
    key: 'color',
    segment: 'color',
    zh: '色板',
    en: 'Colors',
    titles: {
      zh: '色板 — 绮境数语 AliceByte',
      en: 'Colors — AliceByte',
    },
    descriptions: {
      zh: '探索绮境数语的四组主题色板。切换全站主题，复制 HEX、RGB、HSL 色值，预览文字对比度，导出 CSS 或 JSON。',
      en: 'Explore the four AliceByte color palettes. Switch the site theme, copy HEX, RGB, and HSL values, preview text contrast, and export CSS or JSON.',
    },
  },
  {
    key: 'about',
    segment: 'about',
    zh: '关于我们',
    en: 'About',
    titles: {
      zh: '关于我们 — 绮境数语 AliceByte',
      en: 'About us — AliceByte',
    },
    descriptions: {
      zh: '了解绮境数语 AliceByte 独立软件与创意科技工作室，以及标志背后的爱丽丝与紫菀。',
      en: 'Meet AliceByte, an independent software and creative technology studio, and discover the Alice and aster story behind our identity.',
    },
  },
]

export const routeByKey = Object.fromEntries(routes.map((route) => [route.key, route]))

export function normalizePathname(pathname) {
  if (!pathname || pathname === '/') return '/'
  return pathname.replace(/\/+$/, '') || '/'
}

export function localizedPath(key, locale = 'zh') {
  const route = routeByKey[key]
  if (!route) throw new Error('Unknown route: ' + key)
  return locales[locale].prefix + (route.segment ? '/' + route.segment : '') || '/'
}

export function absoluteUrl(key, locale = 'zh') {
  return SITE_URL + localizedPath(key, locale)
}

export function routeFromPathname(pathname) {
  const path = normalizePathname(pathname)
  for (const route of routes) {
    for (const locale of Object.keys(locales)) {
      if (localizedPath(route.key, locale) === path) return { route, locale }
    }
  }
  return null
}

export function bodyPageForPathname(pathname) {
  const match = routeFromPathname(pathname)
  if (match?.route.key === 'home') return 'home'
  return match?.route.key || 'not-found'
}

export function languageAlternates(key) {
  return {
    'zh-CN': localizedPath(key, 'zh'),
    en: localizedPath(key, 'en'),
    'x-default': localizedPath(key, 'zh'),
  }
}
