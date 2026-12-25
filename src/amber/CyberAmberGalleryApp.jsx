'use client'

import '../fonts/noto-serif-sc.css'
import { cyberAmberCopy } from '../site/content'
import { AnnouncementBar } from './AnnouncementBar'
import { CommunityGallery } from './CommunityGallery'
import styles from './amber.module.css'

export function CyberAmberGalleryApp({ locale }) {
  const copy = cyberAmberCopy[locale]

  return (
    <div className={styles.root}>
      <main className={`${styles.main} ${styles.galleryMain} wrap`}>
        <AnnouncementBar locale={locale} />
        <CommunityGallery locale={locale} copy={copy} mode="full" />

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
