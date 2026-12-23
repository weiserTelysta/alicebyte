import { CyberAmberApp } from '@/src/amber/CyberAmberApp'
import { cyberAmberCopy } from '@/src/site/content'
import { SITE_URL, absoluteUrl, localizedPath, routeByKey } from '@/src/site/routes'
import { pageMetadata } from '@/src/site/seo'

export const metadata = pageMetadata('cyberAmber', 'en')

export default function Page() {
  const schema = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'SoftwareApplication',
        name: 'Cyber Amber',
        applicationCategory: 'MultimediaApplication',
        operatingSystem: 'Web, Chrome, Edge, Firefox',
        url: absoluteUrl('cyberAmber', 'en'),
        inLanguage: 'en',
        description: routeByKey.cyberAmber.descriptions.en,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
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
            item: SITE_URL + localizedPath('cyberAmber', 'en'),
          },
        ],
      },
      {
        '@type': 'FAQPage',
        mainEntity: cyberAmberCopy.en.seoItems.map((item) => ({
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
      <CyberAmberApp locale="en" />
    </>
  )
}
