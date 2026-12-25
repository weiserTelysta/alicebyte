import { CyberAmberGuidePage } from '@/src/amber/CyberAmberGuidePage'
import { pageMetadata } from '@/src/site/seo'

export const metadata = pageMetadata('guideWechat1mb', 'ja')

export default function Page() {
  return <CyberAmberGuidePage routeKey="guideWechat1mb" locale="ja" />
}
