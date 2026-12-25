// Build-time async Server Component that renders a semantic <noscript> index of
// live /g/<id> and /z/<slug> links directly in the static HTML export, keeping
// 100% React hydration parity (zero #418 mismatch) and zero visual footprint for JS browsers.

let cachedSnapshotPromise = null

async function fetchJsonWithTimeout(url, timeoutMs = 3500) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { Accept: 'application/json', 'User-Agent': 'AliceByteBuildSnapshot/1.0' },
    })
    if (!res.ok) return null
    return await res.json()
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

function getBuildSnapshot() {
  if (process.env.SKIP_SEO_SNAPSHOT === '1') {
    return Promise.resolve({ ambers: [], zones: [] })
  }
  if (!cachedSnapshotPromise) {
    const apiBase = (process.env.SEO_SNAPSHOT_API_BASE || 'https://alicebyte.com').replace(/\/+$/, '')
    cachedSnapshotPromise = Promise.all([
      fetchJsonWithTimeout(`${apiBase}/api/amber/feed?sort=hot&period=all&limit=24`),
      fetchJsonWithTimeout(`${apiBase}/api/zones?sort=heat`),
    ]).then(([feedData, zonesData]) => ({
      ambers: Array.isArray(feedData?.items)
        ? feedData.items.filter((a) => a && typeof a.id === 'string' && a.title).slice(0, 24)
        : [],
      zones: Array.isArray(zonesData?.items)
        ? zonesData.items.filter((z) => z && typeof z.slug === 'string').slice(0, 24)
        : [],
    }))
  }
  return cachedSnapshotPromise
}

export async function SeoNoscriptSnapshot({ locale = 'zh', includeAmbers = true, includeZones = true }) {
  const { ambers, zones } = await getBuildSnapshot()
  const showAmbers = includeAmbers && ambers.length > 0
  const showZones = includeZones && zones.length > 0
  if (!showAmbers && !showZones) return null

  const amberHeading =
    locale === 'en'
      ? 'Featured Cyber Amber GIFs'
      : locale === 'ja'
        ? '人気のサイバーアンバー GIF'
        : '赛博琥珀社区热门动图'
  const zoneHeading =
    locale === 'en'
      ? 'Themed Cyber Amber Zones'
      : locale === 'ja'
        ? 'サイバーアンバー特集一覧'
        : '赛博琥珀主题专题'

  return (
    <noscript className="seo-noscript-index">
      {showAmbers && (
        <section>
          <h2>{amberHeading}</h2>
          <ul>
            {ambers.map((a) => (
              <li key={a.id}>
                <a href={`/g/${encodeURIComponent(a.id)}`}>{a.title}</a>
              </li>
            ))}
          </ul>
        </section>
      )}
      {showZones && (
        <section>
          <h2>{zoneHeading}</h2>
          <ul>
            {zones.map((z) => {
              const name =
                locale === 'en'
                  ? z.nameEn || z.nameZh || z.slug
                  : locale === 'ja'
                    ? z.nameJa || z.nameZh || z.slug
                    : z.nameZh || z.slug
              return (
                <li key={z.slug}>
                  <a href={`/z/${encodeURIComponent(z.slug)}`}>{name}</a>
                </li>
              )
            })}
          </ul>
        </section>
      )}
    </noscript>
  )
}
