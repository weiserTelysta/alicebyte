import { Catalog } from '@/src/products/Catalog'
import { productsCopy } from '@/src/site/content'
import { absoluteUrl } from '@/src/site/routes'
import { pageMetadata } from '@/src/site/seo'
import styles from '@/src/shared/inside.module.css'

export const metadata = pageMetadata('products', 'en')

export default function Page() {
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: productsCopy.en.title,
    url: absoluteUrl('products', 'en'),
    mainEntity: {
      '@type': 'ItemList',
      itemListElement: [
        {
          '@type': 'ListItem',
          position: 1,
          name: 'Cyber Amber',
          url: absoluteUrl('cyberAmber', 'en'),
        },
      ],
    },
  }
  return (
    <main className={`${styles.root} wrap inside`}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(schema).replaceAll('<', '\\u003c') }}
      />
      <h1>{productsCopy.en.title}</h1>
      <Catalog locale="en" />
    </main>
  )
}
