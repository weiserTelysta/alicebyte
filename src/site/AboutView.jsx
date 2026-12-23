'use client'

import { useState } from 'react'
import { copyText } from '../shared/clipboard'
import { aboutCopy } from './content'

export const STUDIO_EMAIL = 'weiser@alicebyte.com'
export const STUDIO_GITHUB = 'https://github.com/weiserTelysta'

export function AboutView({ locale }) {
  const copy = aboutCopy[locale]
  const [copied, setCopied] = useState(false)

  async function handleCopy() {
    const ok = await copyText(STUDIO_EMAIL)
    if (ok) {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    }
  }

  return (
    <>
      <section>
        <h1>{copy.title}</h1>
        {copy.paragraphs.map((paragraph) => (
          <p key={paragraph}>{paragraph}</p>
        ))}
      </section>
      <section className="contact-panel glass" aria-labelledby="contact-heading">
        <span className="grain" aria-hidden="true"></span>
        <div className="contact-head">
          <h2 id="contact-heading">{copy.contact.heading}</h2>
          <p>{copy.contact.subtitle}</p>
        </div>
        <div className="contact-rows">
          <div className="contact-row">
            <div className="contact-meta">
              <span className="contact-label">{copy.contact.emailLabel}</span>
              <a className="contact-value" href={`mailto:${STUDIO_EMAIL}`}>
                {STUDIO_EMAIL}
              </a>
              <small>{copy.contact.emailNote}</small>
            </div>
            <button
              type="button"
              className="contact-copy"
              onClick={handleCopy}
              aria-label={copy.contact.copyEmail}
            >
              {copied ? copy.contact.copied : copy.contact.copy}
            </button>
          </div>
          <div className="contact-row">
            <div className="contact-meta">
              <span className="contact-label">{copy.contact.githubLabel}</span>
              <a className="contact-value" href={STUDIO_GITHUB} target="_blank" rel="noopener noreferrer">
                github.com/weiserTelysta
                <svg className="icon" aria-hidden="true">
                  <use href="#diagonal" />
                </svg>
              </a>
              <small>{copy.contact.githubNote}</small>
            </div>
          </div>
        </div>
      </section>
    </>
  )
}
