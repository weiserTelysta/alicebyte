'use client'

import { useEffect, useRef, useState } from 'react'
import { copyText } from '../shared/clipboard'
import { amberUi } from './amberI18n'
import { BRIDGE_LINKS, BRIDGE_VERSION } from './links'

export function PluginGuideModal({ locale = 'zh', open, onClose, onRecheck, onBeforeReload, copy }) {
  const ui = amberUi[locale] || amberUi.zh
  const dialogRef = useRef(null)
  const [tab, setTab] = useState('store')
  const [copiedUrl, setCopiedUrl] = useState('')
  const [checking, setChecking] = useState(false)
  const [clickedInstall, setClickedInstall] = useState(false)
  const [needsReload, setNeedsReload] = useState(false)

  useEffect(() => {
    const el = dialogRef.current
    if (!el) return
    if (open && !el.open) {
      setTab('store')
      setChecking(false)
      setClickedInstall(false)
      setNeedsReload(false)
      el.showModal()
    } else if (!open && el.open) {
      el.close()
    }
  }, [open])

  if (!open) return null

  async function copyExtAddr(addr) {
    const ok = await copyText(addr)
    if (ok) {
      setCopiedUrl(addr)
      setTimeout(() => setCopiedUrl(''), 1800)
    }
  }

  const storeChannels = copy.installStoreChannels || []

  return (
    <dialog
      ref={dialogRef}
      className="amber-dialog"
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose()
      }}
    >
      <div className="dialog-body">
        <div className="dialog-head">
          <h2>{copy.installTitle}</h2>
          <button type="button" className="dialog-close" onClick={onClose} aria-label={copy.close}>
            ×
          </button>
        </div>

        <p className="dialog-lead">{copy.installLead}</p>

        <div className="install-tabs" role="tablist" aria-label={copy.installTitle}>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'store'}
            className={tab === 'store' ? 'active' : ''}
            onClick={() => setTab('store')}
          >
            {copy.installTabStore}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'local'}
            className={tab === 'local' ? 'active' : ''}
            onClick={() => setTab('local')}
          >
            {copy.installTabLocal}
          </button>
        </div>

        {tab === 'store' ? (
          <div className="install-list" role="tabpanel">
            {storeChannels.map((ch) => {
              const href = BRIDGE_LINKS[ch.id]
              const isLive = Boolean(href)
              return (
                <div key={ch.id} className="install-row">
                  <div className="install-row-info">
                    <div className="install-row-title">
                      <strong>{ch.name}</strong>
                      <span className={'install-status' + (isLive ? ' live' : '')}>
                        {isLive && <i aria-hidden="true" />}
                        {ch.status}
                      </span>
                    </div>
                    <p>{ch.desc}</p>
                  </div>
                  {isLive ? (
                    <a
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="install-action install-action-primary install-card-store"
                      onClick={() => setClickedInstall(true)}
                    >
                      {ch.liveCta || ch.cta}
                    </a>
                  ) : (
                    <button
                      type="button"
                      className="install-action install-action-subtle"
                      onClick={() => setTab('local')}
                    >
                      {ch.cta}
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        ) : (
          <div className="install-local-panel" role="tabpanel">
            <div className="install-list">
              {copy.installChannels.map((ch) => (
                <div key={ch.id} className="install-row">
                  <div className="install-row-info">
                    <div className="install-row-title">
                      <strong>{ch.name}</strong>
                      <span className="install-version">v{BRIDGE_VERSION}</span>
                    </div>
                    <p>{ch.desc}</p>
                  </div>
                  <a
                    href={BRIDGE_LINKS[ch.id]}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="install-action install-action-subtle install-card-local"
                  >
                    {ch.cta}
                  </a>
                </div>
              ))}
            </div>

            <details className="offline-steps">
              <summary>{ui.offlineTitle}</summary>
              <ol>
                <li>{ui.offlineStep1}</li>
                <li>
                  {ui.offlineStep2Prefix}
                  <button
                    type="button"
                    className="inline-copy-btn"
                    onClick={() => copyExtAddr('chrome://extensions')}
                  >
                    chrome://extensions {copiedUrl === 'chrome://extensions' ? '✓' : ui.copyBtn}
                  </button>
                  {ui.offlineStep2Or}
                  <button
                    type="button"
                    className="inline-copy-btn"
                    onClick={() => copyExtAddr('edge://extensions')}
                  >
                    edge://extensions {copiedUrl === 'edge://extensions' ? '✓' : ui.copyBtn}
                  </button>
                </li>
                <li>{ui.offlineStep3}</li>
              </ol>
              <p className="offline-firefox-note">{ui.offlineFirefox}</p>
            </details>
          </div>
        )}

        {needsReload && (
          <p className="install-recheck-hint" role="status">
            {copy.recheckReloadHint}
          </p>
        )}

        <div className="dialog-foot-row">
          <a
            className="install-source"
            href={BRIDGE_LINKS.github}
            target="_blank"
            rel="noopener noreferrer"
          >
            {copy.installSource}
          </a>
          <div className="dialog-actions">
            <button type="button" className="dialog-btn-ghost" onClick={onClose}>
              {copy.close}
            </button>
            <button
              type="button"
              className="dialog-btn-primary"
              disabled={checking}
              onClick={async () => {
                if (needsReload) {
                  onBeforeReload?.()
                  window.location.reload()
                  return
                }
                setChecking(true)
                try {
                  const status = await onRecheck()
                  if (status?.connected) {
                    onClose()
                    return
                  }
                  if (clickedInstall) {
                    onBeforeReload?.()
                    window.location.reload()
                    return
                  }
                  setNeedsReload(true)
                } finally {
                  setChecking(false)
                }
              }}
            >
              {checking
                ? copy.recheckChecking || '检测中…'
                : needsReload
                  ? copy.recheckReloadCta || '刷新页面激活'
                  : copy.recheckBridge}
            </button>
          </div>
        </div>
      </div>
    </dialog>
  )
}
