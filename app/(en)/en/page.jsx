import { HomeView } from '@/src/home/HomeView'
import { pageMetadata } from '@/src/site/seo'

export const metadata = pageMetadata('home', 'en')

export default function Page() {
  return <HomeView locale="en" />
}
