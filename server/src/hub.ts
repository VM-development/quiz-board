import type { IncomingMessage } from 'node:http'
import { performance } from 'node:perf_hooks'
import { WebSocket } from 'ws'
import {
  currentAnswerer,
  findClue,
  guard,
  isDone,
  newId,
  newToken,
  parseClientMsg,
  playerById,
  playerByToken,
  PROTOCOL_VERSION,
  scorerOf,
  reduce,
  roomCode,
  undoTarget,
  viewFor,
  type AppSettings,
  type CaptiveStatus,
  type ClientMsg,
  type Event,
  type EventPayload,
  type Game,
  type Id,
  type PlayerHealth,
  type Role,
  type Runtime,
  type ServerMsg,
  type SettingsPatch,
  type State,
} from '@quiz/shared'
import { Buzzer } from './buzzer'
import { Flow } from './flow'
import { cleanIp, isLoopback, lanIps } from './lan'
import { gameRev as revOfGame, type SessionFile, type Store } from './store'

interface Client {
  role: Role | null
  playerId?: Id
  token?: string // what this phone signed in with: after a merge (or its undo) it decides which player the phone is
  offered?: Id
  ip: string
  loopback: boolean
  isAlive: boolean
  userId?: Id // accounts: the signed-in user whose cookie opened this socket
  session?: string // accounts: hash of that sign-in session, so sign-out can close its sockets
  board?: boolean // a host socket that shows the board (/board?host=1)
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

/** Online (PUBLIC_URL) the host password is the only thing between the internet and the host screen. */
export const ONLINE_PIN_MIN = 8

/** Computed once per broadcast and shared by every client's runtime. */
interface SharedRuntime {
  ips: string[]
  lanIp: string
  wifi: Runtime['wifi']
  base: Omit<Runtime, 'wifi' | 'lockedUntil' | 'host'>
}

/** A dropped phone (Wi-Fi blip, screen lock) is not waited for forever, but not written off at once either. */
export const DISCONNECT_GRACE_MS = 5000

/** The live game: one session, its event log and state, the buzzer timing, and every connected screen. */
export class Hub {
  settings: AppSettings
  game: Game
  session: SessionFile
  events: Event[]
  state: State
  captive: CaptiveStatus = { dns: 'off', http: 'off' }
  readonly bootId = newId() // changes on every server start; phones reset their clock sync when it changes
  readonly buzzer: Buzzer
  readonly flow: Flow
  private boardHealth: { tier: 1 | 2 | 3; fps: number } | null = null
  private boardSocket: WebSocket | null = null // the socket that last reported boardHealth; its close clears it
  private clients = new Map<WebSocket, Client>()
  private health = new Map<Id, PlayerHealth>()
  private beat?: NodeJS.Timeout
  private graceTimers = new Map<Id, NodeJS.Timeout>() // per player: the everyone-answered re-check after a disconnect
  // shared by ws hello and the HTTP API. ponytail: global lock, not per-IP; a guesser can lock the real host out for
  // pinDelayMs at a time (loopback is exempt, but not online: there a guesser who keeps going blocks host sign-in and the
  // editor; per-visitor locks keyed on the proxy's forwarded address if that ever happens)
  pinLockUntil = 0
  private flushQueued = false
  private flushAll = false

