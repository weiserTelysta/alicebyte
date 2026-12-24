import { SITE_URL, languageAlternates, localizedPath, locales, routeByKey } from './routes.js'

export const baseMetadata = {
  metadataBase: new URL(SITE_URL),
  applicationName: 'AliceByte',
  title: {
    default: 'AliceByte 绮境数语 — 独立软件与创意科技工作室',
    template: '%s',
  },
  icons: {
    icon: [
      { url: '/aster-tab-v2.ico', sizes: '16x16 32x32 48x48' },
      { url: '/aster-tab-v2.png', type: 'image/png', sizes: '32x32' },
      { url: '/aster-tab-v2.svg', type: 'image/svg+xml', sizes: 'any' },
    ],
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180' }],
  },
  manifest: '/site.webmanifest',
  appleWebApp: { title: 'AliceByte' },
}

export const baseViewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#FAFBFF',
}

export function pageMetadata(key, locale) {
  const route = routeByKey[key]
  const other = Object.values(locales).filter((item) => item.id !== locale)
  const path = localizedPath(key, locale)
  const title = route.titles[locale]
  const description = route.descriptions[locale]
  const image = '/og/' + (route.ogImage || key) + '.png'
  return {
    title,
    description,
    alternates: {
      canonical: path,
      languages: languageAlternates(key),
      ...(key === 'cyberAmber' || key === 'cyberAmberGallery'
        ? {
            types: {
              'application/rss+xml': SITE_URL + '/feed.xml',
            },
          }
        : {}),
    },
    openGraph: {
      type: 'website',
      url: path,
      siteName: 'AliceByte',
      locale: locales[locale].ogLocale,
      alternateLocale: other.map((item) => item.ogLocale),
      title,
      description,
      images: [
        {
          url: image,
          width: 1200,
          height: 630,
          alt: title,
          type: 'image/png',
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [image],
    },
  }
}

export function errorMetadata(title) {
  return {
    title,
    robots: { index: false, follow: false },
  }
}
