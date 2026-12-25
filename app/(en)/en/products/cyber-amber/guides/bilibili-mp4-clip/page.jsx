import { CyberAmberGuidePage } from '@/src/amber/CyberAmberGuidePage'
import { pageMetadata } from '@/src/site/seo'

export const metadata = pageMetadata('guideBiliMp4', 'en')

export default function Page() {
  return <CyberAmberGuidePage routeKey="guideBiliMp4" locale="en" />
}
