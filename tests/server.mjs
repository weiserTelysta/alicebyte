// Small static server with the same clean-URL, COOP/COEP, and 404 behavior used by production.
import http from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'

const types = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.webmanifest': 'application/manifest+json',
  '.webp': 'image/webp',
  '.xml': 'application/xml; charset=utf-8',
  '.avif': 'image/avif',
}

const root = new URL('../out/', import.meta.url)
const r2VendorRoot = new URL('../.work/r2-vendor/', import.meta.url)

const isolatedPaths = new Set([
  '/products',
  '/en/products',
  '/ja/products',
  '/products/cyber-amber',
  '/en/products/cyber-amber',
  '/ja/products/cyber-amber',
  '/products/cyber-amber/gallery',
  '/en/products/cyber-amber/gallery',
  '/ja/products/cyber-amber/gallery',
  '/products/cyber-amber/zones',
  '/en/products/cyber-amber/zones',
  '/ja/products/cyber-amber/zones',
])

async function fileIn(baseUrl, path) {
  const relative = normalize(path).replace(/^(\.\.(\/|\\|$))+/, '')
  const target = join(baseUrl.pathname, relative)
  if (!target.startsWith(baseUrl.pathname)) return null
  try {
    if ((await stat(target)).isFile()) return { target, path: relative }
  } catch {}
  return null
}

export async function startStaticServer() {
  const server = http.createServer(async (request, response) => {
    const url = new URL(request.url, 'http://localhost')
    let pathname = decodeURIComponent(url.pathname)
    if (pathname === '/api/auth/session') {
      response.writeHead(200, { 'content-type': types['.json'] })
      response.end('{"user":null}')
      return
    }
    if (
      pathname === '/api/amber/feed' ||
      pathname === '/api/amber/tags' ||
      pathname === '/api/zones' ||
      pathname === '/api/announcements'
    ) {
      response.writeHead(200, { 'content-type': types['.json'] })
      response.end('{"items":[]}')
      return
    }
    if (pathname === '/api/amber/showcase') {
      response.writeHead(200, { 'content-type': types['.json'] })
      response.end('{"hot":[],"latest":[]}')
      return
    }
    if (pathname === '/api/notifications') {
      response.writeHead(200, { 'content-type': types['.json'] })
      response.end('{"items":[],"unreadCount":0}')
      return
    }
    if (pathname === '/api/amber/impressions' || pathname === '/api/client-error') {
      response.writeHead(204)
      response.end()
      return
    }
    if (pathname.length > 1 && pathname.endsWith('/')) {
      response.writeHead(307, { location: pathname.replace(/\/+$/, '') + url.search })
      response.end()
      return
    }
    const relative = pathname === '/' ? 'index.html' : pathname.slice(1)
    let found = await fileIn(root, relative)
    if (!found && !extname(pathname)) found = await fileIn(root, relative + '.html')
    // Local dev/test mirror for >25 MiB R2-hosted ffmpeg .wasm files
    if (!found && pathname.startsWith('/vendor/ffmpeg/') && pathname.endsWith('.wasm')) {
      found = await fileIn(r2VendorRoot, relative)
    }
    if (found) {
      const body = await readFile(found.target)
      const headers = {
        'content-type': types[extname(found.path)] || 'application/octet-stream',
      }
      if (isolatedPaths.has(pathname) || pathname.startsWith('/vendor/ffmpeg/')) {
        headers['cross-origin-opener-policy'] = 'same-origin'
        // Safari (WebKit) ignores `credentialless`, so use the strict policy
        // WebKit does support to enable crossOriginIsolated + SharedArrayBuffer.
        headers['cross-origin-embedder-policy'] = 'require-corp'
        headers['cross-origin-resource-policy'] = 'cross-origin'
      }
      response.writeHead(200, headers)
      response.end(body)
      return
    }
    const body = await readFile(new URL('404.html', root))
    response.writeHead(404, { 'content-type': types['.html'] })
    response.end(body)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  return {
    url: 'http://127.0.0.1:' + port,
    stop: () => new Promise((resolve) => server.close(resolve)),
  }
}
