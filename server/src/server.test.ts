import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest'
import WebSocket from 'ws'
import type { ClientMsg, HostView, PublicView, ServerMsg } from '@quiz/shared'
import { startServer, type RunningServer } from './main'

type Msg<T extends ServerMsg['type']> = Extract<ServerMsg, { type: T }>

class TC {
  msgs: ServerMsg[] = []
  private wake: (() => void)[] = []
  constructor(readonly ws: WebSocket) {
    ws.on('message', (d) => {
      this.msgs.push(JSON.parse(d.toString()) as ServerMsg)
      this.wake.splice(0).forEach((w) => w())
    })
  }
  static open(port: number, opts: WebSocket.ClientOptions = {}): Promise<TC> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, opts)
      const tc = new TC(ws)
      ws.once('open', () => resolve(tc))
      ws.once('error', reject)
    })
  }
  send(m: ClientMsg | Record<string, unknown>): void {
    this.ws.send(JSON.stringify(m))
  }
  async next<T extends ServerMsg['type']>(type: T, pred: (m: Msg<T>) => boolean = () => true, timeout = 2000): Promise<Msg<T>> {
    const deadline = Date.now() + timeout
    for (;;) {
      const i = this.msgs.findIndex((m) => m.type === type && pred(m as Msg<T>))
      if (i >= 0) return this.msgs.splice(i, 1)[0] as Msg<T>
      if (Date.now() > deadline) throw new Error(`timed out waiting for ${type}; have: ${this.msgs.map((m) => m.type).join(',')}`)
      await new Promise<void>((r) => {
        this.wake.push(r)
        setTimeout(r, 50)
      })
    }
  }
  closed(): Promise<void> {
    return new Promise((r) => (this.ws.readyState === WebSocket.CLOSED ? r() : this.ws.once('close', () => r())))
  }
}

const webDir = mkdtempSync(join(tmpdir(), 'quiz-web-'))
writeFileSync(join(webDir, 'index.html'), '<!doctype html><title>Quiz</title>')
mkdirSync(join(webDir, 'assets'))
writeFileSync(join(webDir, 'assets', 'app.js'), 'console.log(1)')
afterAll(() => rmSync(webDir, { recursive: true, force: true }))

let dir: string
let srv: RunningServer
const boot = () => startServer({ dataDir: dir, webDir, port: 0, captive: false })
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'quiz-srv-'))
  srv = await boot()
})
afterEach(async () => {
  await srv.close()
  rmSync(dir, { recursive: true, force: true })
})

const room = () => srv.hub.session.roomCode
async function host(): Promise<TC> {
  const h = await TC.open(srv.port)
  h.send({ type: 'hello', v: 1, role: 'host' })
  await h.next('welcome')
  return h
}
async function board(): Promise<TC> {
  const b = await TC.open(srv.port)
  b.send({ type: 'hello', v: 1, role: 'board' })
  await b.next('welcome')
  return b
}
async function phone(token?: string): Promise<{ tc: TC; welcome: Msg<'welcome'> }> {
  const tc = await TC.open(srv.port)
  tc.send({ type: 'hello', v: 1, role: 'player', room: room(), token })
  return { tc, welcome: await tc.next('welcome') }
}
async function joined(name: string) {
  const { tc } = await phone()
  tc.send({ type: 'join', name, color: '#ef4444' })
  const w = await tc.next('welcome', (m) => !!m.you.playerId)
  return { tc, playerId: w.you.playerId!, token: w.you.token! }
}
const hostView = (m: Msg<'view'> | Msg<'welcome'>) => m.view as HostView
const publicView = (m: Msg<'view'> | Msg<'welcome'>) => m.view as PublicView

