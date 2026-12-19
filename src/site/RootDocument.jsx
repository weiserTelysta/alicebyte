import { bodyBootScript, themeBootScript } from './bootScripts'
import { BrowserBridge } from './BrowserBridge'
import { SiteFooter } from './SiteFooter'
import { SiteHeader } from './SiteHeader'
import { themeCss } from './themeStyles'
import { locales } from './routes'

export function RootDocument({ locale, children }) {
  const info = locales[locale]
  return (
    <html lang={info.htmlLang} data-theme="light" data-palette="aster" suppressHydrationWarning>
      <head>
        <style id="alicebyte-themes" dangerouslySetInnerHTML={{ __html: themeCss }} />
        <script dangerouslySetInnerHTML={{ __html: themeBootScript() }} />
      </head>
      <body id="top" suppressHydrationWarning>
        <script dangerouslySetInnerHTML={{ __html: bodyBootScript }} />
        <BrowserBridge />
        <SiteHeader locale={locale} />
        {children}
        <SiteFooter locale={locale} />
      </body>
    </html>
  )
}
