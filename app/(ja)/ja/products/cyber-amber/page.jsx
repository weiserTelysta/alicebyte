import { CyberAmberApp } from '@/src/amber/CyberAmberApp'
import { SeoNoscriptSnapshot } from '@/src/amber/SeoNoscriptSnapshot'
import { cyberAmberCopy } from '@/src/site/content'
import { SITE_URL, absoluteUrl, localizedPath, routeByKey } from '@/src/site/routes'
import { pageMetadata } from '@/src/site/seo'

export const metadata = pageMetadata('cyberAmber', 'ja')

export default function Page() {
  const schema = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': ['WebApplication', 'SoftwareApplication'],
        name: 'サイバーアンバー Cyber Amber',
        alternateName: ['サイバーアンバー', 'Cyber Amber', 'AliceByte サイバーアンバー'],
        applicationCategory: 'MultimediaApplication',
        operatingSystem: 'Web, Chrome, Edge, Firefox, Safari',
        browserRequirements: 'WebAssembly 対応のモダンブラウザが必要です',
        isAccessibleForFree: true,
        url: absoluteUrl('cyberAmber', 'ja'),
        inLanguage: 'ja',
        description: routeByKey.cyberAmber.descriptions.ja,
        featureList: [
          '動画全体をダウンロードせず DASH sidx 索引から必要な数秒のバイト範囲のみ取得',
          'ブラウザ内の ffmpeg.wasm で完全ローカル処理、動画や Cookie をサーバー送信しない',
          '2パス 256 色パレットと Bayer ディザによる高画質・高圧縮 GIF 出力',
        ],
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'JPY' },
        publisher: { '@id': SITE_URL + '/#studio' },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'AliceByte', item: absoluteUrl('home', 'ja') },
          { '@type': 'ListItem', position: 2, name: '製品', item: absoluteUrl('products', 'ja') },
          {
            '@type': 'ListItem',
            position: 3,
            name: 'サイバーアンバー',
            item: SITE_URL + localizedPath('cyberAmber', 'ja'),
          },
        ],
      },
      {
        '@type': 'FAQPage',
        mainEntity: cyberAmberCopy.ja.seoItems.map((item) => ({
          '@type': 'Question',
          name: item.q,
          acceptedAnswer: { '@type': 'Answer', text: item.a },
        })),
      },
    ],
  }
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(schema).replaceAll('<', '\\u003c') }}
      />
      <CyberAmberApp locale="ja" />
      <SeoNoscriptSnapshot locale="ja" includeAmbers includeZones />
    </>
  )
}
