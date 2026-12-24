'use client'

import { cyberAmberCopy } from '../site/content'
import { CommunityGallery } from './CommunityGallery'
import { ParticleBackdrop } from './ParticleBackdrop'
import styles from './amber.module.css'

export function CyberAmberGalleryApp({ locale }) {
  const copy = cyberAmberCopy[locale]

  return (
    <div className={styles.root}>
      <ParticleBackdrop className={styles.backdrop} />

      <main className={`${styles.main} ${styles.galleryMain} wrap`}>
        <CommunityGallery locale={locale} copy={copy} mode="full" />

        <footer className={`${styles.immersiveFoot} ${styles.galleryFoot}`}>
          <small>{copy.footerPrivacy}</small>
          <small className={styles.footRight}>
            <a href="/feed.xml" target="_blank" rel="noopener noreferrer">
              RSS
            </a>
            <span>·</span>
            <span>© 2026 AliceByte</span>
          </small>
        </footer>
      </main>
    </div>
  )
}
