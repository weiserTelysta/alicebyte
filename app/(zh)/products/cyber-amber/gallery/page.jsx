import { CyberAmberGalleryApp } from '@/src/amber/CyberAmberGalleryApp'
import { SeoNoscriptSnapshot } from '@/src/amber/SeoNoscriptSnapshot'
import { SITE_URL, absoluteUrl, localizedPath, routeByKey } from '@/src/site/routes'
import { pageMetadata } from '@/src/site/seo'

export const metadata = pageMetadata('cyberAmberGallery', 'zh')

export default function Page() {
  const schema = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'CollectionPage',
        name: '琥珀陈列 · 赛博琥珀',
        url: absoluteUrl('cyberAmberGallery', 'zh'),
        inLanguage: 'zh-CN',
        description: routeByKey.cyberAmberGallery.descriptions.zh,
        isPartOf: { '@id': SITE_URL + '/#website' },
        publisher: { '@id': SITE_URL + '/#studio' },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'AliceByte', item: absoluteUrl('home', 'zh') },
          { '@type': 'ListItem', position: 2, name: '产品', item: absoluteUrl('products', 'zh') },
          { '@type': 'ListItem', position: 3, name: '赛博琥珀', item: absoluteUrl('cyberAmber', 'zh') },
          {
            '@type': 'ListItem',
            position: 4,
            name: '琥珀陈列',
            item: SITE_URL + localizedPath('cyberAmberGallery', 'zh'),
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
      <CyberAmberGalleryApp locale="zh" />
      <SeoNoscriptSnapshot locale="zh" includeAmbers includeZones />
    </>
  )
}
