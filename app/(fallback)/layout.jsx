import '@/src/shared/site.css'
import '@/src/fonts/latin.css'
import '@/src/fonts/display.css'
import '@/src/fonts/noto-zh.css'
import { RootDocument } from '@/src/site/RootDocument'
import { baseMetadata, baseViewport } from '@/src/site/seo'

export const metadata = baseMetadata
export const viewport = baseViewport

export default function FallbackLayout({ children }) {
  return <RootDocument locale="zh">{children}</RootDocument>
}