  constructor(
    private store: Store,
    private port: () => number,
    readonly pinDelayMs = 1000,
    private graceMs = DISCONNECT_GRACE_MS,
    readonly publicUrl?: URL, // set = online mode: reached through a tunnel or proxy at this address
    private newRoom: () => string = roomCode, // several hubs in one server must not share a code: Tenants passes its own
    readonly owner?: Id, // set = accounts on: this is that user's hub, and only their cookie makes a host
  ) {
    this.settings = store.loadSettings()
    const games = store.listGames()
    const gameId = this.settings.lastGameId && games.includes(this.settings.lastGameId) ? this.settings.lastGameId : store.ensureSample()
    this.game = store.loadGame(gameId)
    const loaded = store.loadSession(gameId) ?? store.createSession(gameId, newRoom())
    this.session = loaded.session
    this.events = loaded.events
    this.state = reduce(this.game, this.events)
    this.buzzer = new Buzzer({
      game: () => this.game,
      state: () => this.state,
      events: () => this.events,
      append: (by, p) => this.append(by, p),
      // the worst recent link, jitter included, so the automatic lead covers jittery phones
      rtts: () =>
        this.connectedIds().flatMap((id) => {
          const h = this.health.get(id)
          return h ? [h.rttMs + h.jitterMs] : []
        }),
    })
    this.flow = new Flow({
      game: () => this.game,
      state: () => this.state,
      events: () => this.events,
      append: (by, p) => this.append(by, p),
      connectedScorers: () => [...new Set(this.connectedIds().flatMap((id) => (playerById(this.state, id) ? [scorerOf(this.game, this.state, id)] : [])))],
      optionsShownAt: () => this.buzzer.optionsShownAt,
    })
    // spec §10.5: the server clock restarted. A running timer comes back paused with what the wall clock says was left.
    // First: any other append runs flow.sync(), which would stop a timer it cannot time with nothing left.
    if (this.state.timer.status === 'running') this.append('server', { type: 'timerStop', remainingMs: this.flow.remainingMs() ?? undefined })
    const cur = this.state.current
    // an open buzz window comes back closed; buzzClose itself fixes #1 of an unjudged queue (a restart mid-grace)
    if (cur?.buzzOpen) this.append('server', { type: 'buzzClose' })
    // a window that was not open can still hold an unlocked queue (a clue closed mid-grace and reopened): lock it now
    else if (cur && !cur.buzzLocked && !isDone(cur) && currentAnswerer(cur)) this.append('server', { type: 'buzzLock' })
    this.buzzer.sync() // options shown → picks timed from now; afterSec re-armed for a clue that never opened
    this.flow.sync() // options auto-show re-armed from now
    if (this.settings.lastGameId !== gameId) this.saveSettings({ ...this.settings, lastGameId: gameId })
  }

  activeId(): Id {
    return this.game.id
  }

  private revOf?: { game: Game; rev: string }
  /** Changes whenever the active game's content does (also after an edit on disk and a restart). */
  gameRev(): string {
    if (this.revOf?.game !== this.game) this.revOf = { game: this.game, rev: revOfGame(this.game) }
    return this.revOf.rev
  }

  /**
   * Save a game. The active one only in the lobby: then it is re-reduced, timers re-synced and everyone re-sent a view.
   * `base` is the revision the caller edited from: an older one is refused, or that page would wipe out newer edits.
   */
  setGame(game: Game, base?: string): 'locked' | 'stale' | null {
    if (game.id !== this.game.id) {
      // a library game: nothing live to re-sync, but an older page must not wipe newer edits either
      if (base !== undefined && this.store.listGames().includes(game.id) && base !== revOfGame(this.store.loadGame(game.id))) return 'stale'
      this.store.saveGame(game)
      return null
    }
    if (this.state.phase !== 'lobby') return 'locked'
    if (base !== undefined && base !== this.gameRev()) return 'stale'
    this.store.saveGame(game)
    this.game = game
    this.state = reduce(game, this.events)
    this.buzzer.sync()
    this.flow.sync()
    this.broadcast()
    return null
  }

  /** Lobby or podium only: switch to game `id` in a new session that keeps the players, teams and room code. */
  openGame(id: Id): 'phase' | null {
    if (this.state.phase !== 'lobby' && this.state.phase !== 'podium') return 'phase'
    this.swap(id)
    return null
  }

  /** "Reset board and scores": the active game in a new session (archives the log), at any phase. */
  resetSession(): void {
    this.swap(this.game.id)
  }

