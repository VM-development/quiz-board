import { createServer, type Server } from 'node:http'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { WebSocketServer } from 'ws'
import { startCaptive } from './captive'
import { startDns } from './dns'
import { createHttpHandler } from './http'
import { Hub } from './hub'
import { allowedUpgrade } from './origin'
import { Store } from './store'

export interface ServerOptions {
  dataDir: string
  webDir: string
  port: number
  portTries?: number
  captive?: boolean
  heartbeatMs?: number
  pinDelayMs?: number
}
export interface RunningServer {
  port: number
  hub: Hub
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

export async function startServer(o: ServerOptions): Promise<RunningServer> {
  const store = new Store(o.dataDir)
  let port = o.port
  const hub = new Hub(store, () => port, o.pinDelayMs ?? 1000)
  const http = createServer(createHttpHandler(o.webDir, store, hub))
  const wss = new WebSocketServer({ noServer: true, maxPayload: 65536 })
  hub.attach(wss)
  hub.startHeartbeat(o.heartbeatMs ?? 10000)
  http.on('upgrade', (req, socket, head) => {
    let pathname = ''
    try {
      pathname = new URL(req.url ?? '/', 'http://x').pathname
    } catch {
      /* malformed target: fall through and destroy */
    }
    if (pathname !== '/ws' || !allowedUpgrade(req.headers.host, req.headers.origin)) return socket.destroy()
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req))
  })
  port = await listen(http, o.port, o.portTries ?? 1)

  const extras: { close(): void }[] = []
  if (o.captive !== false && hub.settings.captivePortal.enabled) {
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
    close: () =>
      new Promise<void>((resolve) => {
        hub.close()
        wss.close()
        for (const x of extras) x.close()
        http.closeAllConnections()
        http.close(() => resolve())
      }),
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = fileURLToPath(new URL('../../', import.meta.url))
  const dataDir = join(root, 'data')
  const port = Number(process.env.PORT) || new Store(dataDir).loadSettings().port
  const s = await startServer({ dataDir, webDir: join(root, 'web', 'dist'), port, portTries: 10 })
  console.log(
    `\nQuiz Board is running\n  Host:   http://localhost:${s.port}/host\n  Board:  http://localhost:${s.port}/board\n  Phones: ${s.hub.joinUrl()}\n`,
  )
  for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => void s.close().then(() => process.exit(0)))
}
