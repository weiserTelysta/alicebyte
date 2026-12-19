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

export function NotFoundView({ locale, bilingual = false }) {
  const copy = errorCopy[locale]
  if (bilingual) {
    const zh = errorCopy.zh
    const en = errorCopy.en
    return (
      <main className={styles.root}>
        <div className={styles.copy}>
          <p className={styles.code}>404</p>
          <div lang="zh-CN">
            <h1>{zh.notFoundTitle}</h1>
            <p>{zh.notFoundBody}</p>
          </div>
          <div lang="en">
            <h2>{en.notFoundTitle}</h2>
            <p>{en.notFoundBody}</p>
          </div>
          <div className={styles.links}>
            <Link className="button primary" href="/" prefetch={false}>
              {zh.notFoundHome}
            </Link>
            <Link className="button secondary" href="/en" prefetch={false}>
              {en.notFoundHome}
            </Link>
          </div>
        </div>
        <div className={styles.art}>
          <Artwork kind="not-found" />
        </div>
      </main>
    )
  }
  return (
    <main className={styles.root}>
      <div className={styles.copy}>
        <p className={styles.code}>404</p>
        <h1>{copy.notFoundTitle}</h1>
        <p>{copy.notFoundBody}</p>
        <div className={styles.links}>
          <Link className="button primary" href={localizedPath('home', locale)} prefetch={false}>
            {copy.notFoundHome}
          </Link>
        </div>
      </div>
      <div className={styles.art}>
        <Artwork kind="not-found" />
      </div>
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
