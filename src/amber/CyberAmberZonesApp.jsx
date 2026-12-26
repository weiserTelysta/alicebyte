'use client'

import '../fonts/noto-serif-sc.css'
import Link from 'next/link'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { cyberAmberCopy } from '../site/content'
import { fetchSessionWithRefresh } from '../shared/authClient'
import { localizedPath } from '../site/routes'
import { amberUi } from './amberI18n'
import styles from './amber.module.css'

export function CyberAmberZonesApp({ locale = 'zh' }) {
  const copy = cyberAmberCopy[locale] || cyberAmberCopy.zh
  const ui = amberUi[locale] || amberUi.zh
  const galleryHref = localizedPath('cyberAmberGallery', locale)

  const [zones, setZones] = useState([])
  const [maxHeat, setMaxHeat] = useState(0)
  const [loading, setLoading] = useState(true)
  const [sort, setSort] = useState('heat')
  const [category, setCategory] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [user, setUser] = useState(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [accountSlot, setAccountSlot] = useState(null)
  const menuWrapRef = useRef(null)

  const localizedZoneName = useCallback(
    (z) => (locale === 'en' ? z.nameEn || z.nameZh : locale === 'ja' ? z.nameJa || z.nameZh : z.nameZh),
    [locale]
  )

  const localizedZoneTagline = useCallback(
    (z) =>
      locale === 'en'
        ? z.taglineEn || z.taglineZh
        : locale === 'ja'
          ? z.taglineJa || z.taglineZh
          : z.taglineZh,
    [locale]
  )

  const catLabel = useCallback((id) => copy.tags.find((c) => c.id === id)?.label || '', [copy.tags])

  useEffect(() => {
    let active = true
    let lastCheckedAt = 0
    setAccountSlot(document.getElementById('immersive-account-slot'))
    const syncSession = async () => {
      lastCheckedAt = Date.now()
      try {
        const data = await fetchSessionWithRefresh()
        if (active && data.ok) setUser(data.user || null)
      } catch {}
    }
    syncSession()
    const onVisible = () => {
      if (!document.hidden && Date.now() - lastCheckedAt >= 60_000) {
        syncSession()
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      active = false
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  useEffect(() => {
    if (!menuOpen) return
    const onDocClick = (e) => {
      if (!menuWrapRef.current?.contains(e.target)) setMenuOpen(false)
    }
    const onKey = (e) => {
      if (e.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('click', onDocClick)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('click', onDocClick)
      document.removeEventListener('keydown', onKey)
    }
  }, [menuOpen])

  useEffect(() => {
    const t = setTimeout(() => setSearchQuery(searchInput.trim()), 220)
    return () => clearTimeout(t)
  }, [searchInput])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    const params = new URLSearchParams({ sort })
    if (category) params.set('category', category)
    if (searchQuery) params.set('q', searchQuery)
    fetch(`/api/zones?${params.toString()}`, { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : { items: [], maxHeatScore: 0 }))
      .then((data) => {
        if (cancelled) return
        setZones(Array.isArray(data.items) ? data.items : [])
        setMaxHeat(Number(data.maxHeatScore) || 0)
      })
      .catch(() => {
        if (!cancelled) setZones([])
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [sort, category, searchQuery])

  const leaderboard = useMemo(() => {
    return [...zones].sort((a, b) => (a.heatRank || 999) - (b.heatRank || 999)).slice(0, 10)
  }, [zones])

  const effectiveMaxHeat = useMemo(() => {
    if (maxHeat > 0) return maxHeat
    return zones.reduce((m, z) => Math.max(m, Number(z.heatScore) || 0), 1)
  }, [maxHeat, zones])

  const handleLogout = useCallback(async () => {
    setMenuOpen(false)
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {})
    setUser(null)
  }, [])

  const topRightSlot = (
    <div className="top-account-cluster">
      <div ref={menuWrapRef} style={{ position: 'relative' }}>
        {user ? (
          <>
            <button
              type="button"
              className="avatar-trigger"
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              onClick={() => setMenuOpen((v) => !v)}
            >
              <span className="avatar-circle">
                {user.avatarUrl ? (
                  <img src={user.avatarUrl} alt={user.displayName} crossOrigin="anonymous" />
                ) : (
                  (user.displayName || 'A').slice(0, 1).toUpperCase()
                )}
              </span>
              <span className="avatar-name">{user.displayName}</span>
            </button>
            {menuOpen && (
              <div className="account-dropdown" role="menu">
                <div className="account-dropdown-head">
                  <strong>{user.displayName}</strong>
                  <small>
                    #{user.publicUid} · {ui.roles[user.role] || ui.roles.user}
                  </small>
                </div>
                <a href={`/alicebyte-console/?tab=mine&lang=${locale}`} role="menuitem">
                  <span>{ui.myAmbers}</span>
                </a>
                <a href={`/alicebyte-console/?tab=profile&lang=${locale}`} role="menuitem">
                  <span>{ui.accountProfile}</span>
                </a>
                {(user.role === 'admin' || user.role === 'superadmin') && (
                  <a href={`/alicebyte-console/?tab=pending&lang=${locale}`} role="menuitem">
                    <span>{ui.consoleLink}</span>
                  </a>
                )}
                <button type="button" role="menuitem" className="danger" onClick={handleLogout}>
                  <span>{copy.logout}</span>
                </button>
              </div>
            )}
          </>
        ) : (
          <Link href={galleryHref} className="top-login-btn" prefetch={false}>
            {copy.accountTrigger}
          </Link>
        )}
      </div>
    </div>
  )

  return (
    <div className={styles.root}>
      {accountSlot && createPortal(topRightSlot, accountSlot)}
      <main className={`${styles.main} ${styles.galleryMain} wrap`}>
        <section className="zones-page-shell" aria-labelledby="zones-page-heading">
          <div className="zone-crumb-row">
            <Link href={galleryHref} className="zone-crumb-link" prefetch={false}>
              {ui.zoneAllCrumb}
            </Link>
            <span className="zone-crumb-sep" aria-hidden="true">
              /
            </span>
            <span>{ui.zonesPageTitle}</span>
          </div>

          <div className="community-head">
            <h1 id="zones-page-heading">{ui.zonesPageTitle}</h1>
            <div className="gallery-search-box">
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.5-3.5" />
              </svg>
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={ui.zonesSearchPlaceholder}
                aria-label={ui.zonesSearchPlaceholder}
              />
              {searchInput && (
                <button
                  type="button"
                  className="gallery-search-clear"
                  aria-label={ui.clearSearch}
                  onClick={() => {
                    setSearchInput('')
                    setSearchQuery('')
                  }}
                >
                  ×
                </button>
              )}
            </div>
          </div>

          <div className="community-bar">
            <div className="sort-tabs" role="tablist">
              {[
                ['heat', ui.zonesSortHeat],
                ['count', ui.zonesSortCount],
                ['latest', ui.zonesSortLatest],
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={sort === key}
                  className={sort === key ? 'active' : ''}
                  onClick={() => setSort(key)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="tag-bar-wrap">
              <div className="tag-chips">
                <button
                  type="button"
                  className={!category ? 'active' : ''}
                  onClick={() => setCategory('')}
                >
                  {copy.allTags}
                </button>
                {copy.tags.slice(0, 7).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={category === item.id ? 'active' : ''}
                    onClick={() => setCategory(item.id)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="zones-editorial-split zones-editorial-page">
            <div className="zones-directory-col">
              {loading ? (
                <div className="zones-empty-note">{ui.loading}</div>
              ) : !zones.length ? (
                <div className="zones-empty-note">{ui.zonesEmpty}</div>
              ) : (
                <div className="zones-editorial-list">
                  {zones.map((z, idx) => {
                    const name = localizedZoneName(z)
                    const tagline = localizedZoneTagline(z)
                    const cat = z.baseCategory ? catLabel(z.baseCategory) : ''
                    const rankNum = z.heatRank || idx + 1
                    return (
                      <Link
                        key={z.id}
                        href={`${galleryHref}?zone=${encodeURIComponent(z.slug)}`}
                        className="zone-editorial-row"
                        style={z.accentHex ? { '--z-accent': z.accentHex } : undefined}
                        prefetch={false}
                      >
                        <span className={'zone-editorial-idx' + (rankNum <= 3 ? ' top' : '')}>
                          {String(rankNum).padStart(2, '0')}
                        </span>
                        <div className="zone-editorial-body">
                          <div className="zone-editorial-title-line">
                            <strong className="zone-editorial-title">{name}</strong>
                            {z.isPinned && <span className="zone-pin-word">{ui.zonePinnedBadge}</span>}
                            {cat && <span className="zone-editorial-cat">{cat}</span>}
                          </div>
                          {tagline && <p className="zone-editorial-tagline">{tagline}</p>}
                          {Array.isArray(z.subTags) && z.subTags.length > 0 && (
                            <div className="zone-editorial-tags">
                              {z.subTags.slice(0, 5).map((st) => (
                                <span key={st}>#{st}</span>
                              ))}
                            </div>
                          )}
                        </div>
                        <span className="zone-editorial-count">{ui.zoneCount(z.amberCount || 0)}</span>
                      </Link>
                    )
                  })}
                </div>
              )}
            </div>

            <aside className="zones-heat-col" aria-label={ui.zoneHeatBoardTitle}>
              <div className="zones-col-head">
                <h2>{ui.zoneHeatBoardTitle}</h2>
                <span className="zones-heat-window">{ui.zoneHeatWindow}</span>
              </div>
              {leaderboard.length > 0 ? (
                <ol className="zones-heat-list">
                  {leaderboard.map((z, idx) => {
                    const rank = z.heatRank || idx + 1
                    const heatVal = Number(z.heatScore) || 0
                    const pct = Math.max(
                      12,
                      Math.min(100, Math.round((heatVal / effectiveMaxHeat) * 100))
                    )
                    return (
                      <li key={z.id}>
                        <Link
                          href={`${galleryHref}?zone=${encodeURIComponent(z.slug)}`}
                          className="zone-heat-row"
                          style={z.accentHex ? { '--z-accent': z.accentHex } : undefined}
                          prefetch={false}
                        >
                          <div className="zone-heat-top">
                            <span className={'zone-heat-rank' + (rank <= 3 ? ' top' : '')}>
                              {String(rank).padStart(2, '0')}
                            </span>
                            <span className="zone-heat-name">{localizedZoneName(z)}</span>
                            {z.isPinned && <span className="zone-pin-word">{ui.zonePinnedBadge}</span>}
                            <span className="zone-heat-val">{z.heatDisplay ?? Math.round(heatVal)}</span>
                          </div>
                          <div className="zone-heat-track" aria-hidden="true">
                            <span className="zone-heat-fill" style={{ width: `${pct}%` }} />
                          </div>
                        </Link>
                      </li>
                    )
                  })}
                </ol>
              ) : (
                <p className="zones-empty-note">{ui.zonesEmpty}</p>
              )}
            </aside>
          </div>
        </section>

        <footer className={`${styles.immersiveFoot} ${styles.galleryFoot}`}>
          <small>{copy.footerPrivacy}</small>
          <small className={styles.footRight}>
            <span>© 2026 AliceByte</span>
          </small>
        </footer>
      </main>
    </div>
  )
}
