// Add groups in display order. Each product links to a site path or an HTTPS URL.
export const categories = [
  {
    id: 'creative-tools',
    zh: '影像工具',
    en: 'Media Tools',
    ja: '映像ツール',
    products: [
      {
        id: 'cyber-amber',
        routeKey: 'cyberAmber',
        nativeTransition: true,
        transitionName: 'cyber-amber-card',
        zh: '赛博琥珀',
        en: 'Cyber Amber',
        ja: 'サイバーアンバー',
        note: {
          zh: 'B 站视频片段转 GIF',
          en: 'Bilibili clips to GIF',
          ja: 'Bilibili クリップを GIF へ',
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
