'use client'

import { useEffect, useRef, useState } from 'react'
import { copyText } from '../shared/clipboard'
import { amberUi } from './amberI18n'
import { BRIDGE_LINKS, BRIDGE_VERSION } from './links'

export function PluginGuideModal({ locale = 'zh', open, onClose, onRecheck, copy }) {
  const ui = amberUi[locale] || amberUi.zh
  const dialogRef = useRef(null)
  const [copiedUrl, setCopiedUrl] = useState('')

  useEffect(() => {
    const el = dialogRef.current
    if (!el) return
    if (open && !el.open) el.showModal()
    else if (!open && el.open) el.close()
  }, [open])

  if (!open) return null

  async function copyExtAddr(addr) {
    const ok = await copyText(addr)
    if (ok) {
      setCopiedUrl(addr)
      setTimeout(() => setCopiedUrl(''), 1800)
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="amber-dialog glass"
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

        <div className="install-grid">
          {copy.installChannels.map((ch) => (
            <a
              key={ch.id}
              href={BRIDGE_LINKS[ch.id]}
              target="_blank"
              rel="noopener noreferrer"
              className={ch.id === 'chromium' ? 'install-card install-card-primary' : 'install-card'}
            >
              <span className="install-card-meta">
                <span className="install-badge">{ch.badge}</span>
                <span className="install-version">v{BRIDGE_VERSION}</span>
              </span>
              <strong>{ch.name}</strong>
              <p>{ch.desc}</p>
              <span className="install-cta">
                {ch.cta}
                <svg className="icon" aria-hidden="true">
                  <use href="#diagonal" />
                </svg>
              </span>
            </a>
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

        <div className="install-foot">
          <a
            className="install-source"
            href={BRIDGE_LINKS.github}
            target="_blank"
            rel="noopener noreferrer"
          >
            {copy.installSource}
            <svg className="icon" aria-hidden="true">
              <use href="#diagonal" />
            </svg>
          </a>
        </div>

        <div className="dialog-actions">
          <button type="button" className="button secondary" onClick={onClose}>
            {copy.close}
          </button>
          <button
            type="button"
            className="button primary"
            onClick={async () => {
              await onRecheck()
              onClose()
            }}
          >
            {copy.recheckBridge}
          </button>
        </div>
      </div>
    </dialog>
  )
}
