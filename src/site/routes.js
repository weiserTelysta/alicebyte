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
      zh: '赛博琥珀 Cyber Amber | AliceByte — B站视频在线切片转 GIF 工具',
      ja: 'サイバーアンバー Cyber Amber | AliceByte — Bilibili動画オンライン切り出しGIFツール',
      en: 'Cyber Amber | AliceByte — Online Bilibili Video Clip to GIF Tool',
    },
    descriptions: {
      zh: 'AliceByte 赛博琥珀（Cyber Amber）是一款免费的 B站视频在线切片转 GIF 工具。无需下载整片，通过浏览器扩展按秒精准截取 B站名场面，使用本地 ffmpeg.wasm 高压缩生成清晰小体积 GIF，纯本地计算零上传。',
      ja: 'AliceByte サイバーアンバー（Cyber Amber）は無料の Bilibili 動画オンライン切り出し GIF ツールです。動画全体をダウンロードせず、拡張機能で指定秒数だけを取得し、ブラウザ内の ffmpeg.wasm で高画質・軽量 GIF を完全ローカル生成します。',
      en: 'AliceByte Cyber Amber is a free online Bilibili video clip-to-GIF tool. Slice exact seconds without downloading the full video and encode crisp, high-compression GIFs 100% locally in your browser via ffmpeg.wasm with zero uploads.',
    },
  },
  {
    key: 'cyberAmberGallery',
    segment: 'products/cyber-amber/gallery',
    inNav: false,
    immersive: true,
    parentKey: 'cyberAmber',
    bodyPage: 'cyber-amber-gallery',
    ogImage: 'cyber-amber',
    zh: '琥珀陈列',
    ja: 'アンバー展示',
    en: 'Amber Gallery',
    titles: {
      zh: '琥珀陈列 — 赛博琥珀社区高压缩 GIF 图库｜AliceByte',
      ja: 'アンバー展示 — サイバーアンバー GIF ギャラリー｜AliceByte',
      en: 'Amber Gallery — Cyber Amber Community GIF Showcase｜AliceByte',
    },
    descriptions: {
      zh: '浏览 AliceByte 赛博琥珀社区收录的 B 站高压缩名场面动图，支持按热度、时间、17 个 B 站分区与热门标签检索与下载。',
      ja: 'AliceByte サイバーアンバーに投稿された Bilibili 名場面 GIF を人気順・新着・カテゴリ・タグで探索できます。',
      en: 'Browse community-submitted high-compression Bilibili GIFs in the Cyber Amber gallery, filterable by rolling popularity, categories, and tags.',
    },
  },
  {
    key: 'cyberAmberZones',
    segment: 'products/cyber-amber/zones',
    inNav: false,
    immersive: true,
    parentKey: 'cyberAmberGallery',
    bodyPage: 'cyber-amber-zones',
    ogImage: 'cyber-amber',
    zh: '全部专题',
    ja: 'すべての特集',
    en: 'All Zones',
    titles: {
      zh: '全部专题与近 7 日热度榜 — 赛博琥珀｜AliceByte',
      ja: '特集一覧・直近7日人気ランキング — サイバーアンバー｜AliceByte',
      en: 'All Themed Zones & 7-Day Heatboard — Cyber Amber｜AliceByte',
    },
    descriptions: {
      zh: '按近 7 日滚动热度、收录作品数与 B 站原分区检索 AliceByte 赛博琥珀社区的全部主题专题。',
      ja: 'AliceByte サイバーアンバーのすべての特集を直近7日間の人気・作品数・カテゴリ別に探索できます。',
      en: 'Explore all Cyber Amber themed zones ranked by 7-day rolling heat, clip count, and Bilibili partitions.',
    },
  },
  {
    key: 'guideBiliGif',
    segment: 'products/cyber-amber/guides/bilibili-to-gif',
    inNav: false,
    immersive: true,
    parentKey: 'cyberAmber',
    bodyPage: 'cyber-amber-guide',
    ogImage: 'cyber-amber',
    zh: 'B 站视频在线转 GIF 指南',
    ja: 'Bilibili 動画をダウンロードせず GIF 化する方法',
    en: 'Bilibili Video to GIF Without Full Download',
    titles: {
      zh: 'B 站视频不下载整片怎么在线转 GIF？按秒精准切片教程｜AliceByte 赛博琥珀',
      ja: 'Bilibili 動画を丸ごと保存せず GIF 化する方法｜秒単位切り出しガイド・AliceByte',
      en: 'How to Convert Bilibili Videos to GIF Without Downloading the Full File｜AliceByte',
    },
    descriptions: {
      zh: '无需下载几百 MB 整片或上传云端服务器：使用 AliceByte 赛博琥珀通过 DASH 字节索引按秒只读取目标几秒，在浏览器本地高压缩生成清晰流畅的 B 站名场面 GIF。',
      ja: '大容量の元動画を丸ごとダウンロードせず、DASH の秒単位インデックスで必要な数秒だけを取得し、ブラウザ内の ffmpeg.wasm で高画質・軽量 GIF を作成する手順を解説します。',
      en: 'Skip downloading huge Bilibili files or uploading to third-party servers. Learn how Cyber Amber fetches only your target seconds via DASH byte ranges and encodes crisp GIFs locally in your browser.',
    },
  },
  {
    key: 'guideWechat1mb',
    segment: 'products/cyber-amber/guides/wechat-gif-1mb',
    inNav: false,
    immersive: true,
    parentKey: 'cyberAmber',
    bodyPage: 'cyber-amber-guide',
    ogImage: 'cyber-amber',
    zh: '微信表情包压缩到 1MB 教程',
    ja: 'WeChat スタンプ用に GIF を 1MB 以下へ圧縮する方法',
    en: 'Compress Animated GIFs Under 1 MB for WeChat Stickers',
    titles: {
      zh: '微信自定义表情包超过 1MB 怎么压缩？清晰不糊的 GIF 压体积指南｜AliceByte',
      ja: 'GIF を 1MB 以下に圧縮して画質を保つコツ｜WeChat・チャット用ガイド・AliceByte',
      en: 'How to Compress GIFs Under 1 MB Without Losing Clarity｜AliceByte Cyber Amber',
    },
    descriptions: {
      zh: '详解 GIF 体积暴涨的根本原因（帧数、分辨率与抖动噪点），并演示如何用赛博琥珀 480p 轻量档与「一键压至 1MB 微信表情」闭环求解器，在浏览器本地把动图压进 1MB 红线。',
      ja: 'GIF 容量が膨らむ原因（解像度・フレームレート・ディザリング）を解説し、サイバーアンバーの 480p 軽量設定と 1MB 自動圧縮機能で滑らかなスタンプを作る手順を紹介します。',
      en: 'Understand why GIFs grow larger than MP4s and use Cyber Amber’s 480p preset and one-click under-1 MB adaptive palette solver to fit chat & WeChat sticker limits locally.',
    },
  },
  {
    key: 'guideBiliMp4',
    segment: 'products/cyber-amber/guides/bilibili-mp4-clip',
    inNav: false,
    immersive: true,
    parentKey: 'cyberAmber',
    bodyPage: 'cyber-amber-guide',
    ogImage: 'cyber-amber',
    zh: 'B 站视频按秒截取原画 MP4 指南',
    ja: 'Bilibili 動画から数秒だけ原画質 MP4 を切り出す方法',
    en: 'Extract Original-Quality MP4 Clips from Bilibili by Seconds',
    titles: {
      zh: 'B 站视频怎么只截取几秒原画 MP4 片段？精准导出教程｜AliceByte 赛博琥珀',
      ja: 'Bilibili 動画の好きな数秒だけを原画質 MP4 で切り出す方法｜AliceByte',
      en: 'How to Extract Original-Quality MP4 Clips from Bilibili Videos｜AliceByte',
    },
    descriptions: {
      zh: '只需要 B 站长视频里的 5 秒高光镜头？使用 AliceByte 赛博琥珀的 DASH 按秒拉取与「更多格式 → 原画 MP4」帧级精准导出，零云端上传直接保存原分辨率 MP4、动态 WebP 或 APNG。',
      ja: 'Bilibili の長尺動画から数秒のハイライトだけを原画質 MP4 で保存したいときの最短手順。フレーム単位で正確な H.264 書き出しと、アニメ WebP・APNG 出力も解説します。',
      en: 'Need just a 5-second highlight from a long Bilibili video? Slice exact seconds in Cyber Amber and export frame-accurate original-resolution MP4, animated WebP, or lossless APNG 100% locally.',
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
