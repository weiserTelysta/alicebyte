// Small static server with the same clean-URL and 404 behavior used by production.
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
  '.webmanifest': 'application/manifest+json',
  '.webp': 'image/webp',
  '.xml': 'application/xml; charset=utf-8',
  '.avif': 'image/avif',
}

const root = new URL('../out/', import.meta.url)

async function file(path) {
  const relative = normalize(path).replace(/^(\.\.(\/|\\|$))+/, '')
  const target = join(root.pathname, relative)
  if (!target.startsWith(root.pathname)) return null
  try {
    if ((await stat(target)).isFile()) return { target, path: relative }
  } catch {}
  return null
}

export async function startStaticServer() {
  const server = http.createServer(async (request, response) => {
    const url = new URL(request.url, 'http://localhost')
    let pathname = decodeURIComponent(url.pathname)
    if (pathname.length > 1 && pathname.endsWith('/')) {
      response.writeHead(307, { location: pathname.replace(/\/+$/, '') + url.search })
      response.end()
      return
    }
    const relative = pathname === '/' ? 'index.html' : pathname.slice(1)
    let found = await file(relative)
    if (!found && !extname(pathname)) found = await file(relative + '.html')
    if (found) {
      const body = await readFile(found.target)
      response.writeHead(200, {
        'content-type': types[extname(found.path)] || 'application/octet-stream',
      })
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
