import { Catalog } from '@/src/products/Catalog'
import { productsCopy } from '@/src/site/content'
import { pageMetadata } from '@/src/site/seo'
import styles from '@/src/shared/inside.module.css'

export const metadata = pageMetadata('products', 'en')

export default function Page() {
  return (
    <main className={`${styles.root} wrap inside`}>
      <h1>{productsCopy.en.title}</h1>
      <p>{productsCopy.en.lead}</p>
      <div className="catalog glass">
        <span className="grain" aria-hidden="true"></span>
        <span className="waves" aria-hidden="true"></span>
        <Catalog locale="en" />
      </div>
    </main>
  )
}