  /**
   * Spec §11.1: the new log starts with the current teams and (non-kicked) players, same ids and tokens, so phones stay
   * joined under the same room code; scores start at 0. Each client's playerId stays valid, so a broadcast re-sends every view.
   */
  private swap(id: Id): void {
    const game = this.store.loadGame(id)
    const seed: EventPayload[] = [
      ...this.state.teams.map((team): EventPayload => ({ type: 'teamCreate', team })),
      ...this.state.players.map((player): EventPayload => ({ type: 'playerJoin', player })),
    ]
    const started = this.store.startSession(id, this.session.roomCode, seed)
    this.buzzer.close()
    this.flow.close()
    this.game = game
    this.session = started.session
    this.events = started.events
    this.state = reduce(game, this.events)
    this.buzzer.sync()
    this.flow.sync()
    if (this.settings.lastGameId !== id) this.saveSettings({ ...this.settings, lastGameId: id })
    this.broadcast()
  }

  lanIp(): string {
    const ips = lanIps()
    return this.settings.lanIp && ips.includes(this.settings.lanIp) ? this.settings.lanIp : (ips[0] ?? '127.0.0.1')
  }
  joinUrl(lanIp = this.lanIp()): string {
    return `${this.publicUrl?.origin ?? `http://${lanIp}:${this.port()}`}/play?room=${this.session.roomCode}`
  }
  /** The quiz Mac itself needs no PIN, but only on a home network: online, a tunnel on this Mac makes every visitor look local. */
  trustsLocal(addr: string | undefined): boolean {
    return !this.publicUrl && isLoopback(addr)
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

  /** Someone could be looking at this game right now: it has started, or a phone is in its lobby. */
  live(): boolean {
    return this.state.phase !== 'lobby' || this.connectedIds().length > 0
  }

  /**
   * A new room code for the running session: phones and boards on the old one are sent away, hosts stay.
   * shortcut: players who had joined stay in the list as disconnected; start a clean session instead if that confuses hosts.
   */
  changeRoom(code: string): void {
    this.session = this.store.setRoomCode(this.game.id, code)
    for (const [ws, c] of this.clients)
      if (c.role !== 'host') {
        this.error(ws, 'room')
        ws.close()
      }
    this.broadcast()
  }

  /** Sign-out: close the host sockets that were opened with that sign-in session. */
  dropSession(session: string): void {
    for (const [ws, c] of this.clients)
      if (c.session === session) {
        this.error(ws, 'signed-out')
        ws.close()
      }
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

  /** Take over one accepted socket: track it, read its messages, clean up when it closes. */
  accept(ws: WebSocket, req: IncomingMessage, who: { userId?: Id; session?: string } = {}): void {
    // online every phone arrives from the proxy's address, so an IP says nothing about who it is
    const ip = this.publicUrl ? '' : cleanIp(req.socket.remoteAddress)
    const c: Client = { role: null, ip, loopback: this.trustsLocal(req.socket.remoteAddress), isAlive: true, userId: who.userId, session: who.session }
    this.clients.set(ws, c)
    ws.on('pong', () => (c.isAlive = true))
    // stamp the receive time before any parsing: it bounds when a press can have happened (spec §5.4)
    ws.on('message', (data) => this.onMessage(ws, c, data.toString(), performance.now()))
    ws.on('error', () => {}) // ws emits 'error' for frames over maxPayload before closing; unhandled it would crash the server
    ws.on('close', () => {
      this.clients.delete(ws)
      if (c.playerId && !this.connectedIds().includes(c.playerId)) this.health.delete(c.playerId)
      if (ws === this.boardSocket) this.boardSocket = this.boardHealth = null // the broadcast below reaches the hosts
      if (c.playerId) this.afterDisconnect(c.playerId)
      if (c.role) this.broadcast()
    })
  }

  /** The last one still to answer may have left, but only for good if still gone after the grace. */
  private afterDisconnect(id: Id): void {
    clearTimeout(this.graceTimers.get(id))
    this.graceTimers.set(
      id,
      setTimeout(() => {
        this.graceTimers.delete(id)
        if (!this.connectedIds().includes(id)) this.flow.checkAllAnswered()
      }, this.graceMs).unref(), // sockets closed by close() must not keep a dead hub alive
    )
  }

  close(): void {
    clearInterval(this.beat)
    this.buzzer.close()
    this.flow.close()
    for (const t of this.graceTimers.values()) clearTimeout(t)
    this.graceTimers.clear()
    for (const ws of this.clients.keys()) ws.terminate()
    this.clients.clear()
  }

  /** Guard, append (fsync), replay, update buzzer timing, broadcast. Returns an error code, or null on success. */
  append(by: string, p: EventPayload): string | null {
    const err = guard(this.game, this.state, p, by)
    if (err) return err
    const e = { ...p, seq: this.events.length + 1, t: Date.now(), by } as Event
    this.store.appendEvent(this.game.id, e)
    this.events.push(e)
    this.state = reduce(this.game, this.events) // ponytail: full replay per event; events are human-paced
    this.buzzer.afterEvent(e)
    this.flow.afterEvent(e)
    this.broadcast()
    // spec §6.1: a clue with "shuffle" gets its option order once, when it first opens; the event keeps it across restarts and reopening
    if (p.type === 'open' && !this.state.current?.optionOrder) {
      const clue = findClue(this.game, p.clueId)?.clue
      const order = clue?.shuffle ? clue.options?.map((o) => o.id) : undefined
      if (order) {
        for (let i = order.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1))
          ;[order[i], order[j]] = [order[j]!, order[i]!]
        }
        this.append('server', { type: 'optionsOrder', order })
      }
    }
    return null
  }

