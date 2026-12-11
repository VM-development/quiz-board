import { createServer, type Server } from 'node:http'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { WebSocketServer } from 'ws'
import { startCaptive } from './captive'
import { startDns } from './dns'
import { createHttpHandler } from './http'
import { Hub, ONLINE_PIN_MIN } from './hub'
import { allowedUpgrade } from './origin'
import { Store } from './store'
import { Tenants } from './tenants'

export interface ServerOptions {
  dataDir: string
  webDir: string
  port: number
  portTries?: number
  captive?: boolean
  publicUrl?: string // online mode (env PUBLIC_URL): the https address a tunnel or proxy serves this server at
  heartbeatMs?: number
  pinDelayMs?: number
  graceMs?: number // how long a dropped phone is waited for before "everyone answered" is re-checked
}
export interface RunningServer {
  port: number
  hub: Hub
  store: Store
  tenants: Tenants
  close(): Promise<void>
}

/** Listen on `port`, or the next free one (up to `tries` ports). Port 0 picks any free port. */
function listen(server: Server, port: number, tries: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const attempt = (p: number, left: number) => {
      const onError = (err: NodeJS.ErrnoException) => {
        if (err.code === 'EADDRINUSE' && left > 1) attempt(p + 1, left - 1)
        else reject(err)
      }
      server.once('error', onError)
      server.listen(p, '0.0.0.0', () => {
        server.off('error', onError)
        const a = server.address()
        resolve(typeof a === 'object' && a ? a.port : p)
      })
    }
    attempt(port, tries)
  })
}

/** Online mode needs a real site address and a real host password: refuse to start half-open. */
function onlineAddress(raw: string, hostPin: string | undefined): URL {
  const u = URL.canParse(raw) ? new URL(raw) : undefined
  if (!u || !/^https?:$/.test(u.protocol) || u.pathname !== '/' || u.search || u.hash)
    throw new Error(`PUBLIC_URL must be the site address alone, like https://quiz.example.com (got "${raw}").`)
  if ((hostPin ?? '').length < ONLINE_PIN_MIN)
    throw new Error(
      `Playing online (PUBLIC_URL) needs a host password of at least ${ONLINE_PIN_MIN} characters. Start once without PUBLIC_URL and set the host PIN in the host screen's settings.`,
    )
  return u
}

export async function startServer(o: ServerOptions): Promise<RunningServer> {
  const store = new Store(o.dataDir)
  let port = o.port
  let publicUrl: URL | undefined
  try {
    if (o.publicUrl) publicUrl = onlineAddress(o.publicUrl, store.loadSettings().hostPin)
  } catch (e) {
    store.close()
    throw e
  }
  const tenants = new Tenants()
  const hub = new Hub(store, () => port, o.pinDelayMs ?? (publicUrl ? 5000 : 1000), o.graceMs, publicUrl, tenants.newRoom)
  tenants.add({ store, hub })
  const http = createServer(createHttpHandler(o.webDir, () => tenants.only()))
  const wss = new WebSocketServer({ noServer: true, maxPayload: 65536 })
  hub.startHeartbeat(o.heartbeatMs ?? 10000)
  http.on('upgrade', (req, socket, head) => {
    let pathname = ''
    try {
      pathname = new URL(req.url ?? '/', 'http://x').pathname
    } catch {
      /* malformed target: fall through and destroy */
    }
    if (pathname !== '/ws' || !allowedUpgrade(req.headers.host, req.headers.origin, publicUrl?.host)) return socket.destroy()
    wss.handleUpgrade(req, socket, head, (ws) => tenants.only().hub.accept(ws, req))
  })
  try {
    port = await listen(http, o.port, o.portTries ?? 1)
  } catch (e) {
    tenants.close()
    throw e
  }

  const extras: { close(): void }[] = []
  if (o.captive !== false && !publicUrl && hub.settings.captivePortal.enabled) {
    try {
      extras.push(await startDns(() => hub.lanIp()))
      hub.captive.dns = 'on'
    } catch (e) {
      hub.captive.dns = 'failed'
      console.warn(`[captive] DNS on port 53 failed: ${(e as Error).message}`)
    }
    try {
      extras.push(
        await startCaptive({
          playUrl: () => hub.joinUrl(),
          markOnline: () => hub.settings.captivePortal.markOnlineAfterJoin,
          hasJoined: (ip) => hub.hasJoined(ip),
        }),
      )
      hub.captive.http = 'on'
    } catch (e) {
      hub.captive.http = 'failed'
      console.warn(`[captive] HTTP on port 80 failed: ${(e as Error).message}`)
    }
  }

  return {
    port,
    hub,
    store,
    tenants,
    close: () =>
      new Promise<void>((resolve) => {
        tenants.close()
        wss.close()
        for (const x of extras) x.close()
        http.closeAllConnections()
        http.close(() => resolve())
      }),
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = fileURLToPath(new URL('../../', import.meta.url))
  const dataDir = process.env.QUIZ_DATA_DIR || join(root, 'data')
  let s: RunningServer
  let wanted: number
  try {
    const peek = new Store(dataDir) // also fails fast when another server holds the lock
    wanted = Number(process.env.PORT) || peek.loadSettings().port
    peek.close()
    s = await startServer({ dataDir, webDir: join(root, 'web', 'dist'), port: wanted, portTries: 10, publicUrl: process.env.PUBLIC_URL })
  } catch (e) {
    console.error(`\n${(e as Error).message}\n`)
    process.exit(1)
  }
  if (s.port !== wanted) console.warn(`\nWarning: port ${wanted} was busy, so the server is on ${s.port}. Phones that joined before must scan the QR code again.`)
  console.log(
    `\nQuiz Board is running\n  Host:   http://localhost:${s.port}/host\n  Board:  http://localhost:${s.port}/board\n  Phones: ${s.hub.joinUrl()}\n`,
  )
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(sig, () => void s.close().then(() => process.exit(0)))
}
