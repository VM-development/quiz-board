import { createServer, type Server } from 'node:http'
import { cleanIp } from './lan'

export interface CaptiveOptions {
  playUrl: () => string
  markOnline: () => boolean
  hasJoined: (ip: string) => boolean
}

const APPLE_SUCCESS = '<HTML><HEAD><TITLE>Success</TITLE></HEAD><BODY>Success</BODY></HTML>'

/** Answer a phone's connectivity check: redirect to the game, or say "online" to players who already joined. */
export function captiveResponse(
  host: string | undefined,
  path: string,
  clientIp: string,
  o: CaptiveOptions,
): { status: number; headers: Record<string, string>; body: string } {
  const base = { 'Cache-Control': 'no-store' }
  if (o.markOnline() && o.hasJoined(clientIp)) {
    if (/hotspot-detect|library\/test\/success/i.test(path) || /^captive\.apple\.com(:\d+)?$/i.test(host ?? ''))
      return { status: 200, headers: { ...base, 'Content-Type': 'text/html' }, body: APPLE_SUCCESS }
    if (/\/(generate_204|gen_204)$/.test(path)) return { status: 204, headers: base, body: '' }
    if (/connecttest\.txt$/.test(path))
      return { status: 200, headers: { ...base, 'Content-Type': 'text/plain' }, body: 'Microsoft Connect Test' }
  }
  const url = o.playUrl()
  return { status: 302, headers: { ...base, Location: url, 'Content-Type': 'text/html' }, body: `<a href="${url}">Open the quiz</a>` }
}

export function startCaptive(o: CaptiveOptions, port = 80): Promise<Server> {
  const server = createServer((req, res) => {
    try {
      let path = '/'
      try { path = new URL(req.url ?? '/', 'http://x').pathname } catch { /* keep '/' */ }
      const r = captiveResponse(req.headers.host, path, cleanIp(req.socket.remoteAddress), o)
      res.writeHead(r.status, r.headers)
      res.end(r.body)
    } catch (e) {
      console.warn('[captive]', e)
      if (!res.headersSent) { res.writeHead(500); res.end() }
    }
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '0.0.0.0', () => {
      server.off('error', reject)
      resolve(server)
    })
  })
}
