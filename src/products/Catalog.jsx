import Link from 'next/link'
import { localizedPath } from '../site/routes'
import { productsCopy } from '../site/content'
import { categories, productHref } from './catalog'

export function Catalog({ locale }) {
  const groups = categories.filter((group) => group.products.length)
  if (!groups.length)
    return (
      <div className="upcoming">
        <p>{productsCopy[locale].comingSoon}</p>
        <Link href={localizedPath('color', locale)} className="catalog-tool" prefetch={false}>
          {
            {
              zh: '试用配色与对比度工具',
              en: 'Try the palette and contrast checker',
              ja: '色見本とコントラストを試す',
            }[locale]
          }{' '}
          ↗
        </Link>
      </div>
    )
  return groups.map((group) => (
    <section className="category" key={group[locale]}>
      <h2>{group[locale]}</h2>
      <div className="entries">
        {group.products.map((product) => {
          const href = productHref(product.href)
          const content = (
            <>
              <span>{product[locale]}</span>
              <svg className="icon">
                <use href="#diagonal" />
              </svg>
            </>
          )
          return href.startsWith('/') ? (
            <Link href={href} key={product[locale]} prefetch={false}>
              {content}
            </Link>
          ) : (
            <a href={href} key={product[locale]}>
              {content}
            </a>
          )
        })}
      </div>
    </section>
  ))
}
