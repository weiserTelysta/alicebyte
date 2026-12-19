import { aboutCopy } from '@/src/site/content'
import { pageMetadata } from '@/src/site/seo'
import styles from '@/src/shared/inside.module.css'

export const metadata = pageMetadata('about', 'en')

export default function Page() {
  const copy = aboutCopy.en
  return (
    <main className={`${styles.root} wrap inside studio`}>
      <section>
        <h1>{copy.title}</h1>
        {copy.paragraphs.map((paragraph) => (
          <p key={paragraph}>{paragraph}</p>
        ))}
      </section>
    </main>
  )
}
