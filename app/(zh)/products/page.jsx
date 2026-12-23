import { Catalog } from '@/src/products/Catalog'
import { productsCopy } from '@/src/site/content'
import { absoluteUrl } from '@/src/site/routes'
import { pageMetadata } from '@/src/site/seo'
import styles from '@/src/shared/inside.module.css'

export const metadata = pageMetadata('products', 'zh')

export default function Page() {
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: productsCopy.zh.title,
    url: absoluteUrl('products', 'zh'),
    mainEntity: {
      '@type': 'ItemList',
      itemListElement: [
        {
          '@type': 'ListItem',
          position: 1,
          name: '赛博琥珀',
          url: absoluteUrl('cyberAmber', 'zh'),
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
      <h1>{productsCopy.zh.title}</h1>
      <Catalog locale="zh" />
    </main>
  )
}
