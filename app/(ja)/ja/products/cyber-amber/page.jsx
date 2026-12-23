import { CyberAmberApp } from '@/src/amber/CyberAmberApp'
import { cyberAmberCopy } from '@/src/site/content'
import { SITE_URL, absoluteUrl, localizedPath, routeByKey } from '@/src/site/routes'
import { pageMetadata } from '@/src/site/seo'

export const metadata = pageMetadata('cyberAmber', 'ja')

export default function Page() {
  const schema = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'SoftwareApplication',
        name: 'サイバーアンバー Cyber Amber',
        applicationCategory: 'MultimediaApplication',
        operatingSystem: 'Web, Chrome, Edge, Firefox',
        url: absoluteUrl('cyberAmber', 'ja'),
        inLanguage: 'ja',
        description: routeByKey.cyberAmber.descriptions.ja,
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
    </>
  )
}
