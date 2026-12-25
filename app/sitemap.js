import { SITE_URL, languageAlternates, localizedPath, routes } from '@/src/site/routes'

export const dynamic = 'force-static'

function fullUrl(path) {
  return path === '/' ? SITE_URL : SITE_URL + path
}

export default function sitemap() {
  const lastModified = new Date()
  return routes.flatMap((route) =>
    ['zh', 'en', 'ja'].map((locale) => ({
      url: fullUrl(localizedPath(route.key, locale)),
      lastModified,
      alternates: {
        languages: Object.fromEntries(
          Object.entries(languageAlternates(route.key)).map(([code, path]) => [code, fullUrl(path)])
        ),
      },
    }))
  )
}
