import { NotFoundView } from '@/src/site/NotFoundView'
import { errorMetadata } from '@/src/site/seo'

export const metadata = errorMetadata('404 · AliceByte')

export default function Page() {
  return <NotFoundView locale="zh" detectPath />
}
