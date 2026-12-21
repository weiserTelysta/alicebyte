'use client'
import { useState, useEffect } from 'react'
import Link from 'next/link'
import { errorCopy } from './content'
import { localizedPath } from './routes'
import styles from './error.module.css'

function Artwork({ kind }) {
  const base = kind === 'error' ? 'qq-frown' : 'qq-nervous'
  return (
    <picture>
      <source
        type="image/avif"
        srcSet={`/art/qq/${base}-512.avif 512w, /art/qq/${base}-1024.avif 1024w`}
        sizes="(max-width: 760px) 72vw, 380px"
      />
      <source
        type="image/webp"
        srcSet={`/art/qq/${base}-512.webp 512w, /art/qq/${base}-1024.webp 1024w`}
        sizes="(max-width: 760px) 72vw, 380px"
      />
      <img
        src={`/art/qq/${base}-512.png`}
        srcSet={`/art/qq/${base}-512.png 512w, /art/qq/${base}-1024.png 1024w`}
        sizes="(max-width: 760px) 72vw, 380px"
        width="512"
        height="512"
        alt=""
      />
    </picture>
  )
}

export function NotFoundView({ locale, detectPath = false }) {
  const [lang, setLang] = useState(locale)
  useEffect(() => {
    if (!detectPath) return
    const prefix = location.pathname.split('/')[1]
    if (prefix === 'en' || prefix === 'ja') {
      document.documentElement.lang = prefix
      setLang(prefix)
    }
  }, [detectPath])
  const copy = errorCopy[lang]
  return (
    <main className={styles.lost}>
      <div className={styles.figure} aria-hidden="true">
        4<Artwork kind="not-found" />4
      </div>
      <h1>{copy.notFoundTitle}</h1>
      <a className="button primary" href={localizedPath('home', lang)}>
        {copy.home}
      </a>
    </main>
  )
}

export function ErrorView({ locale, reset }) {
  const copy = errorCopy[locale]
  return (
    <main className={styles.root}>
      <div className={styles.copy}>
        <p className={styles.code}>!</p>
        <h1>{copy.errorTitle}</h1>
        <p>{copy.errorBody}</p>
        <div className={styles.links}>
          <button className="button primary" type="button" onClick={() => reset()}>
            {copy.retry}
          </button>
          <Link className="button secondary" href={localizedPath('home', locale)} prefetch={false}>
            {copy.home}
          </Link>
        </div>
      </div>
      <div className={styles.art}>
        <Artwork kind="error" />
      </div>
    </main>
  )
}
