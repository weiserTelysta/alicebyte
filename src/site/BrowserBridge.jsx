'use client'

import { useEffect, useLayoutEffect, useRef } from 'react'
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
  const entrance = useRef(null)
  const exit = useRef(null)
  const lastPage = useRef(pathname)
  const router = useRouter()
  const match = routeFromPathname(pathname)

  const redirectLegacyHash = () => {
    if (match?.route.key !== 'home') return
    if (location.hash === '#products') router.replace(localizedPath('products', match.locale))
    if (location.hash === '#about') router.replace(localizedPath('about', match.locale))
  }

  useLayoutEffect(() => {
    const previous = lastPage.current
    lastPage.current = pathname
    syncPagePresentation(pathname)
    exit.current?.cancel()
    entrance.current?.cancel()
    if (previous !== pathname && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const home = match?.route.key === 'home'
      const main = document.querySelector('main')
      entrance.current = main?.animate?.(
        [
          {
            opacity: 0.55,
            transform: home ? 'scale(.993)' : 'translateY(6px)',
            transformOrigin: '50% 24vh',
          },
          { opacity: 1, transform: 'none', transformOrigin: '50% 24vh' },
        ],
        { duration: home ? 240 : 200, easing: 'cubic-bezier(.22,1,.36,1)' }
      )
    }
    syncFromLocation()
    redirectLegacyHash()
  }, [pathname])

  useEffect(() => {
    // The two light pages can be prepared together while the browser is idle.
    // Keep the WebGL home and the colour tool out of this queue.
    const limited = navigator.connection?.saveData || navigator.connection?.effectiveType?.includes('2g')
    let idle
    if (match?.locale && !limited) {
      const prime = () => {
        for (const key of ['products', 'about']) {
          const path = localizedPath(key, match.locale)
          if (location.pathname !== path) router.prefetch(path)
        }
      }
      idle = window.requestIdleCallback
        ? requestIdleCallback(prime, { timeout: 700 })
        : setTimeout(prime, 80)
    }
    function destination(event) {
      const link = event.target.closest?.('a[href]')
      if (
        !link ||
        link.target ||
        link.hasAttribute('download') ||
        link.dataset.nativeTransition === 'true' ||
        link.origin !== location.origin ||
        link.pathname === location.pathname
      )
        return
      const next = routeFromPathname(link.pathname)
      if (next && next.locale === match?.locale && !next.route.immersive) return link.pathname
    }
    function warm(event) {
      if (limited) return
      const next = destination(event)
      if (next) router.prefetch(next)
    }
    function start(event) {
      if (
        event.button ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.shiftKey ||
        !destination(event) ||
        matchMedia('(prefers-reduced-motion: reduce)').matches
      )
        return
      // Never hold navigation for the exit. Delay gently so prefetched swaps never flash.
      exit.current?.cancel()
      exit.current = document
        .querySelector('main')
        ?.animate?.([{ opacity: 1 }, { opacity: 0.86, offset: 0.4 }, { opacity: 1 }], {
          duration: 380,
          delay: 55,
          easing: 'ease-out',
        })
    }
    for (const name of ['pointerover', 'focusin', 'touchstart'])
      document.addEventListener(name, warm, { passive: true })
    document.addEventListener('click', start, true)
    return () => {
      for (const name of ['pointerover', 'focusin', 'touchstart'])
        document.removeEventListener(name, warm)
      if (idle !== undefined) {
        if (window.cancelIdleCallback) cancelIdleCallback(idle)
        else clearTimeout(idle)
      }
      document.removeEventListener('click', start, true)
      exit.current?.cancel()
    }
  }, [match?.locale, router])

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
