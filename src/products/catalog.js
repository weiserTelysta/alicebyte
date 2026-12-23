// Add groups in display order. Each product links to a site path or an HTTPS URL.
export const categories = [
  {
    id: 'creative-tools',
    zh: '影像与创意工具',
    en: 'Media & Creative Tools',
    ja: '映像・クリエイティブツール',
    subtitle: {
      zh: '零后端视频算力，在浏览器本地凝结锐利轻巧的影像作品。',
      en: 'Zero server video compute — craft crisp, lightweight media right inside your browser.',
      ja: 'サーバー変換不要。ブラウザだけで鮮明で軽量な映像クリップを仕上げます。',
    },
    products: [
      {
        id: 'cyber-amber',
        routeKey: 'cyberAmber',
        nativeTransition: true,
        transitionName: 'cyber-amber-card',
        badge: { zh: '旗舰首发', en: 'Flagship Release', ja: 'フラッグシップ' },
        zh: '赛博琥珀 · B 站高压缩 GIF 凝结器',
        en: 'Cyber Amber · Bilibili Precision GIF Studio',
        ja: 'サイバーアンバー · Bilibili 高圧縮 GIF 生成',
        summary: {
          zh: '不必下载整部视频——通过轻量插件按字节精准截取 B 站任意几秒片段，本地多线程 ffmpeg.wasm 双通调色板压出清晰小体积 GIF，并支持投稿进入本周滚动琥珀榜。',
          en: 'Slice exact seconds of any Bilibili video by byte range via our lightweight bridge, encode crisp compact GIFs locally with two-pass palette ffmpeg.wasm, and share to the rolling showcase.',
          ja: '動画全体をダウンロードせず、拡張機能で指定数秒だけを精密取得。ローカルの ffmpeg.wasm 2パスパレット圧縮で軽量高画質な GIF を生成できます。',
        },
        tags: {
          zh: ['毫秒级 DASH 切片', '纯本地转码', '双通调色板', '社区热榜'],
          en: ['Byte-Range DASH', '100% Local', '2-Pass Palette', 'Showcase'],
          ja: ['秒単位 DASH 取得', '完全ローカル', '2パスパレット', 'ランキング'],
        },
        cta: {
          zh: '进入赛博琥珀工作台',
          en: 'Open Cyber Amber Studio',
          ja: 'スタジオを開く',
        },
        href: '/products/cyber-amber',
      },
    ],
  },
]

export function productHref(href) {
  if (typeof href !== 'string' || /[\s\\]/u.test(href) || !/^(?:\/(?!\/)|https:\/\/[^/?#])/i.test(href)) {
    throw new TypeError('Expected a site path or HTTPS URL')
  }
  const url = new URL(href, 'https://alicebyte.com')
  if (url.username || url.password) throw new TypeError('Unexpected credentials in product link')
  return href
}
