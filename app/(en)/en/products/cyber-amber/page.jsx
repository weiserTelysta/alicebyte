import { CyberAmberApp } from '@/src/amber/CyberAmberApp'
import { SeoNoscriptSnapshot } from '@/src/amber/SeoNoscriptSnapshot'
import { cyberAmberCopy } from '@/src/site/content'
import { SITE_URL, absoluteUrl, localizedPath, routeByKey } from '@/src/site/routes'
import { pageMetadata } from '@/src/site/seo'

export const metadata = pageMetadata('cyberAmber', 'en')

export default function Page() {
  const schema = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': ['WebApplication', 'SoftwareApplication'],
        name: 'Cyber Amber',
        alternateName: ['AliceByte Cyber Amber', '赛博琥珀'],
        applicationCategory: 'MultimediaApplication',
        operatingSystem: 'Web, Chrome, Edge, Firefox, Safari',
        browserRequirements: 'Requires WebAssembly and a modern browser',
        isAccessibleForFree: true,
        url: absoluteUrl('cyberAmber', 'en'),
        inLanguage: 'en',
        description: routeByKey.cyberAmber.descriptions.en,
        featureList: [
          'Slice exact seconds via DASH sidx byte-range requests without downloading the full video',
          '100% local in-browser ffmpeg.wasm encoding with zero video or cookie uploads',
          'Two-pass 256-color palette generation with Bayer dithering for sharp, compact GIFs',
        ],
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
      <SeoNoscriptSnapshot locale="en" includeAmbers includeZones />
    </>
  )
}
