import type { IncomingMessage } from 'node:http'
import { performance } from 'node:perf_hooks'
import { WebSocket, type WebSocketServer } from 'ws'
import {
  guard,
  newId,
  newToken,
  parseClientMsg,
  playerById,
  PROTOCOL_VERSION,
  reduce,
  undoTarget,
  viewFor,
  wifiQrString,
  type AppSettings,
  type CaptiveStatus,
  type ClientMsg,
  type Event,
  type EventPayload,
  type Game,
  type Id,
  type Role,
  type PlayerHealth,
  type Runtime,
  type ServerMsg,
  type SettingsPatch,
  type State,
} from '@quiz/shared'
import { cleanIp, isLoopback, lanIps } from './lan'
import type { SessionFile, Store } from './store'

interface Client {
  role: Role | null
  playerId?: Id
  offered?: Id
  ip: string
  loopback: boolean
  isAlive: boolean
}

export type HostAccess = 'ok' | 'local-only' | 'pin-required' | 'bad-pin'

export function hostAccess(loopback: boolean, pin: string | undefined, hostPin: string | undefined): HostAccess {
  if (loopback) return 'ok'
  if (!hostPin) return 'local-only'
  if (!pin) return 'pin-required'
  return pin === hostPin ? 'ok' : 'bad-pin'
}

/** hostAccess plus a lockout: after a wrong PIN every non-loopback attempt is refused (without checking the PIN) until `delayMs` passes. */
export function pinCheck(
  now: number,
  lockUntil: number,
  loopback: boolean,
  pin: string | undefined,
  hostPin: string | undefined,
  delayMs: number,
): { access: HostAccess; lockUntil: number } {
  if (loopback) return { access: 'ok', lockUntil }
  if (now < lockUntil) return { access: 'bad-pin', lockUntil }
  const access = hostAccess(false, pin, hostPin)
  return { access, lockUntil: access === 'bad-pin' ? now + delayMs : lockUntil }
}

/** The live game: one session, its event log and state, and every connected screen. */
export class Hub {
  settings: AppSettings
  game: Game
  session: SessionFile
  events: Event[]
  state: State
  captive: CaptiveStatus = { dns: 'off', http: 'off' }
  private clients = new Map<WebSocket, Client>()
  private health = new Map<Id, PlayerHealth>()
  readonly bootId = newId() // changes on every server start; phones reset their clock sync when it changes
  private beat?: NodeJS.Timeout
  private pinLockUntil = 0 // ponytail: global lock, not per-IP; a guesser can lock the real host out for pinDelayMs at a time (loopback is exempt)

  constructor(
    private store: Store,
    private port: () => number,
    private pinDelayMs = 1000,
  ) {
    this.settings = store.loadSettings()
    const games = store.listGames()
    const gameId = this.settings.lastGameId && games.includes(this.settings.lastGameId) ? this.settings.lastGameId : store.ensureSample()
    this.game = store.loadGame(gameId)
    const loaded = store.loadSession(gameId) ?? store.createSession(gameId)
    this.session = loaded.session
    this.events = loaded.events
    this.state = reduce(this.game, this.events)
    if (this.settings.lastGameId !== gameId) this.saveSettings({ ...this.settings, lastGameId: gameId })
  }

  lanIp(): string {
    const ips = lanIps()
    return this.settings.lanIp && ips.includes(this.settings.lanIp) ? this.settings.lanIp : (ips[0] ?? '127.0.0.1')
  }
  joinUrl(): string {
    return `http://${this.lanIp()}:${this.port()}/play?room=${this.session.roomCode}`
  }
  hasJoined(ip: string): boolean {
    return this.state.players.some((p) => p.ip === ip)
  }
  /** Connected from an IP other than `ip`: a socket from the same IP is presumed stale (a phone that switched networks or slept). */
  private connectedElsewhere(id: Id, ip: string): boolean {
    return [...this.clients.values()].some((c) => c.playerId === id && c.ip !== ip)
  }
  connectedIds(): Id[] {
    return [...new Set([...this.clients.values()].flatMap((c) => (c.playerId ? [c.playerId] : [])))]
  }

  rttOf(id: Id): number | undefined {
    return this.health.get(id)?.rttMs
  }

  /** Ping every socket each interval; one that missed the previous ping is dead (phone dropped silently), so terminate it. */
  startHeartbeat(ms: number): void {
    this.beat = setInterval(() => {
      for (const [ws, c] of this.clients) {
        if (!c.isAlive) {
          ws.terminate()
          continue
        }
        c.isAlive = false
        ws.ping()
      }
    }, ms)
  }

