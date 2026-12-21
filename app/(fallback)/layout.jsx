import '@/src/shared/site.css'
import '@/src/fonts/latin.css'
import '@/src/fonts/display.css'
import '@/src/fonts/noto-zh.css'
import { themeCss } from '@/src/site/themeStyles'
import { baseMetadata, baseViewport } from '@/src/site/seo'

export const metadata = baseMetadata
export const viewport = baseViewport

export default function FallbackLayout({ children }) {
  return (
    <html lang="zh-CN" data-theme="light" data-palette="aster">
      <head>
        <style dangerouslySetInnerHTML={{ __html: themeCss }} />
      </head>
      <body>{children}</body>
    </html>
  )
}
