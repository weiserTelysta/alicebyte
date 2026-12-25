import Link from 'next/link'
import { SITE_URL, absoluteUrl, localizedPath, locales, routeByKey } from '../site/routes'
import { GUIDE_KEYS, guideContent } from './guideContent'
import styles from './amber.module.css'

export function CyberAmberGuidePage({ routeKey, locale = 'zh' }) {
  const data = guideContent[routeKey]?.[locale] || guideContent[routeKey]?.zh
  const route = routeByKey[routeKey]
  const canonical = absoluteUrl(routeKey, locale)
  const websiteId = locale === 'zh' ? `${SITE_URL}/#website` : `${SITE_URL}/${locale}#website`
  const studioHref = localizedPath('cyberAmber', locale)
  const galleryHref = localizedPath('cyberAmberGallery', locale)
  const otherGuides = GUIDE_KEYS.filter((k) => k !== routeKey)

  const schema = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'HowTo',
        name: data.h1,
        description: route.descriptions[locale],
        inLanguage: locales[locale].htmlLang,
        url: canonical,
        step: data.steps.map((s, idx) => ({
          '@type': 'HowToStep',
          position: idx + 1,
          name: s.title,
          text: s.desc,
        })),
        isPartOf: { '@id': websiteId },
        publisher: { '@id': `${SITE_URL}/#studio` },
      },
      {
        '@type': 'FAQPage',
        mainEntity: data.faqs.map((item) => ({
          '@type': 'Question',
          name: item.q,
          acceptedAnswer: { '@type': 'Answer', text: item.a },
        })),
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'AliceByte', item: absoluteUrl('home', locale) },
          {
            '@type': 'ListItem',
            position: 2,
            name: routeByKey.cyberAmber[locale],
            item: absoluteUrl('cyberAmber', locale),
          },
          { '@type': 'ListItem', position: 3, name: route[locale], item: canonical },
        ],
      },
    ],
  }

  return (
    <div className={styles.root}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(schema).replaceAll('<', '\\u003c') }}
      />
      <main className={`${styles.main} ${styles.guideMain} wrap`}>
        <article className={styles.guideArticle}>
          <header className={styles.guideHero}>
            <p className={styles.guideKicker}>{data.kicker}</p>
            <h1>{data.h1}</h1>
            <p className={styles.guideLead}>{data.lead}</p>
            <div className={styles.guideActions}>
              <Link href={studioHref} className="button primary" prefetch={false}>
                {data.cta}
              </Link>
              <Link href={galleryHref} className="button secondary" prefetch={false}>
                {data.secondaryCta}
              </Link>
            </div>
          </header>

          <section className={styles.guideSection} aria-labelledby="guide-steps-heading">
            <h2 id="guide-steps-heading">{data.stepsHeading}</h2>
            <ol className={styles.guideSteps}>
              {data.steps.map((step, i) => (
                <li key={step.title} className={styles.guideStep}>
                  <span className={styles.guideStepNum} aria-hidden="true">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <div>
                    <h3>{step.title}</h3>
                    <p>{step.desc}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>

          <section className={styles.guideSection} aria-labelledby="guide-faq-heading">
            <h2 id="guide-faq-heading">{data.faqHeading}</h2>
            <dl className={styles.guideFaqList}>
              {data.faqs.map((item) => (
                <div key={item.q} className={styles.guideFaqItem}>
                  <dt>{item.q}</dt>
                  <dd>{item.a}</dd>
                </div>
              ))}
            </dl>
          </section>

          <nav className={styles.guideRelated} aria-label={data.relatedHeading}>
            <span>{data.relatedHeading}</span>
            <div className={styles.guideRelatedLinks}>
              {otherGuides.map((key) => (
                <Link key={key} href={localizedPath(key, locale)} prefetch={false}>
                  {routeByKey[key][locale]}
                </Link>
              ))}
            </div>
          </nav>
        </article>
      </main>
    </div>
  )
}
