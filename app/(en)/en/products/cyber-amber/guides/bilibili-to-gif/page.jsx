import { CyberAmberGuidePage } from '@/src/amber/CyberAmberGuidePage'
import { pageMetadata } from '@/src/site/seo'

export const metadata = pageMetadata('guideBiliGif', 'en')

export default function Page() {
  return <CyberAmberGuidePage routeKey="guideBiliGif" locale="en" />
}
