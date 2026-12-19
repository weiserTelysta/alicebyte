'use client'

import { useEffect, useLayoutEffect } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { bodyPageForPathname, localizedPath, normalizePathname, routeFromPathname } from './routes'
import { initializeBrowserState, syncFromLocation, watchBrowserHistory } from './browserState'

function syncPagePresentation(pathname) {
  const path = normalizePathname(pathname)
  const page = bodyPageForPathname(path)
  document.body.classList.toggle('home', page === 'home')
  document.body.dataset.page = page
}

export function BrowserBridge() {
  const pathname = usePathname()
  const router = useRouter()
  const match = routeFromPathname(pathname)

  const redirectLegacyHash = () => {
    if (match?.route.key !== 'home') return
    if (location.hash === '#products') router.replace(localizedPath('products', match.locale))
    if (location.hash === '#about') router.replace(localizedPath('about', match.locale))
  }

  useLayoutEffect(() => {
    syncPagePresentation(pathname)
    syncFromLocation()
    redirectLegacyHash()
  }, [pathname])

  useEffect(() => {
    initializeBrowserState()
    return watchBrowserHistory()
  }, [])

  useEffect(() => {
    addEventListener('hashchange', redirectLegacyHash)
    return () => removeEventListener('hashchange', redirectLegacyHash)
  }, [pathname])

  return null
}
