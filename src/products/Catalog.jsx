'use client'

import Link from 'next/link'
import { useEffect, useRef } from 'react'
import { followLight } from '../shared/effects'
import { localizedPath } from '../site/routes'
import { productsCopy } from '../site/content'
import { categories, productHref } from './catalog'

function CyberAmberMark() {
  return (
    <svg className="product-glyph" viewBox="0 0 36 36" aria-hidden="true">
      <defs>
        <linearGradient id="amberFacet" x1="15%" y1="10%" x2="85%" y2="90%">
          <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.92" />
          <stop offset="100%" stopColor="#eab676" stopOpacity="0.86" />
        </linearGradient>
      </defs>
      <polygon
        points="18,4 31,13 26,31 10,31 5,13"
        fill="url(#amberFacet)"
        fillOpacity="0.16"
        stroke="url(#amberFacet)"
        strokeWidth="1.5"
      />
      <polygon points="15,13 15,23 24,18" fill="currentColor" fillOpacity="0.85" />
    </svg>
  )
}

export function Catalog({ locale }) {
  const containerRef = useRef(null)
  const groups = categories.filter((group) => group.products.length)

  useEffect(() => {
    const cards = containerRef.current?.querySelectorAll('.product-card')
    if (!cards) return
    cards.forEach((card) => followLight(card))
  }, [])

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

  return (
    <div className="catalog-groups" ref={containerRef}>
      {groups.map((group) => (
        <section className="category" key={group.id}>
          <h2 className="category-label">{group[locale]}</h2>
          <div className="product-grid">
            {group.products.map((product) => {
              const href = product.routeKey
                ? localizedPath(product.routeKey, locale)
                : productHref(product.href)
              const cardBody = (
                <>
                  <span className="grain" aria-hidden="true"></span>
                  <div className="product-head">
                    <CyberAmberMark />
                    <svg className="icon product-arrow" aria-hidden="true">
                      <use href="#diagonal" />
                    </svg>
                  </div>
                  <h3>{product[locale]}</h3>
                </>
              )

              const cardStyle = product.transitionName
                ? { viewTransitionName: product.transitionName }
                : undefined

              if (product.nativeTransition || !href.startsWith('/')) {
                return (
                  <a
                    key={product.id}
                    href={href}
                    className="product-card glass"
                    data-native-transition="true"
                    style={cardStyle}
                  >
                    {cardBody}
                  </a>
                )
              }
              return (
                <Link
                  key={product.id}
                  href={href}
                  className="product-card glass"
                  prefetch={false}
                  style={cardStyle}
                >
                  {cardBody}
                </Link>
              )
            })}
          </div>
        </section>
      ))}
    </div>
  )
}
