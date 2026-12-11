import { createReadStream, existsSync, statSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { extname, join, resolve, sep } from 'node:path'
import { createApiHandler } from './api'
import { allowedUpgrade } from './origin'
import type { Tenant } from './tenants'

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
}
/** Uploaded images are untrusted (an SVG can carry script): lock them down. */
const IMAGE_HEADERS = { 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox", 'X-Content-Type-Options': 'nosniff' }
const APP_ROUTES = new Set(['/', '/host', '/board', '/play', '/style'])

function text(res: ServerResponse, status: number, body: string): void {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' })
  res.end(body)
}

function file(res: ServerResponse, path: string, extra: Record<string, string> = {}): void {
  const type = MIME[extname(path).toLowerCase()] ?? 'application/octet-stream'
  createReadStream(path)
    .on('error', () => (res.headersSent ? res.destroy() : text(res, 500, 'Internal error')))
    .once('open', () => res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache', ...extra })) // headers wait for a successful open so a failed read can still 500
    .pipe(res)
}

/** Serves the API (the only non-GET routes), the built web app, game images, and the host-screen gate. */
export function createHttpHandler(webDir: string, tenant: (req: IncomingMessage) => Tenant) {
  const root = resolve(webDir)
  const api = createApiHandler(tenant)
  return (req: IncomingMessage, res: ServerResponse): void => {
    if (api(req, res)) return
    if (req.method !== 'GET' && req.method !== 'HEAD') return text(res, 405, 'Method not allowed')
    const { store, hub } = tenant(req)
    let path: string
    try {
      path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname)
    } catch {
      return text(res, 400, 'Bad request')
    }

    const img = /^\/games\/([^/]+)\/images\/([^/]+)$/.exec(path)
    if (img) {
      if (!allowedUpgrade(req.headers.host, undefined, hub.publicUrl?.host)) return text(res, 403, 'Forbidden') // DNS rebinding
      try {
        const p = store.imagePath(img[1]!, img[2]!)
        return existsSync(p) ? file(res, p, IMAGE_HEADERS) : text(res, 404, 'Not found')
      } catch {
        return text(res, 404, 'Not found')
      }
    }

    if (path === '/host' && !hub.trustsLocal(req.socket.remoteAddress) && !hub.settings.hostPin)
      return text(res, 403, 'The host screen only opens on the quiz Mac. Set a host PIN there to allow other devices.')

    if (APP_ROUTES.has(path)) {
      const index = join(root, 'index.html')
      return existsSync(index) ? file(res, index) : text(res, 503, 'The web app is not built yet. Run: npm run build')
    }

    const target = resolve(root, `.${path}`)
    if (!target.startsWith(root + sep) || !existsSync(target) || !statSync(target).isFile()) return text(res, 404, 'Not found')
    file(res, target)
  }
}
