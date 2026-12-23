import { AboutView } from '@/src/site/AboutView'
import { pageMetadata } from '@/src/site/seo'
import styles from '@/src/shared/inside.module.css'

export const metadata = pageMetadata('about', 'zh')

export default function Page() {
  return (
    <main className={`${styles.root} wrap inside studio`}>
      <AboutView locale="zh" />
    </main>
  )
}