  /** Schedule one view per client for the end of this tick: a buzz race can append several events at once. */
  broadcast(onlyHosts = false): void {
    if (!onlyHosts) this.flushAll = true
    if (this.flushQueued) return
    this.flushQueued = true
    queueMicrotask(() => this.flush())
  }

  private flush(): void {
    const onlyHosts = !this.flushAll
    this.flushQueued = this.flushAll = false
    try {
      const shared = this.sharedRuntime()
      for (const [ws, c] of this.clients) {
        if (!c.role || (onlyHosts && c.role !== 'host')) continue
        this.send(ws, { type: 'view', seq: this.events.length, ...this.snapshot(c, shared) })
      }
    } catch (e) {
      console.warn('[hub] broadcast failed:', e) // a microtask: outside onMessage's try/catch, so it would crash the server
    }
  }

  private sharedRuntime(): SharedRuntime {
    const ips = lanIps()
    const lanIp = this.settings.lanIp && ips.includes(this.settings.lanIp) ? this.settings.lanIp : (ips[0] ?? '127.0.0.1')
    return {
      ips,
      lanIp,
      wifi: this.settings.wifi && !this.publicUrl ? { ssid: this.settings.wifi.ssid, password: this.settings.wifi.password } : null,
      base: {
        bootId: this.bootId,
        roomCode: this.session.roomCode,
        lang: this.settings.language,
        joinUrl: this.joinUrl(lanIp),
        connected: this.connectedIds(),
        buzz: { openAt: this.buzzer.openAt, optionsShownAt: this.buzzer.optionsShownAt },
        buzzTest: this.buzzer.test,
        timer: { endsAt: this.flow.endsAt },
        glass: this.settings.glass,
        ...(this.owner ? { imageBase: `/u/${this.owner}` } : {}),
      },
    }
  }
  private runtime(c: Client, sh: SharedRuntime): Runtime {
    const rt: Runtime = {
      ...sh.base,
      wifi: c.role !== 'player' ? sh.wifi : null,
      lockedUntil: c.playerId ? this.buzzer.lockedUntilFor(c.playerId) : null,
    }
    if (c.role === 'host')
      rt.host = {
        lanIps: sh.ips,
        lanIp: sh.lanIp,
        port: this.port(),
        health: Object.fromEntries(this.health),
        settings: this.settings,
        gameRev: this.gameRev(),
        captive: this.captive,
        board: this.boardHealth,
        boards: [...this.clients.values()].filter((x) => x.role === 'board' || x.board).length,
      }
    return rt
  }
  private snapshot(c: Client, sh: SharedRuntime = this.sharedRuntime()) {
    return { view: viewFor(this.game, this.state, c.role!, c.playerId), runtime: this.runtime(c, sh) }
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

  private onMessage(ws: WebSocket, c: Client, raw: string, recv: number): void {
    try {
      this.dispatch(ws, c, raw, recv)
    } catch (e) {
      console.warn('[hub] message handler failed:', e)
      this.error(ws, 'internal')
    }
  }

  private dispatch(ws: WebSocket, c: Client, raw: string, recv: number): void {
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
      case 'buzz':
        if (c.role !== 'player' || !c.playerId) return this.error(ws, 'not-joined')
        // a press re-sent into the next clue must not count (as early, or at all)
        if (m.clueId !== undefined && m.clueId !== this.state.current?.clueId) return this.error(ws, 'stale')
        return this.pressResult(ws, c, this.buzzer.press(c.playerId, m.pressAt, m.uncertaintyMs, m.seq, recv))
      case 'pick':
        if (c.role !== 'player' || !c.playerId) return this.error(ws, 'not-joined')
        if (m.clueId !== undefined && m.clueId !== this.state.current?.clueId) return this.error(ws, 'stale')
        return this.pressResult(ws, c, this.buzzer.pick(c.playerId, m.optionId, m.pressAt, m.uncertaintyMs, recv))
      case 'wager': {
        if (c.role !== 'player' || !c.playerId) return this.error(ws, 'not-joined')
        const playerId = c.playerId
        let err: string | null = 'phase'
        if (this.state.current?.ddPlayerId) err = this.append(playerId, { type: 'ddWager', playerId, amount: m.amount })
        else if (this.state.final?.stage === 'category') err = this.append(playerId, { type: 'finalWager', playerId, amount: m.amount })
        return err ? this.error(ws, err) : undefined
      }
      case 'finalAnswer': {
        if (c.role !== 'player' || !c.playerId) return this.error(ws, 'not-joined')
        const err = this.append(c.playerId, { type: 'finalAnswer', playerId: c.playerId, text: m.text, optionId: m.optionId })
        return err ? this.error(ws, err) : undefined
      }
      case 'boardHealth':
        if (c.role !== 'board' && c.role !== 'host') return this.error(ws, 'forbidden') // the host may run the board (/board?host=1)
        this.boardHealth = { tier: m.tier, fps: m.fps }
        this.boardSocket = ws
        return this.broadcast(true)
      case 'buzzTest':
        if (c.role !== 'host') return this.error(ws, 'host-only')
        if (m.action !== 'off' && this.state.phase !== 'lobby') return this.error(ws, 'phase')
        this.buzzer.setTest(m.action)
        return this.broadcast()
      case 'newRoom':
        if (c.role !== 'host') return this.error(ws, 'host-only')
        if (this.state.phase !== 'lobby') return this.error(ws, 'phase')
        return this.changeRoom(this.newRoom())
      case 'cmd':
        return c.role === 'host' ? this.command(ws, m.cmd) : this.error(ws, 'host-only')
      case 'settings':
        return c.role === 'host' ? this.updateSettings(ws, m.patch) : this.error(ws, 'host-only')
      default: {
        const _exhaustive: never = m
        return _exhaustive
      }
    }
  }

