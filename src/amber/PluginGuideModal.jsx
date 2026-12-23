'use client'

import { useEffect, useRef } from 'react'
import { BRIDGE_LINKS } from './links'

export function PluginGuideModal({ open, onClose, onRecheck, copy }) {
  const dialogRef = useRef(null)

  useEffect(() => {
    const el = dialogRef.current
    if (!el) return
    if (open && !el.open) el.showModal()
    else if (!open && el.open) el.close()
  }, [open])

  if (!open) return null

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
              className="install-card"
            >
              <span className="install-badge">{ch.badge}</span>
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
