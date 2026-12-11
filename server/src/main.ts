import { createServer, type IncomingMessage, type Server } from 'node:http'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { WebSocketServer, type WebSocket } from 'ws'
import { roomCode, type Id } from '@quiz/shared'
import { Accounts } from './accounts'
import { sessionCookie, type AccountsCtx } from './authApi'
import { startCaptive } from './captive'
import { startDns } from './dns'
import { createHttpHandler } from './http'
import { Hub, ONLINE_PIN_MIN } from './hub'
import { allowedUpgrade } from './origin'
import { Store } from './store'
import { Tenants, type Tenant } from './tenants'

export interface ServerOptions {
  dataDir: string
  webDir: string
  port: number
  portTries?: number
  captive?: boolean
  publicUrl?: string // online mode (env PUBLIC_URL): the https address a tunnel or proxy serves this server at
  accounts?: boolean // env QUIZ_ACCOUNTS=1: sign-in, and a library and a live game per user. Needs publicUrl.
  heartbeatMs?: number
  pinDelayMs?: number
  graceMs?: number // how long a dropped phone is waited for before "everyone answered" is re-checked
}
export interface RunningServer {
  port: number
  /** Accounts off: the one hub and store. With accounts on there is one per user: use `tenants`. */
  hub: Hub
  store: Store
  tenants: Tenants
  accounts?: Accounts
  /** Accounts on and no admin yet: the one-time link that creates the admin account. */
  adminInvite?: string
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

/** PUBLIC_URL must be a site address and nothing more. */
function siteAddress(raw: string): URL {
  const u = URL.canParse(raw) ? new URL(raw) : undefined
  if (!u || !/^https?:$/.test(u.protocol) || u.pathname !== '/' || u.search || u.hash)
    throw new Error(`PUBLIC_URL must be the site address alone, like https://quiz.example.com (got "${raw}").`)
  return u
}

/** Online mode with one host needs a real host password: refuse to start half-open. */
function onlineAddress(raw: string, hostPin: string | undefined): URL {
  const u = siteAddress(raw)
  if ((hostPin ?? '').length < ONLINE_PIN_MIN)
    throw new Error(
      `Playing online (PUBLIC_URL) needs a host password of at least ${ONLINE_PIN_MIN} characters. Start once without PUBLIC_URL and set the host PIN in the host screen's settings.`,
    )
  return u
}

const localName = (h: string) => h === 'localhost' || h.endsWith('.localhost') || h === '127.0.0.1' || h === '[::1]'

/** Accounts need the address people open, and https: browsers do not send the sign-in cookie over plain http. Local names are for tests. */
function accountsAddress(raw: string | undefined): URL {
  if (!raw) throw new Error('QUIZ_ACCOUNTS=1 needs PUBLIC_URL: the https address people open.')
  const u = siteAddress(raw)
  if (u.protocol !== 'https:' && !localName(u.hostname)) throw new Error(`With accounts on, PUBLIC_URL must start with https:// (got "${raw}").`)
  return u
}

export async function startServer(o: ServerOptions): Promise<RunningServer> {
  let port = o.port
  const beat = o.heartbeatMs ?? 10000
  const tenants = new Tenants(o.accounts ? () => roomCode(6) : undefined)
  let publicUrl: URL | undefined
  let acc: AccountsCtx | undefined
  let adminInvite: string | undefined

  if (o.accounts) {
    const site = (publicUrl = accountsAddress(o.publicUrl))
    const accounts = new Accounts(o.dataDir) // holds the lock on the data folder; no Store is opened on it
    const openUser = (id: Id) => {
      const store = new Store(join(o.dataDir, 'users', id))
      const hub = new Hub(store, () => port, 0, o.graceMs, site, tenants.newRoom, id)
      // a library moved in from a single-host server has a 4-letter code (too easy to guess), or one another library holds
      if (hub.session.roomCode.length < 6 || tenants.byRoom(hub.session.roomCode)) hub.changeRoom(tenants.newRoom())
      hub.startHeartbeat(beat)
      tenants.add({ store, hub }, id)
    }
    for (const u of accounts.users()) {
      try {
        openUser(u.id)
      } catch (e) {
        console.error(`[accounts] could not open the library of "${u.name}": ${(e as Error).message}`) // the others still start
      }
    }
    if (!accounts.hasAdmin()) adminInvite = `${site.origin}/invite/${accounts.createInvite('admin')}`
    acc = { accounts, tenants, publicUrl: site, openUser }
  } else {
    const store = new Store(o.dataDir)
    try {
      if (o.publicUrl) publicUrl = onlineAddress(o.publicUrl, store.loadSettings().hostPin)
    } catch (e) {
      store.close()
      throw e
    }
    const hub = new Hub(store, () => port, o.pinDelayMs ?? (publicUrl ? 5000 : 1000), o.graceMs, publicUrl, tenants.newRoom)
    hub.startHeartbeat(beat)
    tenants.add({ store, hub })
  }
  const closeAll = () => {
    tenants.close()
    acc?.accounts.close()
  }

  /** Whose library an HTTP request is for. */
  const tenantOf = (req: IncomingMessage): Tenant | null => {
    if (!acc) return tenants.only()
    const s = acc.accounts.session(sessionCookie(req))
    return (s && tenants.ofUser(s.user.id)) ?? null
  }
  const http = createServer(createHttpHandler(o.webDir, tenantOf, acc))
  const wss = new WebSocketServer({ noServer: true, maxPayload: 65536 })
  // The client stops retrying on these codes, so the socket is accepted first and then told why.
  const refuse = (ws: WebSocket, code: string) => {
    ws.on('error', () => {}) // a bad frame on this socket must not take the server down: nothing else listens here
    ws.send(JSON.stringify({ type: 'error', code, message: code }))
    ws.close()
  }
  /** Which hub a new socket belongs to: a host's from the cookie, a board's or a phone's from the room in the address. */
  const route = (ws: WebSocket, req: IncomingMessage) => {
    if (!acc) return tenants.only().hub.accept(ws, req)
    const q = new URL(req.url ?? '/', 'http://x').searchParams
    if (q.get('role') === 'host') {
      const s = acc.accounts.session(sessionCookie(req))
      const t = s && tenants.ofUser(s.user.id)
      // signed in but the library failed to open at start: say so, or the page would show the sign-in form forever
      return s && t ? t.hub.accept(ws, req, { userId: s.user.id, session: s.hash }) : refuse(ws, s ? 'no-library' : 'signed-out')
    }
    const t = tenants.byRoom(q.get('room') ?? '')
    return t ? t.hub.accept(ws, req) : refuse(ws, 'room')
  }
  http.on('upgrade', (req, socket, head) => {
    let pathname = ''
    try {
      pathname = new URL(req.url ?? '/', 'http://x').pathname
    } catch {
      /* malformed target: fall through and destroy */
    }
    if (pathname !== '/ws' || !allowedUpgrade(req.headers.host, req.headers.origin, publicUrl?.host)) return socket.destroy()
    wss.handleUpgrade(req, socket, head, (ws) => route(ws, req))
  })
  try {
    port = await listen(http, o.port, o.portTries ?? 1)
  } catch (e) {
    closeAll()
    throw e
  }

  const extras: { close(): void }[] = []
  const solo = acc ? undefined : tenants.only().hub
  if (solo && o.captive !== false && !publicUrl && solo.settings.captivePortal.enabled) {
    try {
      extras.push(await startDns(() => solo.lanIp()))
      solo.captive.dns = 'on'
    } catch (e) {
      solo.captive.dns = 'failed'
      console.warn(`[captive] DNS on port 53 failed: ${(e as Error).message}`)
    }
    try {
      extras.push(
        await startCaptive({
          playUrl: () => solo.joinUrl(),
          markOnline: () => solo.settings.captivePortal.markOnlineAfterJoin,
          hasJoined: (ip) => solo.hasJoined(ip),
        }),
      )
      solo.captive.http = 'on'
    } catch (e) {
      solo.captive.http = 'failed'
      console.warn(`[captive] HTTP on port 80 failed: ${(e as Error).message}`)
    }
  }

  return {
    port,
    get hub() {
      return tenants.only().hub
    },
    get store() {
      return tenants.only().store
    },
    tenants,
    accounts: acc?.accounts,
    adminInvite,
    close: () =>
      new Promise<void>((resolve) => {
        closeAll()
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
  const accountsOn = process.env.QUIZ_ACCOUNTS === '1'
  let wanted: number
  try {
    if (accountsOn) {
      wanted = Number(process.env.PORT) || 4000 // no settings file of the server's own with accounts on
    } else {
      const peek = new Store(dataDir) // also fails fast when another server holds the lock
      wanted = Number(process.env.PORT) || peek.loadSettings().port
      peek.close()
    }
    s = await startServer({ dataDir, webDir: join(root, 'web', 'dist'), port: wanted, portTries: 10, publicUrl: process.env.PUBLIC_URL, accounts: accountsOn })
  } catch (e) {
    console.error(`\n${(e as Error).message}\n`)
    process.exit(1)
  }
  if (s.port !== wanted) console.warn(`\nWarning: port ${wanted} was busy, so the server is on ${s.port}. Phones that joined before must scan the QR code again.`)
  if (accountsOn)
    console.log(
      `\nQuiz Board is running with accounts\n  Site: ${process.env.PUBLIC_URL}\n` +
        (s.adminInvite ? `  There is no admin yet. Open this link once to create the admin account:\n  ${s.adminInvite}\n` : ''),
    )
  else
    console.log(
      `\nQuiz Board is running\n  Host:   http://localhost:${s.port}/host\n  Board:  http://localhost:${s.port}/board\n  Phones: ${s.hub.joinUrl()}\n`,
    )
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(sig, () => void s.close().then(() => process.exit(0)))
}