  /** Report a refused press to that phone; an early one also refreshes its view so it can show the lockout. */
  private pressResult(ws: WebSocket, c: Client, err: string | null): void {
    if (err === null) {
      if (this.buzzer.test) this.broadcast() // buzzer-test presses change no events, so nothing else broadcasts them
      return
    }
    this.error(ws, err)
    if (err === 'early') this.send(ws, { type: 'view', seq: this.events.length, ...this.snapshot(c) })
  }

  private hello(ws: WebSocket, c: Client, m: Extract<ClientMsg, { type: 'hello' }>): void {
    const refuse = (code: string, message = code) => {
      this.error(ws, code, message)
      ws.close()
    }
    if (c.role) return this.error(ws, 'already-hello')
    if (m.v !== PROTOCOL_VERSION) return refuse('version', 'Please reload the page')
    if (m.role === 'host') {
      if (this.owner) {
        // accounts: the upgrade handler read the cookie; a room code or a PIN never makes a host
        if (c.userId !== this.owner) return refuse('signed-out')
      } else {
        const r = pinCheck(Date.now(), this.pinLockUntil, c.loopback, m.pin, this.settings.hostPin, this.pinDelayMs)
        this.pinLockUntil = r.lockUntil
        if (r.access !== 'ok') return refuse(r.access)
      }
    }
    if (m.role === 'player') {
      if (m.room?.toUpperCase() !== this.session.roomCode) return refuse('room', 'This game code is not running here')
      const p = m.token ? playerByToken(this.state, m.token) : undefined
      if (p) {
        c.playerId = p.id
        c.token = m.token
        if (p.ip !== c.ip) this.append('server', { type: 'playerToken', playerId: p.id, token: p.token, ip: c.ip })
      } else if (!this.publicUrl) {
        c.offered = this.state.players.find((x) => x.ip === c.ip && !this.connectedElsewhere(x.id, c.ip))?.id
      }
    }
    c.role = m.role
    if (m.role === 'host' && m.board) c.board = true
    this.welcome(ws, c)
    if (c.offered) this.send(ws, { type: 'resumeOffer', playerId: c.offered, name: playerById(this.state, c.offered)!.name })
    if (c.playerId) this.flow.checkAllAnswered()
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
    c.token = token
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
    c.token = token
    this.flow.checkAllAnswered()
    for (const [other, oc] of this.clients) if (other !== ws && oc.playerId === playerId && oc.ip === c.ip) other.terminate() // stale socket of the same phone
    this.welcome(ws, c, token)
  }

