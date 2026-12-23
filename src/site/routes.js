export const SITE_URL = 'https://alicebyte.com'

export const locales = {
  zh: {
    id: 'zh',
    prefix: '',
    htmlLang: 'zh-CN',
    ogLocale: 'zh_CN',
    nativeLabel: '简体中文',
    shortLabel: '中文',
    switchLabel: 'EN',
    switchTitle: '切换到简体中文',
  },
  en: {
    id: 'en',
    prefix: '/en',
    htmlLang: 'en',
    ogLocale: 'en_US',
    nativeLabel: 'English',
    shortLabel: 'EN',
    switchLabel: '中文',
    switchTitle: 'Switch to English',
  },
  ja: {
    id: 'ja',
    prefix: '/ja',
    htmlLang: 'ja',
    ogLocale: 'ja_JP',
    nativeLabel: '日本語',
    shortLabel: '日本語',
    switchLabel: '中文',
    switchTitle: '日本語に切り替え',
  },
}

export const localeOrder = ['zh', 'en', 'ja']

export const routes = [
  {
    key: 'home',
    segment: '',
    inNav: true,
    ogImage: 'home',
    zh: '首页',
    ja: 'ホーム',
    en: 'Home',
    titles: {
      zh: 'AliceByte 绮境数语 — 独立软件与创意科技工作室',
      ja: 'AliceByte｜インディーソフトウェアとクリエイティブ技術',
      en: 'AliceByte — Independent Software & Creative Technology',
    },
    descriptions: {
      zh: '绮境数语 AliceByte 是一家独立软件与创意科技工作室，专注于软件开发、界面设计与交互体验。探索 AliceByte 的产品与色板。',
      ja: 'AliceByteはソフトウェア開発とインターフェースデザインに取り組む独立系スタジオです。製品や、サイトの配色を試せるカラーパレットをご覧ください。',
      en: 'AliceByte is an independent software and creative technology studio focused on software development, interface design, and interactive experiences. Explore our products and color palettes.',
    },
  },
  {
    key: 'products',
    segment: 'products',
    inNav: true,
    ogImage: 'products',
    zh: '产品',
    ja: '製品',
    en: 'Products',
    titles: {
      zh: '独立软件与创意工具目录 — 绮境数语 AliceByte',
      ja: '製品と制作ツール｜AliceByte',
      en: 'Software products and creative tools — AliceByte',
    },
    descriptions: {
      zh: '绮境数语 AliceByte 的独立软件与创意工具目录，包含首个产品「赛博琥珀」B 站视频精准切片高压缩 GIF 工具。',
      ja: 'AliceByteが手がけるソフトウェアとクリエイティブツールのカタログです。Bilibili動画の切り出しGIF制作ツール「サイバーアンバー」などを公開しています。',
      en: 'The AliceByte catalog of independent software and creative tools, featuring Cyber Amber for precision Bilibili clip-to-GIF creation.',
    },
  },
  {
    key: 'color',
    segment: 'color',
    inNav: true,
    ogImage: 'color',
    zh: '色板',
    ja: '色見本',
    en: 'Colors',
    titles: {
      zh: '主题色板与文字对比度工具 — 绮境数语 AliceByte',
      ja: '配色とコントラストの確認・書き出し｜AliceByte',
      en: 'Color palettes and contrast checker — AliceByte',
    },
    descriptions: {
      zh: '探索绮境数语的四组主题色板。切换全站主题，复制 HEX、RGB、HSL 色值，预览文字对比度，导出 CSS 或 JSON。',
      ja: '4つのテーマを切り替え、HEX・RGB・HSLの値をコピーできます。文字と背景のコントラストを確認し、CSSやJSONとして書き出せます。',
      en: 'Explore the four AliceByte color palettes. Switch the site theme, copy HEX, RGB, and HSL values, preview text contrast, and export CSS or JSON.',
    },
  },
  {
    key: 'about',
    segment: 'about',
    inNav: true,
    ogImage: 'about',
    zh: '关于我们',
    ja: '私たちについて',
    en: 'About',
    titles: {
      zh: '工作室与紫菀标志的由来 — 绮境数语 AliceByte',
      ja: 'アリスと紫苑、スタジオの由来｜AliceByte',
      en: 'Our studio and the aster emblem — AliceByte',
    },
    descriptions: {
      zh: '了解绮境数语 AliceByte 独立软件与创意科技工作室、标志背后的爱丽丝与紫菀，以及工作室联系方式。',
      ja: '独立系ソフトウェアスタジオ、AliceByteの名前とシンボル、お問い合わせ先をご案内します。',
      en: 'Meet AliceByte, an independent software and creative technology studio, discover the Alice and aster story, and find our studio contact details.',
    },
  },
  {
    key: 'cyberAmber',
    segment: 'products/cyber-amber',
    inNav: false,
    immersive: true,
    parentKey: 'products',
    bodyPage: 'cyber-amber',
    ogImage: 'cyber-amber',
    zh: '赛博琥珀',
    ja: 'サイバーアンバー',
    en: 'Cyber Amber',
    titles: {
      zh: '赛博琥珀 Cyber Amber — B 站视频精准切片转高压缩 GIF 工具｜AliceByte',
      ja: 'サイバーアンバー Cyber Amber — Bilibili動画クリップ高圧縮GIF制作｜AliceByte',
      en: 'Cyber Amber — Precision Bilibili Video Clip to High-Compression GIF｜AliceByte',
    },
    descriptions: {
      zh: '无需下载整部视频，通过浏览器插件按字节精准截取 B 站几秒片段，使用本地 ffmpeg.wasm 双通调色板生成高清晰、小体积赛博琥珀 GIF，纯本地处理零数据上传。',
      ja: '動画全体をダウンロードせず、拡張機能で指定秒数だけを取得してブラウザ内のffmpeg.wasmで高画質・軽量GIFを生成するローカル変換ツール。',
      en: 'Slice exact seconds of Bilibili videos without downloading the full file and encode crisp, compact GIFs locally via ffmpeg.wasm two-pass palette compression.',
    },
  },
]

export const navRoutes = routes.filter((route) => route.inNav)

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
    for (const locale of localeOrder) {
      if (localizedPath(route.key, locale) === path) return { route, locale }
    }
  }
  return null
}

export function bodyPageForPathname(pathname) {
  const match = routeFromPathname(pathname)
  if (!match) return 'not-found'
  if (match.route.bodyPage) return match.route.bodyPage
  if (match.route.key === 'home') return 'home'
  return match.route.key
}

export function languageAlternates(key) {
  return {
    'zh-CN': localizedPath(key, 'zh'),
    en: localizedPath(key, 'en'),
    ja: localizedPath(key, 'ja'),
    'x-default': localizedPath(key, 'zh'),
  }
}
