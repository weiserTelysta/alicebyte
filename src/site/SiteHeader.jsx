'use client'

import Link from 'next/link'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { usePathname } from 'next/navigation'
import { palettes } from '../palette/colors'
import { commonCopy } from './content'
import { reveal } from '../shared/effects'
import { useCurrentHash, usePalette, setPalette } from './browserState'
import { localizedPath, locales, normalizePathname, routeFromPathname, routes } from './routes'

function GlobeIcon() {
  return (
    <svg className="icon">
      <use href="#globe" />
    </svg>
  )
}

export function SiteHeader({ locale }) {
  const pathname = normalizePathname(usePathname())
  const match = routeFromPathname(pathname)
  const activeKey = match?.route.key
  const palette = usePalette()
  const hash = useCurrentHash()
  const [themeOpen, setThemeOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [focusTheme, setFocusTheme] = useState(false)
  const themeTrigger = useRef(null)
  const themeChooser = useRef(null)
  const themeControl = useRef(null)
  const menuButton = useRef(null)
  const nav = useRef(null)
  const header = useRef(null)
  const text = commonCopy[locale]
  const info = locales[locale]
  const targetLocale = locale === 'zh' ? 'en' : 'zh'
  const secondLocale = locale === 'ja' ? 'en' : 'ja'
  const targetKey = activeKey || 'home'
  const languageHref = localizedPath(targetKey, targetLocale) + (hash || '')

  useLayoutEffect(() => {
    setThemeOpen(false)
    setMenuOpen(false)
  }, [pathname])

  useEffect(() => {
    if (menuOpen) nav.current?.querySelector('a')?.focus({ preventScroll: true })
  }, [menuOpen])

  useEffect(() => {
    if (!themeOpen || !focusTheme) return
    themeChooser.current?.querySelector('[aria-pressed="true"]')?.focus()
    setFocusTheme(false)
  }, [themeOpen, focusTheme])

  useEffect(() => {
    if (!themeOpen && !menuOpen) return
    const closeOutside = (event) => {
      if (!themeControl.current?.contains(event.target)) setThemeOpen(false)
      if (!header.current?.contains(event.target)) setMenuOpen(false)
    }
    const closeOnFocus = (event) => {
      if (!themeControl.current?.contains(event.target)) setThemeOpen(false)
      if (!header.current?.contains(event.target)) setMenuOpen(false)
    }
    const closeOnEscape = (event) => {
      if (event.key !== 'Escape') return
      if (themeOpen) {
        setThemeOpen(false)
        themeTrigger.current?.focus()
      } else if (menuOpen) {
        setMenuOpen(false)
        menuButton.current?.focus()
      }
    }
    document.addEventListener('click', closeOutside)
    document.addEventListener('focusin', closeOnFocus)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('click', closeOutside)
      document.removeEventListener('focusin', closeOnFocus)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [themeOpen, menuOpen])

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) {
        setThemeOpen(false)
        setMenuOpen(false)
      }
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])

  function showThemes(open, focus = false) {
    setThemeOpen(open)
    setFocusTheme(open && focus)
    if (open) setMenuOpen(false)
  }

  function chooseTheme(event, id) {
    if (palette !== id) reveal(event, () => setPalette(id))
    setThemeOpen(false)
    themeTrigger.current?.focus({ preventScroll: true })
  }

  function chooserKeys(event) {
    if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return
    const choices = [...themeChooser.current.querySelectorAll('button')]
    const active = choices.indexOf(event.target)
    if (active < 0) return
    event.preventDefault()
    choices[(active + (event.key === 'ArrowUp' ? -1 : 1) + choices.length) % choices.length].focus()
  }

  function showMenu(open) {
    setMenuOpen(open)
    if (open) setThemeOpen(false)
  }

  function followLanguage(event) {
    event.currentTarget.href = languageHref.split('#')[0] + window.location.hash
  }

  return (
    <>
      <svg className="symbols" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
        <symbol id="arrow" viewBox="0 0 24 24">
          <path d="M3 12h17m-7-7 7 7-7 7" />
        </symbol>
        <symbol id="diagonal" viewBox="0 0 24 24">
          <path d="M5 19 19 5M6 5h13v13" />
        </symbol>
        <symbol id="globe" viewBox="0 0 24 24">
          <circle cx="12" cy="12" r="9.5" />
          <ellipse cx="12" cy="12" rx="4.3" ry="9.5" />
          <path d="M2.5 12h19" />
        </symbol>
      </svg>
      <header ref={header} className={'masthead' + (menuOpen ? ' open' : '')}>
        <div className="wrap navbar">
          <Link
            className="brand"
            href={localizedPath('home', locale)}
            aria-label="AliceByte"
            prefetch={false}
          >
            <img
              className="emblem"
              src="/brand/AliceByte_Emblem_Color.svg"
              width="55"
              height="52"
              alt=""
            />
            <img
              className="original"
              src="/brand/AliceByte_Wordmark_Color.svg"
              width="168"
              height="40"
              alt="AliceByte"
            />
            <img
              className="reverse"
              src="/brand/AliceByte_Wordmark_White.svg"
              width="168"
              height="40"
              alt="AliceByte"
            />
          </Link>
          <nav id="nav" ref={nav} aria-label={text.navigation}>
            {routes.map((route) => {
              const href = localizedPath(route.key, locale)
              return (
                <Link
                  key={route.key}
                  href={href}
                  prefetch={false}
                  aria-current={activeKey === route.key ? 'page' : undefined}
                >
                  {route[locale]}
                </Link>
              )
            })}
            <div className="language-menu">
              <a href={languageHref} hrefLang={targetLocale} onClick={followLanguage}>
                {targetLocale === 'zh' ? '中文' : 'English'}
              </a>
              <a href={localizedPath(targetKey, secondLocale) + (hash || '')} hrefLang={secondLocale}>
                {secondLocale === 'ja' ? '日本語' : 'English'}
              </a>
            </div>
          </nav>
          <div className="utilities">
            <a
              id="language"
              hrefLang={targetLocale}
              className="language"
              href={languageHref}
              aria-label={info.switchTitle}
              title={info.switchTitle}
              onClick={followLanguage}
            >
              <GlobeIcon />
              <span>{info.switchLabel}</span>
            </a>
            <a
              className="language"
              hrefLang={secondLocale}
              href={localizedPath(targetKey, secondLocale) + (hash || '')}
            >
              {secondLocale === 'ja' ? '日本語' : 'EN'}
            </a>
            <i></i>
            <div className="theme-control" ref={themeControl}>
              <button
                id="theme"
                ref={themeTrigger}
                aria-label={text.chooseTheme}
                aria-expanded={themeOpen}
                aria-controls="themes"
                onClick={(event) => showThemes(!themeOpen, !event.detail)}
              >
                <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M12 2.5a9.5 9.5 0 1 0 0 19c1.8 0 2.5-1.4 1.7-2.9-1.2-2.3.1-3.9 2.2-3.9h1.4c2.9 0 4.3-1.8 4.3-4.1C21.6 6 17 2.5 12 2.5Z" />
                  <g fill="currentColor" stroke="none">
                    <circle cx="6.8" cy="12.6" r="1.3" />
                    <circle cx="8.4" cy="8" r="1.3" />
                    <circle cx="13" cy="6.6" r="1.3" />
                    <circle cx="17.1" cy="9" r="1.3" />
                  </g>
                </svg>
              </button>
              <div
                id="themes"
                ref={themeChooser}
                role="group"
                aria-label={text.chooseTheme}
                hidden={!themeOpen}
                onKeyDown={chooserKeys}
              >
                {palettes.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={palette === item.id}
                    onClick={(event) => chooseTheme(event, item.id)}
                  >
                    <span
                      style={{
                        background: 'linear-gradient(140deg,' + item.gradient.join(',') + ')',
                      }}
                    />
                    <b>{locale !== 'zh' ? item.title : item.zh + ' ' + item.title}</b>
                    <small>{text[item.mode]}</small>
                  </button>
                ))}
              </div>
            </div>
            <button
              id="menu"
              ref={menuButton}
              aria-expanded={menuOpen}
              aria-controls="nav"
              aria-label={text.menu}
              onClick={() => showMenu(!menuOpen)}
            >
              <span></span>
            </button>
          </div>
        </div>
      </header>
    </>
  )
}
