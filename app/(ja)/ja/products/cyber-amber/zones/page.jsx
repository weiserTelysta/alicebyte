import { CyberAmberZonesApp } from '@/src/amber/CyberAmberZonesApp'
import { SeoNoscriptSnapshot } from '@/src/amber/SeoNoscriptSnapshot'
import { SITE_URL, absoluteUrl, localizedPath, routeByKey } from '@/src/site/routes'
import { pageMetadata } from '@/src/site/seo'

export const metadata = pageMetadata('cyberAmberZones', 'ja')

export default function Page() {
  const schema = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'CollectionPage',
        name: 'すべての特集 · サイバーアンバー',
        url: absoluteUrl('cyberAmberZones', 'ja'),
        inLanguage: 'ja',
        description: routeByKey.cyberAmberZones.descriptions.ja,
        isPartOf: { '@id': SITE_URL + '/ja#website' },
        publisher: { '@id': SITE_URL + '/#studio' },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'AliceByte', item: absoluteUrl('home', 'ja') },
          {
            '@type': 'ListItem',
            position: 2,
            name: 'サイバーアンバー',
            item: absoluteUrl('cyberAmber', 'ja'),
          },
          {
            '@type': 'ListItem',
            position: 3,
            name: 'アンバー展示',
            item: absoluteUrl('cyberAmberGallery', 'ja'),
          },
          {
            '@type': 'ListItem',
            position: 4,
            name: 'すべての特集',
            item: SITE_URL + localizedPath('cyberAmberZones', 'ja'),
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
      <CyberAmberZonesApp locale="ja" />
      <SeoNoscriptSnapshot locale="ja" includeAmbers={false} includeZones />
    </>
  )
}
