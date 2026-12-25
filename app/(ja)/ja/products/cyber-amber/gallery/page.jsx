import { CyberAmberGalleryApp } from '@/src/amber/CyberAmberGalleryApp'
import { SeoNoscriptSnapshot } from '@/src/amber/SeoNoscriptSnapshot'
import { SITE_URL, absoluteUrl, localizedPath, routeByKey } from '@/src/site/routes'
import { pageMetadata } from '@/src/site/seo'

export const metadata = pageMetadata('cyberAmberGallery', 'ja')

export default function Page() {
  const schema = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'CollectionPage',
        name: 'アンバー展示 · サイバーアンバー',
        url: absoluteUrl('cyberAmberGallery', 'ja'),
        inLanguage: 'ja',
        description: routeByKey.cyberAmberGallery.descriptions.ja,
        isPartOf: { '@id': SITE_URL + '/ja#website' },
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
            item: absoluteUrl('cyberAmber', 'ja'),
          },
          {
            '@type': 'ListItem',
            position: 4,
            name: 'アンバー展示',
            item: SITE_URL + localizedPath('cyberAmberGallery', 'ja'),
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
      <CyberAmberGalleryApp locale="ja" />
      <SeoNoscriptSnapshot locale="ja" includeAmbers includeZones />
    </>
  )
}
