import { handleAmberRoutes, handleFeedbackRoute } from './amber'
import { handleAmberRssFeed, handleAmberSharePage, handleZoneSharePage } from './amberPage'
import { handleAuthRoutes } from './auth'
import { handleConsoleApi } from './consoleAdmin'
import { handleClientErrorRoute, recordErrorLog } from './errorLog'
import { HttpError, json } from './http'
import { getSystemGen } from './mfa'
import { handleNotificationRoutes } from './notifications'
import { cleanupOrphansAndOldData, recomputeRollingScores } from './ranking'
import type { ApiEnv } from './types'
import { handlePublicZoneRoutes } from './zones'

function escapeXml(str: string): string {
  return String(str || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}

const SAFE_METHODS = new Set(['GET', 'HEAD'])
const CONSOLE_PREFIX = '/alicebyte-console'

function applySecurityHeaders(response: Response, isConsole: boolean): Response {
  const headers = new Headers(response.headers)
  headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
  headers.set('X-Content-Type-Options', 'nosniff')
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin')
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
  if (isConsole) {
    headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive')
    headers.set('X-Frame-Options', 'DENY')
    headers.set(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://media.alicebyte.com; connect-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
    )
  }
  return new Response(response.body, { status: response.status, headers })
}

function assertSameOriginWrite(request: Request, env: ApiEnv) {
  if (SAFE_METHODS.has(request.method)) return
  const fetchSite = request.headers.get('Sec-Fetch-Site')
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
    throw new HttpError(403, '跨站请求来源被拒绝。', 'FORBIDDEN_ORIGIN')
  }
  const origin = request.headers.get('Origin')
  if (!origin) return
  const reqOrigin = new URL(request.url).origin
  const allowed = new Set([env.SITE_ORIGIN, reqOrigin])
  if (!allowed.has(origin)) {
    throw new HttpError(403, '跨站请求来源被拒绝。', 'FORBIDDEN_ORIGIN')
  }
}

