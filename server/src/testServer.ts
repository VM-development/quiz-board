import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'
import { afterAll, afterEach } from 'vitest'
import WebSocket from 'ws'
import { ClockSync, type ClientMsg, type HostView, type ServerMsg, type Settings } from '@quiz/shared'
import { startServer, type RunningServer } from './main'
import { Store } from './store'

export type Msg<T extends ServerMsg['type']> = Extract<ServerMsg, { type: T }>
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** A WebSocket client with its own skewed clock and an injected network delay in each direction. */
export class SimClient {
  msgs: ServerMsg[] = []
  sync = new ClockSync()
  private wake: (() => void)[] = []
  constructor(
    readonly ws: WebSocket,
    readonly skew: number,
    readonly delay: () => number,
  ) {
    ws.on('message', (d) => {
      const m = JSON.parse(d.toString()) as ServerMsg
      setTimeout(() => {
        if (m.type === 'pong') this.sync.add({ t0: m.t0, ts: m.ts, t1: this.clock() })
        else this.msgs.push(m)
        this.wake.splice(0).forEach((w) => w())
      }, this.delay())
    })
  }
  static open(port: number, skew = 0, delay: () => number = () => 0): Promise<SimClient> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`)
      const c = new SimClient(ws, skew, delay)
      ws.once('open', () => resolve(c))
      ws.once('error', reject)
    })
  }
  clock(): number {
    return performance.now() + this.skew
  }
  serverTime(): number {
    return this.clock() + this.sync.estimate()!.offset
  }
  send(m: ClientMsg | Record<string, unknown>, upMs = this.delay()): void {
    setTimeout(() => this.ws.send(JSON.stringify(m)), upMs)
  }
  async warmUp(n = 40): Promise<void> {
    for (let i = 0; i < n; i++) {
      this.send({ type: 'ping', t0: this.clock() })
      await sleep(25)
    }
    await sleep(400)
  }
  async next<T extends ServerMsg['type']>(type: T, pred: (m: Msg<T>) => boolean = () => true, timeout = 3000): Promise<Msg<T>> {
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
}

/** A real server on port 0 per test (data in a temp dir), closed after each test. Call once at the top of a test file. */
export function useServer() {
  const webDir = mkdtempSync(join(tmpdir(), 'quiz-web-'))
  writeFileSync(join(webDir, 'index.html'), '<!doctype html><title>Quiz</title>')
  afterAll(() => rmSync(webDir, { recursive: true, force: true }))

  let dir = ''
  let srv: RunningServer | undefined
  afterEach(async () => {
    await srv?.close()
    srv = undefined
    rmSync(dir, { recursive: true, force: true })
  })

  async function boot(settings: Partial<Settings> = {}, graceMs?: number): Promise<RunningServer> {
    dir = mkdtempSync(join(tmpdir(), 'quiz-buzz-'))
    const st = new Store(dir)
    st.ensureSample()
    const g = st.loadGame('sample')
    st.saveGame({ ...g, settings: { ...g.settings, ...settings } })
    st.close()
    srv = await startServer({ dataDir: dir, webDir, port: 0, captive: false, graceMs })
    return srv
  }
  const restart = async () => {
    await srv!.close()
    srv = await startServer({ dataDir: dir, webDir, port: 0, captive: false })
    return srv
  }
  return { boot, restart }
}

export async function host(s: RunningServer): Promise<SimClient> {
  const h = await SimClient.open(s.port)
  h.send({ type: 'hello', v: 1, role: 'host' }, 0)
  await h.next('welcome')
  return h
}
export async function player(s: RunningServer, name: string, skew = 0, delay: () => number = () => 0) {
  const c = await SimClient.open(s.port, skew, delay)
  c.send({ type: 'hello', v: 1, role: 'player', room: s.hub.session.roomCode })
  await c.next('welcome')
  c.send({ type: 'join', name, color: '#ef4444' })
  const w = await c.next('welcome', (m) => !!m.you.playerId)
  return { c, id: w.you.playerId! }
}
export const hv = (m: Msg<'view'>) => m.view as HostView
