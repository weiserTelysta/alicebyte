'use client'

import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { commonCopy } from './content'
import { normalizePathname, routeFromPathname } from './routes'

export function SiteFooter({ locale }) {
  const pathname = normalizePathname(usePathname())
  const match = routeFromPathname(pathname)
  const isImmersive = Boolean(match?.route.immersive)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (isImmersive) return
    const update = () => setVisible(scrollY > innerHeight)
    update()
    addEventListener('scroll', update, { passive: true })
    addEventListener('resize', update)
    return () => {
      removeEventListener('scroll', update)
      removeEventListener('resize', update)
    }
  }, [isImmersive])

  if (isImmersive) return null

  return (
    <footer className="wrap footer">
      <small>© 2026 AliceByte</small>
      <a
        className={'top glass' + (visible ? ' visible' : '')}
        href="#top"
        aria-label={commonCopy[locale].backToTop}
        aria-hidden={visible ? undefined : 'true'}
        tabIndex={visible ? undefined : -1}
      >
        <svg className="icon">
          <use href="#arrow" />
        </svg>
      </a>
    </footer>
  )
}
