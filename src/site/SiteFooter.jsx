'use client'

import { usePathname } from 'next/navigation'
import { FloatingIsland } from './FloatingIsland'
import { normalizePathname, routeFromPathname } from './routes'

export function SiteFooter({ locale }) {
  const pathname = normalizePathname(usePathname())
  const match = routeFromPathname(pathname)
  const isImmersive = Boolean(match?.route.immersive)

  return (
    <>
      {!isImmersive && (
        <footer className="wrap footer">
          <small>© 2026 AliceByte</small>
        </footer>
      )}
      <FloatingIsland locale={locale} />
    </>
  )
}
