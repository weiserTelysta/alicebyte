import { CyberAmberApp } from '@/src/amber/CyberAmberApp'
import { SITE_URL, absoluteUrl, localizedPath, routeByKey } from '@/src/site/routes'
import { pageMetadata } from '@/src/site/seo'

export const metadata = pageMetadata('cyberAmber', 'zh')

export default function Page() {
  const schema = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'SoftwareApplication',
        name: '赛博琥珀 Cyber Amber',
        applicationCategory: 'MultimediaApplication',
        operatingSystem: 'Web, Chrome, Edge, Firefox',
        url: absoluteUrl('cyberAmber', 'zh'),
        inLanguage: 'zh-CN',
        description: routeByKey.cyberAmber.descriptions.zh,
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
    ],
  }
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(schema).replaceAll('<', '\\u003c') }}
      />
      <CyberAmberApp locale="zh" />
    </>
  )
}