describe('server', () => {
  it('sends a boot id that changes on restart', async () => {
    const first = srv.hub.bootId
    expect(first).toMatch(/^[a-z2-9]{10}$/)
    await srv.close()
    srv = await boot()
    expect(srv.hub.bootId).not.toBe(first)
  })

  it('answers ping with the server clock', async () => {
    const tc = await TC.open(srv.port)
    tc.send({ type: 'ping', t0: 5 })
    const pong = await tc.next('pong')
    expect(pong.t0).toBe(5)
    expect(typeof pong.ts).toBe('number')
  })

  it('refuses other protocol versions and closes', async () => {
    const tc = await TC.open(srv.port)
    tc.send({ type: 'hello', v: 2, role: 'board' })
    expect((await tc.next('error')).code).toBe('version')
    await tc.closed()
  })

  it('a player joins: gets a token; the host sees it; the board never does', async () => {
    const h = await host()
    const b = await board()
    const p = await joined('Anna')
    expect(p.token).toMatch(/^[0-9a-f]{32}$/)
    const hv = await h.next('view', (m) => hostView(m).state.players.length === 1)
    expect(hostView(hv).state.players[0]!.token).toBe(p.token)
    const bv = await b.next('view', (m) => publicView(m).players.length === 1 && m.runtime.connected.includes(p.playerId))
    expect(JSON.stringify(bv)).not.toContain(p.token)
  })

  it('refuses a wrong room code', async () => {
    const tc = await TC.open(srv.port)
    tc.send({ type: 'hello', v: 1, role: 'player', room: 'ZZZZ' })
    expect((await tc.next('error')).code).toBe('room')
  })

  it('refuses duplicate names', async () => {
    await joined('Anna')
    const { tc } = await phone()
    tc.send({ type: 'join', name: 'anna', color: '#ef4444' })
    expect((await tc.next('error')).code).toBe('name-taken')
  })

  it('reconnects with the token as the same player', async () => {
    const p = await joined('Anna')
    p.tc.ws.close()
    await p.tc.closed()
    const again = await phone(p.token)
    expect(again.welcome.you.playerId).toBe(p.playerId)
  })

  it('offers to resume by IP when the token is lost', async () => {
    const p = await joined('Anna')
    p.tc.ws.close()
    await p.tc.closed()
    for (let i = 0; i < 40 && srv.hub.connectedIds().includes(p.playerId); i++) await new Promise((r) => setTimeout(r, 25))
    const { tc } = await phone()
    const offer = await tc.next('resumeOffer')
    expect(offer).toMatchObject({ playerId: p.playerId, name: 'Anna' })
    tc.send({ type: 'resume', playerId: p.playerId })
    const w = await tc.next('welcome', (m) => m.you.playerId === p.playerId)
    expect(w.you.token).toBeDefined()
    expect(w.you.token).not.toBe(p.token)
    const old = await phone(p.token)
    expect(old.welcome.you.playerId).toBeUndefined()
  })

  it('offers resume by IP even while the old same-IP socket is still open, and closes it on resume', async () => {
    const a = await joined('Anna')
    const { tc } = await phone()
    const offer = await tc.next('resumeOffer')
    expect(offer.playerId).toBe(a.playerId)
    tc.send({ type: 'resume', playerId: a.playerId })
    await tc.next('welcome', (m) => m.you.playerId === a.playerId)
    await a.tc.closed()
  })

  it('refuses a second hello on the same socket', async () => {
    const tc = await TC.open(srv.port)
    tc.send({ type: 'hello', v: 1, role: 'board' })
    await tc.next('welcome')
    tc.send({ type: 'hello', v: 1, role: 'board' })
    expect((await tc.next('error')).code).toBe('already-hello')
  })

  it('host commands go through the guard; players cannot send them', async () => {
    const h = await host()
    const p = await joined('Anna')
    h.send({ type: 'cmd', cmd: { type: 'gameStart' } })
    await h.next('view', (m) => hostView(m).state.phase === 'board')
    p.tc.send({ type: 'cmd', cmd: { type: 'gameStart' } })
    expect((await p.tc.next('error')).code).toBe('host-only')
    h.send({ type: 'cmd', cmd: { type: 'playerJoin', player: { id: 'x', name: 'X', color: '#000', token: 't' } } })
    expect((await h.next('error')).code).toBe('forbidden')
  })

  it('undo ignores the client target and undoes the latest host event', async () => {
    const h = await host()
    const p = await joined('Anna')
    h.send({ type: 'cmd', cmd: { type: 'adjust', scorerId: p.playerId, delta: 100 } })
    await h.next('view', (m) => hostView(m).scores[p.playerId] === 100)
    h.send({ type: 'cmd', cmd: { type: 'undo', targetSeq: 1 } })
    await h.next('view', (m) => m.seq === 3 && hostView(m).scores[p.playerId] === 0)
    const last = srv.hub.events.at(-1)!
    expect(last.type).toBe('undo')
    expect(last.type === 'undo' && last.targetSeq).toBe(srv.hub.events.at(-2)!.seq)
  })

  it('kick disconnects the player and voids the token', async () => {
    const h = await host()
    const p = await joined('Anna')
    h.send({ type: 'cmd', cmd: { type: 'playerKick', playerId: p.playerId } })
    await p.tc.next('kicked')
    await p.tc.closed()
    const again = await phone(p.token)
    expect(again.welcome.you.playerId).toBeUndefined()
  })

  it('survives a restart with the same room, players and scores', async () => {
    const h = await host()
    const p = await joined('Anna')
    const code = room()
    h.send({ type: 'cmd', cmd: { type: 'gameStart' } })
    h.send({ type: 'cmd', cmd: { type: 'adjust', scorerId: p.playerId, delta: 300 } })
    await h.next('view', (m) => hostView(m).scores[p.playerId] === 300)
    await srv.close()
    srv = await boot()
    expect(room()).toBe(code)
    const again = await phone(p.token)
    expect(again.welcome.you.playerId).toBe(p.playerId)
    const h2 = await TC.open(srv.port)
    h2.send({ type: 'hello', v: 1, role: 'host' })
    const w = await h2.next('welcome')
    expect(hostView(w).scores[p.playerId]).toBe(300)
    expect(hostView(w).state.phase).toBe('board')
  })

  it('host settings: Wi-Fi name and password go to the host and board, not to players; saved to disk', async () => {
    const h = await host()
    const b = await board()
    const p = await joined('Anna')
    h.send({ type: 'settings', patch: { wifi: { ssid: 'Quiz', password: 'pw' } } })
    const bv = await b.next('view', (m) => m.runtime.wifi !== null)
    expect(bv.runtime.wifi).toEqual({ ssid: 'Quiz', password: 'pw' })
    expect((await h.next('view', (m) => m.runtime.wifi !== null)).runtime.wifi).toEqual({ ssid: 'Quiz', password: 'pw' })
    const pv = await p.tc.next('view')
    expect(pv.runtime.wifi).toBeNull()
    expect(pv.runtime.lang).toBe('uk')
    expect(pv.runtime.host).toBeUndefined()
    expect(JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8')).wifi.ssid).toBe('Quiz')
    p.tc.send({ type: 'settings', patch: { hostPin: '1234' } })
    expect((await p.tc.next('error')).code).toBe('host-only')
  })

  it('language: everyone gets runtime.lang; changeable in the lobby only', async () => {
    const h = await host()
    const p = await joined('Anna')
    h.send({ type: 'settings', patch: { language: 'en' } })
    expect((await p.tc.next('view', (m) => m.runtime.lang === 'en')).runtime.lang).toBe('en')
    expect(JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8')).language).toBe('en')
    h.send({ type: 'cmd', cmd: { type: 'gameStart' } })
    await h.next('view', (m) => hostView(m).state.phase !== 'lobby')
    h.send({ type: 'settings', patch: { language: 'uk', hostPin: '9999' } })
    expect((await h.next('error')).code).toBe('locked-language')
    expect(srv.hub.settings.language).toBe('en')
    expect(srv.hub.settings.hostPin).toBeUndefined() // nothing else from that patch applies
    h.send({ type: 'settings', patch: { language: 'en', lanIp: '10.0.0.9' } }) // unchanged language is not a change
    await h.next('view', (m) => m.runtime.host?.settings.lanIp === '10.0.0.9')
  })

  it('loads an old settings.json whose Wi-Fi has security and hidden', async () => {
    await srv.close()
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({ wifi: { ssid: 'Old', password: 'pw', security: 'WPA', hidden: true } }))
    srv = await boot()
    expect(srv.hub.settings.language).toBe('uk')
    const b = await TC.open(srv.port)
    b.send({ type: 'hello', v: 1, role: 'board' })
    expect((await b.next('welcome')).runtime.wifi).toEqual({ ssid: 'Old', password: 'pw' })
  })

  it('reports phone round-trip times to the host', async () => {
    const h = await host()
    const p = await joined('Anna')
    p.tc.send({ type: 'health', rttMs: 42.4, jitterMs: 1, uncertaintyMs: 3 })
    await h.next('view', (m) => m.runtime.host?.health[p.playerId]?.rttMs === 42)
  })

  it('refuses a wager outside a Daily Double or the final wager stage, and a final answer outside the final', async () => {
    const p = await joined('Anna')
    p.tc.send({ type: 'wager', amount: 10 })
    expect((await p.tc.next('error')).code).toBe('phase')
    p.tc.send({ type: 'finalAnswer', text: 'X' })
    expect((await p.tc.next('error')).code).toBe('phase')
  })

  it('closes sockets that send oversized messages', async () => {
    const tc = await TC.open(srv.port)
    tc.ws.send('x'.repeat(70000))
    await tc.closed()
  })

  it('serves the web app, images, and nothing outside', async () => {
    const base = `http://127.0.0.1:${srv.port}`
    const board = await fetch(`${base}/board`)
    expect(board.status).toBe(200)
    expect(await board.text()).toContain('<title>Quiz</title>')
    expect((await fetch(`${base}/assets/app.js`)).status).toBe(200)
    const img = await fetch(`${base}/games/sample/images/planet.svg`)
    expect(img.status).toBe(200)
    expect(img.headers.get('content-type')).toBe('image/svg+xml')
    expect(img.headers.get('content-security-policy')).toBe("default-src 'none'; style-src 'unsafe-inline'; sandbox")
    expect(img.headers.get('x-content-type-options')).toBe('nosniff')
    expect((await fetch(`${base}/games/sample/images/..%2Fgame.json`)).status).toBe(404)
    expect((await fetch(`${base}/nope.js`)).status).toBe(404)
  })

  it('refuses game images for a foreign Host header (DNS rebinding)', async () => {
    const status = await new Promise<number>((resolve, reject) =>
      httpRequest({ host: '127.0.0.1', port: srv.port, path: '/games/sample/images/planet.svg', headers: { Host: `evil.example:${srv.port}` } }, (res) => (res.resume(), resolve(res.statusCode!))).on('error', reject).end(),
    )
    expect(status).toBe(403)
  })

  it('survives malformed request targets', async () => {
    const raw = (req: string) =>
      new Promise<void>((resolve) => {
        const s = connect(srv.port, '127.0.0.1', () => s.write(req))
        s.on('error', () => {})
        s.on('close', () => resolve())
        setTimeout(() => s.destroy(), 300)
      })
    await raw('GET // HTTP/1.1\r\nHost: x\r\n\r\n')
    await raw('GET // HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n')
    expect((await fetch(`http://127.0.0.1:${srv.port}/board`)).status).toBe(200)
  })

  it('refuses a cross-site Origin and a foreign Host; the normal client still works', async () => {
    await expect(TC.open(srv.port, { headers: { Origin: 'http://evil.example' } })).rejects.toThrow()
    await expect(TC.open(srv.port, { headers: { Host: 'evil.example:1234' } })).rejects.toThrow()
    await host()
  })

  it('terminates a socket that stops answering pings, and drops it from connected and rtt', async () => {
    const fast = await startServer({ dataDir: mkdtempSync(join(tmpdir(), 'quiz-hb-')), webDir, port: 0, captive: false, heartbeatMs: 50 })
    try {
      const tc = await TC.open(fast.port, { autoPong: false })
      tc.send({ type: 'hello', v: 1, role: 'player', room: fast.hub.session.roomCode })
      await tc.next('welcome')
      tc.send({ type: 'join', name: 'Anna', color: '#ef4444' })
      const w = await tc.next('welcome', (m) => !!m.you.playerId)
      tc.send({ type: 'health', rttMs: 10, jitterMs: 1, uncertaintyMs: 1 })
      expect(fast.hub.connectedIds()).toContain(w.you.playerId)
      await Promise.race([tc.closed(), new Promise((_, rej) => setTimeout(() => rej(new Error('not terminated')), 400))])
      for (let i = 0; i < 20 && fast.hub.connectedIds().includes(w.you.playerId!); i++) await new Promise((r) => setTimeout(r, 10))
      expect(fast.hub.connectedIds()).not.toContain(w.you.playerId)
      expect(fast.hub.rttOf(w.you.playerId!)).toBeUndefined()
    } finally {
      await fast.close()
    }
  })

  it("a player's own view never contains another player's token", async () => {
    const a = await joined('Anna')
    const b = await joined('Ben')
    const h = await host()
    h.send({ type: 'cmd', cmd: { type: 'gameStart' } })
    await new Promise((r) => setTimeout(r, 100))
    for (const m of a.tc.msgs) expect(JSON.stringify(m)).not.toContain(b.token)
    expect(a.tc.msgs.length).toBeGreaterThan(0)
  })

  it('sends glass settings to every screen and applies partial host patches', async () => {
    const h = await host()
    const b = await board()
    h.send({ type: 'settings', patch: { glass: { tier: 2, highContrast: true } } })
    const v = await b.next('view', (m) => m.runtime.glass.tier === 2)
    expect(v.runtime.glass).toEqual({ tier: 2, highContrast: true, theme: 'dark' })
  })
})

describe('online mode (publicUrl)', () => {
  const PUB = 'https://quiz.example.com'
  const PASS = 'quiz-night-pass'
  let odir: string
  let online: RunningServer | undefined
  const bootOnline = (settings: object = { hostPin: PASS, wifi: { ssid: 'Home', password: 'pw' } }, publicUrl = PUB) => {
    odir = mkdtempSync(join(tmpdir(), 'quiz-online-'))
    writeFileSync(join(odir, 'settings.json'), JSON.stringify(settings))
    return startServer({ dataDir: odir, webDir, port: 0, publicUrl, pinDelayMs: 50 })
  }
  afterEach(async () => {
    await online?.close()
    online = undefined
    rmSync(odir, { recursive: true, force: true })
  })
  const hello = async (o: RunningServer, msg: Record<string, unknown>, opts: WebSocket.ClientOptions = {}) => {
    const tc = await TC.open(o.port, opts)
    tc.send({ type: 'hello', v: 1, ...msg })
    return tc
  }

  it('refuses to start without a host password of 8+ characters, or with a bad address', async () => {
    await expect(bootOnline({})).rejects.toThrow(/host password/)
    rmSync(odir, { recursive: true, force: true })
    await expect(bootOnline({ hostPin: '1234' })).rejects.toThrow(/host password/)
    rmSync(odir, { recursive: true, force: true })
    await expect(bootOnline(undefined, 'quiz.example.com')).rejects.toThrow(/PUBLIC_URL/)
    rmSync(odir, { recursive: true, force: true })
    await expect(bootOnline(undefined, 'https://quiz.example.com/quiz')).rejects.toThrow(/PUBLIC_URL/)
    online = await startServer({ dataDir: odir, webDir, port: 0, publicUrl: `${PUB}/` }) // the refusals released the data folder
  })

  it('asks even the quiz Mac for the host password; the join link is the public address and Wi-Fi is hidden', async () => {
    online = await bootOnline()
    expect((await (await hello(online, { role: 'host' })).next('error')).code).toBe('pin-required')
    const w = await (await hello(online, { role: 'host', pin: PASS })).next('welcome')
    expect(w.runtime.joinUrl).toBe(`${PUB}/play?room=${online.hub.session.roomCode}`)
    expect(w.runtime.wifi).toBeNull()
    expect(online.hub.joinUrl()).toBe(w.runtime.joinUrl)
    const api = `http://127.0.0.1:${online.port}/api/games`
    expect((await fetch(api)).status).toBe(401)
    expect((await fetch(api, { headers: { 'x-host-pin': PASS } })).status).toBe(200)
  })

  it('accepts the public hostname, also behind a proxy that rewrites Host; still refuses a foreign one', async () => {
    online = await bootOnline()
    const viaTunnel = await hello(online, { role: 'board' }, { headers: { Host: 'quiz.example.com', Origin: PUB } })
    await viaTunnel.next('welcome')
    const viaProxy = await hello(online, { role: 'board' }, { headers: { Origin: PUB } })
    await viaProxy.next('welcome')
    await expect(TC.open(online.port, { headers: { Host: 'evil.example' } })).rejects.toThrow()
    await expect(TC.open(online.port, { headers: { Origin: 'https://evil.example' } })).rejects.toThrow()
  })

  it('never offers a phone without its token another player (every visitor shares the proxy address)', async () => {
    online = await bootOnline()
    const room = online.hub.session.roomCode
    const a = await hello(online, { role: 'player', room })
    a.send({ type: 'join', name: 'Anna', color: '#ef4444' })
    await a.next('welcome', (m) => !!m.you.playerId)
    const b = await hello(online, { role: 'player', room })
    b.send({ type: 'join', name: 'Ben', color: '#3b82f6' })
    await b.next('welcome', (m) => !!m.you.playerId)
    expect(b.msgs.some((m) => m.type === 'resumeOffer')).toBe(false)
    expect(online.hub.state.players.map((p) => p.name)).toEqual(['Anna', 'Ben'])
  })

  it('keeps the host password: it cannot be removed or shortened while online', async () => {
    online = await bootOnline()
    const h = await hello(online, { role: 'host', pin: PASS })
    await h.next('welcome')
    for (const hostPin of [null, '1234']) {
      h.send({ type: 'settings', patch: { hostPin } })
      expect((await h.next('error')).code).toBe('short-pin')
    }
    expect(online.hub.settings.hostPin).toBe(PASS)
  })
})
