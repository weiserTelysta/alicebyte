import { CyberAmberApp } from '@/src/amber/CyberAmberApp'
import { SeoNoscriptSnapshot } from '@/src/amber/SeoNoscriptSnapshot'
import { cyberAmberCopy } from '@/src/site/content'
import { SITE_URL, absoluteUrl, localizedPath, routeByKey } from '@/src/site/routes'
import { pageMetadata } from '@/src/site/seo'

export const metadata = pageMetadata('cyberAmber', 'zh')

export default function Page() {
  const schema = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': ['WebApplication', 'SoftwareApplication'],
        name: '赛博琥珀 Cyber Amber',
        alternateName: ['赛博琥珀', 'Cyber Amber', 'AliceByte 赛博琥珀'],
        applicationCategory: 'MultimediaApplication',
        operatingSystem: 'Web, Chrome, Edge, Firefox, Safari',
        browserRequirements: 'Requires WebAssembly and a modern browser',
        isAccessibleForFree: true,
        url: absoluteUrl('cyberAmber', 'zh'),
        inLanguage: 'zh-CN',
        description: routeByKey.cyberAmber.descriptions.zh,
        featureList: [
          '不下载整片，基于 DASH sidx 索引按 HTTP Range 精准拉取目标几秒字节',
          '纯浏览器本地 ffmpeg.wasm 编码，视频片段与 Cookie 零上传',
          '双通 256 色调色板与 Bayer 抖动高压缩，兼顾清晰度与小体积',
        ],
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'CNY' },
        publisher: { '@id': SITE_URL + '/#studio' },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'AliceByte', item: absoluteUrl('home', 'zh') },
          { '@type': 'ListItem', position: 2, name: '产品', item: absoluteUrl('products', 'zh') },
          {
            '@type': 'ListItem',
            position: 3,
            name: '赛博琥珀',
            item: SITE_URL + localizedPath('cyberAmber', 'zh'),
          },
        ],
      },
      {
        '@type': 'FAQPage',
        mainEntity: cyberAmberCopy.zh.seoItems.map((item) => ({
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
      <CyberAmberApp locale="zh" />
      <SeoNoscriptSnapshot locale="zh" includeAmbers includeZones />
    </>
  )
}
