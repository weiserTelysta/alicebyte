'use client'

import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { collectDiagnostics, installGlobalErrorCapture } from '../shared/clientDiagnostics'
import { commonCopy } from './content'
import { normalizePathname, routeFromPathname } from './routes'

export function FloatingIsland({ locale }) {
  const pathname = normalizePathname(usePathname())
  const match = routeFromPathname(pathname)
  const isHome = match?.route.key === 'home'
  const isImmersive = Boolean(match?.route.immersive)
  const copy = commonCopy[locale] || commonCopy.zh

  const [showTop, setShowTop] = useState(false)
  const [open, setOpen] = useState(false)
  const [category, setCategory] = useState('bug')
  const [detail, setDetail] = useState('')
  const [contact, setContact] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  useEffect(() => {
    installGlobalErrorCapture()
  }, [])

  useEffect(() => {
    if (isHome) return
    const update = () => {
      const threshold = isImmersive ? 340 : innerHeight
      setShowTop(scrollY > threshold)
    }
    update()
    addEventListener('scroll', update, { passive: true })
    addEventListener('resize', update)
    return () => {
      removeEventListener('scroll', update)
      removeEventListener('resize', update)
    }
  }, [isHome, isImmersive])

  useEffect(() => {
    if (!open) return
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  if (isHome) return null

  async function handleSubmit(e) {
    e.preventDefault()
    if (detail.trim().length < 3) return
    setBusy(true)
    setMsg('')
    try {
      const res = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          category,
          detail: detail.trim(),
          contact: contact.trim(),
          pagePath: pathname,
          diagnostics: collectDiagnostics(locale),
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || copy.feedbackError)
      setMsg(copy.feedbackDone)
      setDetail('')
      setTimeout(() => {
        setOpen(false)
        setMsg('')
      }, 1100)
    } catch (err) {
      setMsg(err.message || copy.feedbackError)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <aside
        className={'floating-island glass' + (showTop ? ' expanded' : '')}
        aria-label={copy.feedbackLabel}
      >
        <button
          type="button"
          className="island-btn"
          onClick={() => {
            setMsg('')
            setOpen(true)
          }}
          aria-label={copy.feedbackLabel}
          title={copy.feedbackLabel}
        >
          <svg
            className="island-icon"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M10 6.5v4" />
            <circle cx="10" cy="13.5" r="0.6" fill="currentColor" />
            <path d="M4.5 14.5a7 7 0 1 1 2.7 1.8L3.5 17l1-2.5Z" />
          </svg>
          <span>{copy.feedbackShort}</span>
        </button>

        <span className="island-sep" aria-hidden="true" />

        <a
          className={'island-top top' + (showTop ? ' visible' : '')}
          href="#top"
          aria-label={copy.backToTop}
          title={copy.backToTop}
          aria-hidden={showTop ? undefined : 'true'}
          tabIndex={showTop ? undefined : -1}
        >
          <svg className="icon" viewBox="0 0 24 24">
            <use href="#arrow" />
          </svg>
        </a>
      </aside>

      {open && (
        <div
          className="island-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="feedback-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(false)
          }}
        >
          <div className="island-modal-card glass">
            <div className="island-modal-head">
              <h2 id="feedback-modal-title">{copy.feedbackTitle}</h2>
              <button
                type="button"
                className="island-modal-close"
                aria-label={locale === 'en' ? 'Close' : locale === 'ja' ? '閉じる' : '关闭'}
                onClick={() => setOpen(false)}
              >
                ×
              </button>
            </div>
            <form className="island-modal-form" onSubmit={handleSubmit}>
              <div className="island-cats" role="radiogroup">
                {[
                  ['bug', copy.feedbackCatBug],
                  ['slice', copy.feedbackCatSlice],
                  ['suggestion', copy.feedbackCatIdea],
                ].map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    role="radio"
                    aria-checked={category === key}
                    className={category === key ? 'active' : ''}
                    onClick={() => setCategory(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <label>
                {copy.feedbackDetailLabel}
                <textarea
                  rows={4}
                  required
                  minLength={3}
                  maxLength={600}
                  value={detail}
                  onChange={(e) => setDetail(e.target.value)}
                  placeholder={copy.feedbackPlaceholder}
                />
              </label>
              <label>
                {copy.feedbackContactLabel}
                <input
                  type="text"
                  maxLength={120}
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  placeholder={copy.feedbackContactPlaceholder}
                />
              </label>
              <p className="island-diag-note">{copy.feedbackDiagNote}</p>
              {msg && <p className="island-form-msg">{msg}</p>}
              <button type="submit" className="button primary" disabled={busy}>
                {busy ? '…' : copy.feedbackSubmit}
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  )
}
