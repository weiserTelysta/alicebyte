import { ImmersiveBackdrop } from '../amber/ImmersiveBackdrop'
import { BRIDGE_REPO, CHROME_STORE_URL, EDGE_STORE_URL } from '../amber/links'
import { bodyBootScript, themeBootScript } from './bootScripts'
import { BrowserBridge } from './BrowserBridge'
import { SiteFooter } from './SiteFooter'
import { SiteHeader } from './SiteHeader'
import { themeCss } from './themeStyles'
import { locales, SITE_URL, absoluteUrl, routeByKey } from './routes'

export function RootDocument({ locale, children }) {
  const info = locales[locale]
  const schema = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': SITE_URL + '/#studio',
        name: 'AliceByte',
        alternateName: '绮境数语',
        url: SITE_URL + '/',
        logo: SITE_URL + '/brand/AliceByte_Emblem_Color.svg',
        sameAs: [BRIDGE_REPO, EDGE_STORE_URL, CHROME_STORE_URL],
      },
      {
        '@type': 'WebSite',
        '@id': absoluteUrl('home', locale) + '#website',
        url: absoluteUrl('home', locale),
        name: 'AliceByte',
        inLanguage: info.htmlLang,
        description: routeByKey.home.descriptions[locale],
        publisher: { '@id': SITE_URL + '/#studio' },
      },
    ],
  }
  return (
    <html lang={info.htmlLang} data-theme="light" data-palette="aster" suppressHydrationWarning>
      <head>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(schema).replaceAll('<', '\\u003c') }}
        />
        <style id="alicebyte-themes" dangerouslySetInnerHTML={{ __html: themeCss }} />
        <script dangerouslySetInnerHTML={{ __html: themeBootScript() }} />
      </head>
      <body id="top" suppressHydrationWarning>
        <script dangerouslySetInnerHTML={{ __html: bodyBootScript }} />
        <BrowserBridge />
        <ImmersiveBackdrop />
        <SiteHeader locale={locale} />
        {children}
        <SiteFooter locale={locale} />
      </body>
    </html>
  )
}
