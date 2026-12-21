import { SITE_URL, languageAlternates, localizedPath, routes } from '@/src/site/routes'

export const dynamic = 'force-static'

export default function sitemap() {
  return routes.flatMap((route) =>
    ['zh', 'en', 'ja'].map((locale) => ({
      url: SITE_URL + localizedPath(route.key, locale),
      alternates: {
        languages: Object.fromEntries(
          Object.entries(languageAlternates(route.key)).map(([code, path]) => [code, SITE_URL + path])
        ),
      },
    }))
  )
}
