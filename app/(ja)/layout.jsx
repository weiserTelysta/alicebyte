import '@/src/shared/site.css'
import '@/src/fonts/latin.css'
import '@/src/fonts/display.css'
import '@/src/fonts/noto-en.css'
import { RootDocument } from '@/src/site/RootDocument'
import { baseMetadata, baseViewport } from '@/src/site/seo'

export const metadata = baseMetadata
export const viewport = baseViewport

export default function JapaneseLayout({ children }) {
  return <RootDocument locale="ja">{children}</RootDocument>
}