export default {
  async scheduled(controller: ScheduledController, env: ApiEnv): Promise<void> {
    if (controller.cron === '0 19 * * *') {
      await cleanupOrphansAndOldData(env)
    } else {
      await recomputeRollingScores(env)
    }
  },

  async fetch(request: Request, env: ApiEnv, ctx?: ExecutionContext): Promise<Response> {
    const url = new URL(request.url)
    const { pathname } = url
    const isConsole = pathname === CONSOLE_PREFIX || pathname.startsWith(CONSOLE_PREFIX + '/')

    let response: Response
    try {
      assertSameOriginWrite(request, env)

      if (pathname === CONSOLE_PREFIX) {
        url.pathname = CONSOLE_PREFIX + '/'
        return Response.redirect(url.href, 308)
      }

      if (isConsole) {
        const subPath = pathname.slice(CONSOLE_PREFIX.length) || '/'
        if (subPath.startsWith('/api/')) {
          response = await handleConsoleApi(request, env, subPath, ctx)
        } else {
          if (!SAFE_METHODS.has(request.method)) {
            throw new HttpError(405, '方法不支持。', 'METHOD_NOT_ALLOWED')
          }
          const assetUrl = new URL(request.url)
          assetUrl.pathname = subPath
          response = await env.ASSETS.fetch(new Request(assetUrl, request))
        }
      } else if (pathname.startsWith('/api/auth/')) {
        response = await handleAuthRoutes(request, env, pathname, ctx)
      } else if (pathname === '/api/zones' || pathname.startsWith('/api/zones/')) {
        response = await handlePublicZoneRoutes(request, env, pathname, url, ctx)
      } else if (pathname.startsWith('/api/amber')) {
        response = await handleAmberRoutes(request, env, pathname, url, ctx)
      } else if (/^\/g\/([a-zA-Z0-9_-]{8,32})$/.test(pathname) && SAFE_METHODS.has(request.method)) {
        const id = pathname.slice(3)
        response = await handleAmberSharePage(request, env, id, ctx)
      } else if (/^\/z\/([a-z0-9-]{2,32})$/i.test(pathname) && SAFE_METHODS.has(request.method)) {
        const slug = pathname.slice(3).toLowerCase()
        response = await handleZoneSharePage(request, env, slug, ctx)
      } else if (
        (pathname === '/feed.xml' || pathname === '/api/feed.xml') &&
        SAFE_METHODS.has(request.method)
      ) {
        response = await handleAmberRssFeed(request, env, ctx)
      } else if (
        pathname === '/api/announcements' ||
        pathname === '/api/notifications' ||
        pathname === '/api/notifications/read'
      ) {
        response = await handleNotificationRoutes(request, env, pathname, url, ctx)
      } else if (
        (pathname === '/sitemaps/ambers.xml' || pathname === '/api/sitemap-ambers.xml') &&
        SAFE_METHODS.has(request.method)
      ) {
        const cache =
          typeof caches !== 'undefined' ? (caches as unknown as { default?: Cache }).default : undefined
        const [fGen, zGen] = await Promise.all([
          getSystemGen(env, 'feed_gen'),
          getSystemGen(env, 'zones_gen'),
        ])
        const cacheKey = new Request(
          `${url.origin}/sitemaps/ambers.xml?fg=${fGen}&zg=${zGen}`,
          { method: 'GET' }
        )
        const cached = cache ? await cache.match(cacheKey) : undefined
        if (cached) {
          response = request.method === 'HEAD' ? new Response(null, cached) : cached
        } else {
          const siteOrigin = env.SITE_ORIGIN.replace(/\/+$/, '')
          const mediaBase = env.MEDIA_PUBLIC_BASE.replace(/\/+$/, '')
          const [rows, zoneRows] = await Promise.all([
            env.DB.prepare(
              `SELECT id, title, caption, public_gif_key, public_poster_key, updated_at, approved_at
                 FROM ambers
                WHERE status = 'approved' AND public_poster_key IS NOT NULL AND public_gif_key IS NOT NULL
                ORDER BY approved_at DESC
                LIMIT 1000`
            ).all<{
              id: string
              title: string
              caption: string
              public_gif_key: string
              public_poster_key: string
              updated_at: number
              approved_at: number
            }>(),
            env.DB.prepare(
              `SELECT slug, name_zh, updated_at FROM zones WHERE status = 'active' ORDER BY sort_order ASC LIMIT 100`
            ).all<{ slug: string; name_zh: string; updated_at: number }>(),
          ])
          const zoneUrls = zoneRows.results.map((z) => {
            const lastmod = new Date((z.updated_at || 0) * 1000).toISOString()
            const loc = `${siteOrigin}/z/${encodeURIComponent(z.slug)}`
            return [
              '  <url>',
              `    <loc>${escapeXml(loc)}</loc>`,
              `    <lastmod>${escapeXml(lastmod)}</lastmod>`,
              '    <changefreq>daily</changefreq>',
              '    <priority>0.7</priority>',
              '  </url>',
            ].join('\n')
          })
          const urls = [
            ...zoneUrls,
            ...rows.results.map((r) => {
              const lastmod = new Date((r.updated_at || r.approved_at || 0) * 1000).toISOString()
              const loc = `${siteOrigin}/g/${encodeURIComponent(r.id)}`
              const poster = `${mediaBase}/${r.public_poster_key}`
              const gif = `${mediaBase}/${r.public_gif_key}`
              return [
                '  <url>',
                `    <loc>${escapeXml(loc)}</loc>`,
                `    <lastmod>${escapeXml(lastmod)}</lastmod>`,
                '    <changefreq>weekly</changefreq>',
                '    <priority>0.6</priority>',
                '    <image:image>',
                `      <image:loc>${escapeXml(gif)}</image:loc>`,
                `      <image:title>${escapeXml(r.title)}</image:title>`,
                ...(r.caption ? [`      <image:caption>${escapeXml(r.caption)}</image:caption>`] : []),
                '    </image:image>',
                '    <image:image>',
                `      <image:loc>${escapeXml(poster)}</image:loc>`,
                `      <image:title>${escapeXml(r.title)}</image:title>`,
                '    </image:image>',
                '  </url>',
              ].join('\n')
            }),
          ].join('\n')
          const xml = [
            '<?xml version="1.0" encoding="UTF-8"?>',
            '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">',
            urls,
            '</urlset>',
          ].join('\n')
          response = new Response(request.method === 'HEAD' ? null : xml, {
            status: 200,
            headers: {
              'Content-Type': 'application/xml; charset=utf-8',
              'Cache-Control': 'public, max-age=600',
            },
          })
          if (cache && request.method === 'GET') {
            const putPromise = cache.put(cacheKey, response.clone())
            if (ctx?.waitUntil) ctx.waitUntil(putPromise)
            else await putPromise
          }
        }
      } else if (pathname === '/api/feedback') {
        response = await handleFeedbackRoute(request, env)
      } else if (pathname === '/api/client-error') {
        response = await handleClientErrorRoute(request, env)
      } else if (pathname === '/api/health') {
        response = json({ ok: true, service: 'alicebyte-api' })
      } else if (
        (pathname === '/api/vendor/ffmpeg/mt/ffmpeg-core.wasm' ||
          pathname === '/api/vendor/ffmpeg/st/ffmpeg-core.wasm') &&
        SAFE_METHODS.has(request.method)
      ) {
        const cache = typeof caches !== 'undefined' ? (caches as unknown as { default?: Cache }).default : undefined
        const cacheKey = new Request(url.origin + pathname, { method: 'GET' })
        const cached = cache ? await cache.match(cacheKey) : undefined
        if (cached) {
          response = request.method === 'HEAD' ? new Response(null, cached) : cached
        } else {
          const key = pathname.slice('/api/'.length)
          const obj = await env.PUBLIC_BUCKET.get(key)
          if (!obj) {
            response = json({ error: 'WASM 资源缺失。', code: 'NOT_FOUND' }, 404)
          } else {
            const headers = new Headers({
              'Content-Type': 'application/wasm',
              'Content-Length': String(obj.size),
              'Cache-Control': 'public, max-age=31536000, immutable',
              'Cross-Origin-Resource-Policy': 'same-origin',
              'Cross-Origin-Opener-Policy': 'same-origin',
              'Cross-Origin-Embedder-Policy': 'require-corp',
            })
            if (obj.httpEtag) headers.set('ETag', obj.httpEtag)
            response = new Response(request.method === 'HEAD' ? null : obj.body, {
              status: 200,
              headers,
            })
            if (cache && request.method === 'GET') {
              const putPromise = cache.put(cacheKey, response.clone())
              if (ctx?.waitUntil) ctx.waitUntil(putPromise)
              else await putPromise
            }
          }
        }
      } else if (
        pathname.startsWith('/api/releases/') &&
        SAFE_METHODS.has(request.method)
      ) {
        const file = pathname.slice('/api/releases/'.length)
        const allowedReleases: Record<string, string> = {
          'cyber-amber-bridge-chromium.zip': 'application/zip',
          'cyber-amber-bridge-firefox.zip': 'application/zip',
          'cyber-amber-bridge.user.js': 'text/javascript; charset=utf-8',
        }
        const ct = allowedReleases[file]
        if (!ct) {
          response = json({ error: '安装包不存在。', code: 'NOT_FOUND' }, 404)
        } else {
          const obj = await env.PUBLIC_BUCKET.get(`releases/${file}`)
          if (!obj) {
            response = json({ error: '安装包尚未上传。', code: 'NOT_FOUND' }, 404)
          } else {
            const headers = new Headers({
              'Content-Type': ct,
              'Content-Length': String(obj.size),
              'Cache-Control': 'public, max-age=3600',
              'Content-Disposition':
                file.endsWith('.zip') ? `attachment; filename="${file}"` : 'inline',
            })
            if (obj.httpEtag) headers.set('ETag', obj.httpEtag)
            response = new Response(request.method === 'HEAD' ? null : obj.body, {
              status: 200,
              headers,
            })
          }
        }
      } else if (
        (pathname.startsWith('/api/media/amber/') ||
          pathname.startsWith('/api/media/avatar/') ||
          pathname.startsWith('/api/media/zone/') ||
          pathname.startsWith('/api/media/fonts/')) &&
        SAFE_METHODS.has(request.method)
      ) {
        const key = pathname.slice('/api/media/'.length)
        const isValidMedia =
          /^amber\/[a-zA-Z0-9_-]+\.(?:gif|webp|png|jpg)$/.test(key) ||
          /^avatar\/[a-zA-Z0-9_-]+\.(?:webp|png|jpg)$/.test(key) ||
          /^zone\/[a-zA-Z0-9_-]+\.(?:webp|png|jpg)$/.test(key) ||
          /^fonts\/noto-serif-sc\/[a-zA-Z0-9._-]+\.woff2$/.test(key)
        if (!isValidMedia) {
          response = json({ error: '资源路径无效。', code: 'NOT_FOUND' }, 404)
        } else {
          const wantDownload = url.searchParams.get('dl') === '1'
          const keyExtMatch = /\.([a-z0-9]+)$/i.exec(key)
          const keyExt = keyExtMatch ? keyExtMatch[1].toLowerCase() : 'gif'
          const rawBase = (url.searchParams.get('name') || key.split('/').pop() || `cyber-amber.${keyExt}`)
            .replace(/^\.+/, '')
            .replace(/\.[^.]+$/, '')
            .replace(/[^a-zA-Z0-9_-]/g, '_')
            .slice(0, 68)
          const rawName = `${rawBase || 'cyber-amber'}.${keyExt}`
          const cache =
            typeof caches !== 'undefined' ? (caches as unknown as { default?: Cache }).default : undefined
          const cacheKey = new Request(url.origin + pathname, { method: 'GET' })
          let baseRes = cache ? await cache.match(cacheKey) : undefined

          if (!baseRes) {
            const obj = await env.PUBLIC_BUCKET.get(key)
            if (!obj) {
              response = json({ error: '资源不存在。', code: 'NOT_FOUND' }, 404)
            } else {
              const contentType = key.endsWith('.woff2')
                ? 'font/woff2'
                : key.endsWith('.gif')
                  ? 'image/gif'
                  : key.endsWith('.png')
                    ? 'image/png'
                    : key.endsWith('.jpg')
                      ? 'image/jpeg'
                      : 'image/webp'
              const headers = new Headers({
                'Content-Type': contentType,
                'Content-Length': String(obj.size),
                'Cache-Control': 'public, max-age=31536000, immutable',
                'Cross-Origin-Resource-Policy': 'same-origin',
              })
              if (obj.httpEtag) headers.set('ETag', obj.httpEtag)
              baseRes = new Response(obj.body, { status: 200, headers })
              if (cache) {
                const putPromise = cache.put(cacheKey, baseRes.clone())
                if (ctx?.waitUntil) ctx.waitUntil(putPromise)
                else await putPromise
              }
            }
          }

          if (baseRes) {
            const etag = baseRes.headers.get('ETag')
            const inm = request.headers.get('If-None-Match')
            if (!wantDownload && etag && inm && inm === etag) {
              response = new Response(null, { status: 304, headers: baseRes.headers })
            } else {
              const headers = new Headers(baseRes.headers)
              if (wantDownload) {
                headers.set('Content-Disposition', `attachment; filename="${rawName}"`)
              }
              response = new Response(request.method === 'HEAD' ? null : baseRes.body, {
                status: 200,
                headers,
              })
            }
          } else {
            response = json({ error: '资源不存在。', code: 'NOT_FOUND' }, 404)
          }
        }
      } else {
        response = json({ error: '接口不存在。', code: 'NOT_FOUND' }, 404)
      }
    } catch (err) {
      if (err instanceof HttpError) {
        if (err.status >= 500) {
          const p = recordErrorLog(env, {
            source: 'api',
            code: err.code,
            route: pathname,
            method: request.method,
            statusCode: err.status,
            message: err.message,
          })
          if (ctx?.waitUntil) ctx.waitUntil(p)
          else await p
        }
        const body: Record<string, unknown> = { error: err.message, code: err.code }
        if (err.field) body.field = err.field
        response = json(body, err.status)
      } else {
        const errMsg = err instanceof Error ? err.message : String(err)
        const errStack = err instanceof Error ? err.stack || '' : ''
        console.error(JSON.stringify({ event: 'alicebyte_api_error', msg: errMsg }))
        const p = recordErrorLog(env, {
          source: 'api',
          code: 'INTERNAL_ERROR',
          route: pathname,
          method: request.method,
          statusCode: 503,
          message: errMsg,
          stack: errStack,
        })
        if (ctx?.waitUntil) ctx.waitUntil(p)
        else await p
        response = json({ error: '服务暂时不可用。', code: 'INTERNAL_ERROR' }, 503)
      }
    }

    return applySecurityHeaders(response, isConsole)
  },
} satisfies ExportedHandler<ApiEnv>