  attach(wss: WebSocketServer): void {
    wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
      const c: Client = { role: null, ip: cleanIp(req.socket.remoteAddress), loopback: isLoopback(req.socket.remoteAddress), isAlive: true }
      this.clients.set(ws, c)
      ws.on('pong', () => (c.isAlive = true))
      ws.on('message', (data) => this.onMessage(ws, c, data.toString()))
      ws.on('error', () => {}) // ws emits 'error' for frames over maxPayload before closing; unhandled it would crash the server
      ws.on('close', () => {
        this.clients.delete(ws)
        if (c.playerId && !this.connectedIds().includes(c.playerId)) this.health.delete(c.playerId)
        if (c.role) this.broadcast()
      })
    })
  }

  close(): void {
    clearInterval(this.beat)
    for (const ws of this.clients.keys()) ws.terminate()
    this.clients.clear()
  }

  /** Guard, append (fsync), replay, broadcast. Returns an error code, or null on success. */
  append(by: string, p: EventPayload): string | null {
    const err = guard(this.game, this.state, p, by)
    if (err) return err
    const e = { ...p, seq: this.events.length + 1, t: Date.now(), by } as Event
    this.store.appendEvent(this.game.id, e)
    this.events.push(e)
    this.state = reduce(this.game, this.events) // ponytail: full replay per event; events are human-paced
    this.broadcast()
    return null
  }

  broadcast(onlyHosts = false): void {
    for (const [ws, c] of this.clients) {
      if (!c.role || (onlyHosts && c.role !== 'host')) continue
      this.send(ws, { type: 'view', seq: this.events.length, ...this.snapshot(c) })
    }
  }

  private runtime(c: Client): Runtime {
    const rt: Runtime = {
      bootId: this.bootId,
      roomCode: this.session.roomCode,
      joinUrl: this.joinUrl(),
      wifiQr: null,
      connected: this.connectedIds(),
      buzz: { openAt: null, optionsShownAt: null },
      lockedUntil: null,
      buzzTest: null,
    }
    if (c.role !== 'player' && this.settings.wifi) rt.wifiQr = wifiQrString(this.settings.wifi)
    if (c.role === 'host')
      rt.host = {
        lanIps: lanIps(),
        lanIp: this.lanIp(),
        port: this.port(),
        health: Object.fromEntries(this.health),
        settings: this.settings,
        captive: this.captive,
      }
    return rt
  }
  private snapshot(c: Client) {
    return { view: viewFor(this.game, this.state, c.role!, c.playerId), runtime: this.runtime(c) }
  }
  private send(ws: WebSocket, msg: ServerMsg): void {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg))
  }
  private error(ws: WebSocket, code: string, message = code): void {
    this.send(ws, { type: 'error', code, message })
  }
  private welcome(ws: WebSocket, c: Client, token?: string): void {
    this.send(ws, {
      type: 'welcome',
      you: { role: c.role!, ...(c.playerId ? { playerId: c.playerId } : {}), ...(token ? { token } : {}) },
      ...this.snapshot(c),
    })
  }

  private onMessage(ws: WebSocket, c: Client, raw: string): void {
    try {
      this.dispatch(ws, c, raw)
    } catch (e) {
      console.warn('[hub] message handler failed:', e)
      this.error(ws, 'internal')
    }
  }

  private dispatch(ws: WebSocket, c: Client, raw: string): void {
    const r = parseClientMsg(raw)
    if (!r.ok) return this.error(ws, 'bad-message', r.error)
    const m = r.msg
    if (m.type === 'ping') return this.send(ws, { type: 'pong', t0: m.t0, ts: performance.now() })
    if (m.type === 'hello') return this.hello(ws, c, m)
    if (!c.role) return this.error(ws, 'no-hello')
    switch (m.type) {
      case 'join':
        return this.join(ws, c, m.name, m.color)
      case 'resume':
        return this.resume(ws, c, m.playerId)
      case 'health':
        if (c.playerId) {
          this.health.set(c.playerId, {
            rttMs: Math.round(m.rttMs),
            jitterMs: Math.round(m.jitterMs),
            uncertaintyMs: Math.round(m.uncertaintyMs),
            offsetSpreadMs: Math.round(m.offsetSpreadMs ?? 0),
          })
          this.broadcast(true)
        }
        return
      case 'cmd':
        return c.role === 'host' ? this.command(ws, m.cmd) : this.error(ws, 'host-only')
      case 'settings':
        return c.role === 'host' ? this.updateSettings(m.patch) : this.error(ws, 'host-only')
      default:
        return this.error(ws, 'unsupported', `${m.type} is not available yet`)
    }
  }

  private hello(ws: WebSocket, c: Client, m: Extract<ClientMsg, { type: 'hello' }>): void {
    const refuse = (code: string, message = code) => {
      this.error(ws, code, message)
      ws.close()
    }
    if (c.role) return this.error(ws, 'already-hello')
    if (m.v !== PROTOCOL_VERSION) return refuse('version', 'Please reload the page')
    if (m.role === 'host') {
      const r = pinCheck(Date.now(), this.pinLockUntil, c.loopback, m.pin, this.settings.hostPin, this.pinDelayMs)
      this.pinLockUntil = r.lockUntil
      if (r.access !== 'ok') return refuse(r.access)
    }
    if (m.role === 'player') {
      if (m.room?.toUpperCase() !== this.session.roomCode) return refuse('room', 'This game code is not running here')
      const p = m.token ? this.state.players.find((x) => x.token === m.token) : undefined
      if (p) {
        c.playerId = p.id
        if (p.ip !== c.ip) this.append('server', { type: 'playerToken', playerId: p.id, token: p.token, ip: c.ip })
      } else {
        c.offered = this.state.players.find((x) => x.ip === c.ip && !this.connectedElsewhere(x.id, c.ip))?.id
      }
    }
    c.role = m.role
    this.welcome(ws, c)
    if (c.offered) this.send(ws, { type: 'resumeOffer', playerId: c.offered, name: playerById(this.state, c.offered)!.name })
    this.broadcast()
  }

  private join(ws: WebSocket, c: Client, name: string, color: string): void {
    if (c.role !== 'player' || c.playerId) return this.error(ws, 'already-joined')
    const id = newId()
    const token = newToken()
    c.playerId = id
    let err: string | null = 'internal'
    try {
      err = this.append('server', { type: 'playerJoin', player: { id, name, color, token, ip: c.ip } })
    } finally {
      if (err) c.playerId = undefined
    }
    if (err) return this.error(ws, err)
    c.offered = undefined
    this.welcome(ws, c, token)
  }

  private resume(ws: WebSocket, c: Client, playerId: Id): void {
    if (c.role !== 'player' || c.offered !== playerId || this.connectedElsewhere(playerId, c.ip)) return this.error(ws, 'no-resume')
    const token = newToken()
    c.playerId = playerId
    let err: string | null = 'internal'
    try {
      err = this.append('server', { type: 'playerToken', playerId, token, ip: c.ip })
    } finally {
      if (err) c.playerId = undefined
    }
    if (err) return this.error(ws, err)
    c.offered = undefined
    for (const [other, oc] of this.clients) if (other !== ws && oc.playerId === playerId && oc.ip === c.ip) other.terminate() // stale socket of the same phone
    this.welcome(ws, c, token)
  }

  private command(ws: WebSocket, cmd: EventPayload): void {
    let p = cmd
    if (cmd.type === 'undo') {
      const target = undoTarget(this.events) // never trust the client's targetSeq
      if (target === null) return this.error(ws, 'nothing-to-undo')
      p = { type: 'undo', targetSeq: target }
    }
    const err = this.append('host', p)
    if (err) return this.error(ws, err)
    if (p.type === 'playerKick') this.disconnectPlayer(p.playerId)
  }

  private disconnectPlayer(id: Id): void {
    for (const [ws, c] of this.clients)
      if (c.playerId === id) {
        this.send(ws, { type: 'kicked' })
        c.playerId = undefined
        ws.close()
      }
    this.health.delete(id)
  }

  private saveSettings(next: AppSettings): void {
    this.store.saveSettings(next)
    this.settings = next
  }

  private updateSettings(patch: SettingsPatch): void {
    const next: AppSettings = { ...this.settings }
    if (patch.lanIp !== undefined) next.lanIp = patch.lanIp
    if (patch.wifi === null) delete next.wifi
    else if (patch.wifi) next.wifi = patch.wifi
    if (patch.hostPin === null) delete next.hostPin
    else if (patch.hostPin) next.hostPin = patch.hostPin
    if (patch.captivePortal) next.captivePortal = patch.captivePortal
    if (next.hostPin !== this.settings.hostPin)
      for (const [ws, c] of this.clients)
        if (c.role === 'host' && !c.loopback) {
          this.error(ws, 'pin-required') // remote hosts must re-enter the new PIN
          ws.close()
        }
    this.saveSettings(next)
    this.broadcast()
  }
}