  private command(ws: WebSocket, cmd: EventPayload): void {
    if (cmd.type === 'buzzOpen') {
      const err = this.buzzer.open('host') // the server picks the lead, never the client
      if (err) this.error(ws, err)
      return
    }
    let p = cmd
    if (cmd.type === 'timerStop') p = { type: 'timerStop', remainingMs: this.flow.remainingMs() ?? undefined } // the server's clock, never the client's
    if (cmd.type === 'timerStart' && cmd.durationMs <= 0) p = { type: 'timerStart', durationMs: this.game.settings.timerSec * 1000 }
    if (cmd.type === 'undo') {
      const target = undoTarget(this.events) // never trust the client's targetSeq
      if (target === null) return this.error(ws, 'nothing-to-undo')
      p = { type: 'undo', targetSeq: target }
    }
    const err = this.append('host', p)
    if (err) return this.error(ws, err)
    if (p.type === 'playerKick') this.disconnectPlayer(p.playerId)
    if (p.type === 'playerMerge' || p.type === 'undo') this.rebind()
  }

  /** A merge (or its undo) changes which player a signed-in phone is: tell each phone that changed, or it shows a player who is gone. */
  private rebind(): void {
    for (const [ws, c] of this.clients) {
      const id = c.token ? playerByToken(this.state, c.token)?.id : undefined
      if (!c.token || id === c.playerId) continue
      c.playerId = id
      this.welcome(ws, c)
    }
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

  /** A language change outside the lobby refuses the whole patch: every screen switches at once, so not mid-game. */
  private updateSettings(ws: WebSocket, patch: SettingsPatch): void {
    if (patch.language && patch.language !== this.settings.language && this.state.phase !== 'lobby') return this.error(ws, 'locked-language')
    const next: AppSettings = { ...this.settings }
    if (patch.language) next.language = patch.language
    if (this.owner) {
      // accounts: the network, Wi-Fi, host PIN and captive portal belong to the server, not to one user's library
      if (patch.glass) next.glass = { ...next.glass, ...patch.glass }
      this.saveSettings(next)
      return this.broadcast()
    }
    if (patch.lanIp !== undefined) next.lanIp = patch.lanIp
    if (patch.wifi === null) delete next.wifi
    else if (patch.wifi) next.wifi = patch.wifi
    if (patch.hostPin === null) delete next.hostPin
    else if (patch.hostPin) next.hostPin = patch.hostPin
    if (this.publicUrl && (next.hostPin ?? '').length < ONLINE_PIN_MIN) return this.error(ws, 'short-pin')
    if (patch.captivePortal) next.captivePortal = patch.captivePortal
    if (patch.glass) next.glass = { ...next.glass, ...patch.glass }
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
