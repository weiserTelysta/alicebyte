import { CyberAmberGalleryApp } from '@/src/amber/CyberAmberGalleryApp'
import { SeoNoscriptSnapshot } from '@/src/amber/SeoNoscriptSnapshot'
import { SITE_URL, absoluteUrl, localizedPath, routeByKey } from '@/src/site/routes'
import { pageMetadata } from '@/src/site/seo'

export const metadata = pageMetadata('cyberAmberGallery', 'en')

export default function Page() {
  const schema = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'CollectionPage',
        name: 'Amber Gallery · Cyber Amber',
        url: absoluteUrl('cyberAmberGallery', 'en'),
        inLanguage: 'en',
        description: routeByKey.cyberAmberGallery.descriptions.en,
        isPartOf: { '@id': SITE_URL + '/en#website' },
        publisher: { '@id': SITE_URL + '/#studio' },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'AliceByte', item: absoluteUrl('home', 'en') },
          { '@type': 'ListItem', position: 2, name: 'Products', item: absoluteUrl('products', 'en') },
          {
            '@type': 'ListItem',
            position: 3,
            name: 'Cyber Amber',
            item: absoluteUrl('cyberAmber', 'en'),
          },
          {
            '@type': 'ListItem',
            position: 4,
            name: 'Amber Gallery',
            item: SITE_URL + localizedPath('cyberAmberGallery', 'en'),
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
      <CyberAmberGalleryApp locale="en" />
      <SeoNoscriptSnapshot locale="en" includeAmbers includeZones />
    </>
  )
}
