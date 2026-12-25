import { CyberAmberZonesApp } from '@/src/amber/CyberAmberZonesApp'
import { SeoNoscriptSnapshot } from '@/src/amber/SeoNoscriptSnapshot'
import { SITE_URL, absoluteUrl, localizedPath, routeByKey } from '@/src/site/routes'
import { pageMetadata } from '@/src/site/seo'

export const metadata = pageMetadata('cyberAmberZones', 'en')

export default function Page() {
  const schema = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'CollectionPage',
        name: 'All Zones · Cyber Amber',
        url: absoluteUrl('cyberAmberZones', 'en'),
        inLanguage: 'en',
        description: routeByKey.cyberAmberZones.descriptions.en,
        isPartOf: { '@id': SITE_URL + '/en#website' },
        publisher: { '@id': SITE_URL + '/#studio' },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'AliceByte', item: absoluteUrl('home', 'en') },
          {
            '@type': 'ListItem',
            position: 2,
            name: 'Cyber Amber',
            item: absoluteUrl('cyberAmber', 'en'),
          },
          {
            '@type': 'ListItem',
            position: 3,
            name: 'Amber Gallery',
            item: absoluteUrl('cyberAmberGallery', 'en'),
          },
          {
            '@type': 'ListItem',
            position: 4,
            name: 'All Zones',
            item: SITE_URL + localizedPath('cyberAmberZones', 'en'),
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
      <CyberAmberZonesApp locale="en" />
      <SeoNoscriptSnapshot locale="en" includeAmbers={false} includeZones />
    </>
  )
}
