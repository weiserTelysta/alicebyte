import { SITE_URL } from '@/src/site/routes'

export const dynamic = 'force-static'

export default function robots() {
  return {
    rules: [{ userAgent: '*', allow: '/' }],
    sitemap: [SITE_URL + '/sitemap.xml', SITE_URL + '/api/sitemap-ambers.xml'],
  }
}
