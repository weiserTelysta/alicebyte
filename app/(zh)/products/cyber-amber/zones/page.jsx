import { CyberAmberZonesApp } from '@/src/amber/CyberAmberZonesApp'
import { SeoNoscriptSnapshot } from '@/src/amber/SeoNoscriptSnapshot'
import { SITE_URL, absoluteUrl, localizedPath, routeByKey } from '@/src/site/routes'
import { pageMetadata } from '@/src/site/seo'

export const metadata = pageMetadata('cyberAmberZones', 'zh')

export default function Page() {
  const schema = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'CollectionPage',
        name: '全部专题 · 赛博琥珀',
        url: absoluteUrl('cyberAmberZones', 'zh'),
        inLanguage: 'zh-CN',
        description: routeByKey.cyberAmberZones.descriptions.zh,
        isPartOf: { '@id': SITE_URL + '/#website' },
        publisher: { '@id': SITE_URL + '/#studio' },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'AliceByte', item: absoluteUrl('home', 'zh') },
          { '@type': 'ListItem', position: 2, name: '赛博琥珀', item: absoluteUrl('cyberAmber', 'zh') },
          {
            '@type': 'ListItem',
            position: 3,
            name: '琥珀陈列',
            item: absoluteUrl('cyberAmberGallery', 'zh'),
          },
          {
            '@type': 'ListItem',
            position: 4,
            name: '全部专题',
            item: SITE_URL + localizedPath('cyberAmberZones', 'zh'),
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
      <CyberAmberZonesApp locale="zh" />
      <SeoNoscriptSnapshot locale="zh" includeAmbers={false} includeZones />
    </>
  )
}
