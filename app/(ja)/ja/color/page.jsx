import { ColorTool } from '@/src/palette/ColorTool'
import { pageMetadata } from '@/src/site/seo'

export const metadata = pageMetadata('color', 'ja')

export default function Page() {
  return <ColorTool locale="ja" />
}
