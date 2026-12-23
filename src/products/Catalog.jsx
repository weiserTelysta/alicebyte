'use client'

import Link from 'next/link'
import { useEffect, useRef } from 'react'
import { followLight } from '../shared/effects'
import { localizedPath } from '../site/routes'
import { productsCopy } from '../site/content'
import { categories, productHref } from './catalog'

function CyberAmberGlyph() {
  return (
    <svg className="product-glyph" viewBox="0 0 180 124" aria-hidden="true">
      <defs>
        <linearGradient id="amberGem" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.92" />
          <stop offset="55%" stopColor="#f5b864" stopOpacity="0.88" />
          <stop offset="100%" stopColor="var(--link)" stopOpacity="0.82" />
        </linearGradient>
        <radialGradient id="amberHalo" cx="50%" cy="50%" r="55%">
          <stop offset="0%" stopColor="#f6bd68" stopOpacity="0.34" />
          <stop offset="100%" stopColor="#f6bd68" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="92" cy="62" r="56" fill="url(#amberHalo)" />
      <g stroke="currentColor" strokeOpacity="0.26" strokeWidth="1.15" fill="none">
        <line x1="20" y1="30" x2="62" y2="48" />
        <line x1="20" y1="30" x2="46" y2="88" />
        <line x1="62" y1="48" x2="122" y2="34" />
        <line x1="122" y1="34" x2="158" y2="68" />
        <line x1="118" y1="90" x2="158" y2="68" />
        <line x1="46" y1="88" x2="118" y2="90" />
      </g>
      <g fill="currentColor" fillOpacity="0.45">
        <circle cx="20" cy="30" r="2.6" />
        <circle cx="46" cy="88" r="2.2" />
        <circle cx="122" cy="34" r="2.5" />
        <circle cx="158" cy="68" r="2.8" />
        <circle cx="118" cy="90" r="2.1" />
      </g>
      <polygon
        points="90,18 126,42 114,96 66,96 54,42"
        fill="url(#amberGem)"
        fillOpacity="0.24"
        stroke="url(#amberGem)"
        strokeWidth="1.8"
      />
      <polygon points="90,32 112,48 104,82 76,82 68,48" fill="url(#amberGem)" fillOpacity="0.34" />
      <polygon points="84,50 84,74 104,62" fill="currentColor" fillOpacity="0.9" />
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
          <div className="category-head">
            <h2>{group[locale]}</h2>
            {group.subtitle?.[locale] && <p>{group.subtitle[locale]}</p>}
          </div>
          <div className="product-grid">
            {group.products.map((product) => {
              const href = product.routeKey
                ? localizedPath(product.routeKey, locale)
                : productHref(product.href)
              const cardBody = (
                <>
                  <span className="grain" aria-hidden="true"></span>
                  <div className="product-visual" aria-hidden="true">
                    <CyberAmberGlyph />
                  </div>
                  <div className="product-info">
                    <div className="product-top">
                      {product.badge?.[locale] && (
                        <span className="product-badge">{product.badge[locale]}</span>
                      )}
                      <span className="product-arrow" aria-hidden="true">
                        <svg className="icon">
                          <use href="#diagonal" />
                        </svg>
                      </span>
                    </div>
                    <h3>{product[locale]}</h3>
                    {product.summary?.[locale] && (
                      <p className="product-summary">{product.summary[locale]}</p>
                    )}
                    {product.tags?.[locale]?.length ? (
                      <ul className="product-tags">
                        {product.tags[locale].map((tag) => (
                          <li key={tag}>{tag}</li>
                        ))}
                      </ul>
                    ) : null}
                    <div className="product-cta">
                      <span>{product.cta?.[locale] || product[locale]}</span>
                      <svg className="icon" aria-hidden="true">
                        <use href="#arrow" />
                      </svg>
                    </div>
                  </div>
                </>
              )

              const cardStyle = product.transitionName
                ? { viewTransitionName: product.transitionName }
                : undefined

              // Use a native <a> for COOP/COEP immersive products so MPA @view-transition morphs
              // smoothly AND guarantees a fresh isolated browsing context (SharedArrayBuffer).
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
