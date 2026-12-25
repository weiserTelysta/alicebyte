'use client'

import { useEffect, useState } from 'react'
import { amberUi } from './amberI18n'

const DISMISSED_KEY = 'amber_dismissed_ann_v1'

export function isSafeClientLink(raw) {
  const s = String(raw || '').trim()
  if (!s || /[\u0000-\u001f\u007f\s"'<>`\\]/.test(s)) return false
  if (s.startsWith('/') && !s.startsWith('//')) return true
  try {
    const parsed = new URL(s)
    return parsed.protocol === 'https:'
  } catch {
    return false
  }
}

function readDismissedIds() {
  try {
    const raw = localStorage.getItem(DISMISSED_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return new Set(Array.isArray(parsed) ? parsed.map(String) : [])
  } catch {
    return new Set()
  }
}

function writeDismissedIds(set) {
  try {
    localStorage.setItem(DISMISSED_KEY, JSON.stringify([...set].slice(-40)))
  } catch {}
}

export function AnnouncementBar({ locale = 'zh' }) {
  const ui = amberUi[locale] || amberUi.zh
  const [announcements, setAnnouncements] = useState([])
  const [dismissed, setDismissed] = useState(() => new Set())

  useEffect(() => {
    setDismissed(readDismissedIds())
    let cancelled = false
    fetch('/api/announcements', { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled || !Array.isArray(data?.items)) return
        setAnnouncements(data.items)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  const visible = announcements.filter((a) => a && a.id && !dismissed.has(String(a.id)))
  if (!visible.length) return null

  const active = visible[0]
  const level = active.level === 'warning' || active.level === 'notice' ? active.level : 'info'
  const safeLink = isSafeClientLink(active.linkUrl) ? active.linkUrl : ''
  const isExternal = safeLink.startsWith('https://')

  function handleDismiss(id) {
    const next = new Set(dismissed)
    next.add(String(id))
    setDismissed(next)
    writeDismissedIds(next)
  }

  return (
    <aside className={`site-announcement-bar level-${level}`} role="status" aria-live="polite">
      <div className="site-announcement-main">
        <span className="site-announcement-tag">{ui.notifTypes?.announcement || '全站公告'}</span>
        <strong className="site-announcement-title">{active.title}</strong>
        {active.body && <span className="site-announcement-body">{active.body}</span>}
        {safeLink && (
          <a
            href={safeLink}
            className="site-announcement-link"
            {...(isExternal ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
          >
            {ui.announcementLink || '查看详情'} →
          </a>
        )}
      </div>
      <button
        type="button"
        className="site-announcement-close"
        aria-label={ui.announcementClose || '关闭公告'}
        onClick={() => handleDismiss(active.id)}
      >
        ×
      </button>
    </aside>
  )
}
