import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'
import { afterAll, afterEach, describe, expect, it } from 'vitest'
import WebSocket from 'ws'
import { ClockSync, type ClientMsg, type HostView, type ServerMsg, type Settings } from '@quiz/shared'
import { startServer, type RunningServer } from './main'
import { Store } from './store'

type Msg<T extends ServerMsg['type']> = Extract<ServerMsg, { type: T }>
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** A WebSocket client with its own skewed clock and an injected network delay in each direction. */
class SimClient {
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

async function boot(settings: Partial<Settings> = {}): Promise<RunningServer> {
  dir = mkdtempSync(join(tmpdir(), 'quiz-buzz-'))
  const st = new Store(dir)
  st.ensureSample()
  const g = st.loadGame('sample')
  st.saveGame({ ...g, settings: { ...g.settings, ...settings } })
  st.close()
  srv = await startServer({ dataDir: dir, webDir, port: 0, captive: false })
  return srv
}
const restart = async () => {
  await srv!.close()
  srv = await startServer({ dataDir: dir, webDir, port: 0, captive: false })
  return srv
}

async function host(s: RunningServer): Promise<SimClient> {
  const h = await SimClient.open(s.port)
  h.send({ type: 'hello', v: 1, role: 'host' }, 0)
  await h.next('welcome')
  return h
}
async function player(s: RunningServer, name: string, skew = 0, delay: () => number = () => 0) {
  const c = await SimClient.open(s.port, skew, delay)
  c.send({ type: 'hello', v: 1, role: 'player', room: s.hub.session.roomCode })
  await c.next('welcome')
  c.send({ type: 'join', name, color: '#ef4444' })
  const w = await c.next('welcome', (m) => !!m.you.playerId)
  return { c, id: w.you.playerId! }
}
const hv = (m: Msg<'view'>) => m.view as HostView

describe('buzzer engine over real sockets', () => {
  it('ranks by corrected press time, not arrival, under ±500 ms skew and 0–150 ms delay', async () => {
    const s = await boot({ graceMs: 400 })
    const rnd = mulberry32(7)
    const h = await host(s)
    const phones: Awaited<ReturnType<typeof player>>[] = []
    for (const [i, skew] of [500, -500, 250].entries()) phones.push(await player(s, `P${i}`, skew, () => rnd() * 150))
    await Promise.all(phones.map((p) => p.c.warmUp()))
    h.send({ type: 'cmd', cmd: { type: 'gameStart' } }, 0)
    let checked = 0
    for (const [round, clueId] of ['space-100', 'space-300', 'space-500', 'animals-100', 'food-100'].entries()) {
      h.send({ type: 'cmd', cmd: { type: 'open', clueId } }, 0)
      h.send({ type: 'cmd', cmd: { type: 'buzzOpen', leadMs: 0 } }, 0)
      const v = await h.next('view', (m) => hv(m).state.current?.clueId === clueId && m.runtime.buzz.openAt !== null)
      const openAt = v.runtime.buzz.openAt!
      const order = [0, 1, 2].sort(() => rnd() - 0.5)
      const trueAt: number[] = []
      await Promise.all(
        order.map(
          (pi, k) =>
            new Promise<void>((resolve) => {
              setTimeout(
                () => {
                  const p = phones[pi]!
                  trueAt[pi] = performance.now()
                  // the first presser's message travels slowest, so arrival order is the reverse of press order
                  p.c.send({ type: 'buzz', pressAt: p.c.serverTime(), uncertaintyMs: p.c.sync.estimate()!.uncertainty, seq: round + 1 }, 140 - k * 70)
                  resolve()
                },
                Math.max(0, openAt + 300 + k * 20 - performance.now()),
              )
            }),
        ),
      )
      const locked = await h.next('view', (m) => {
        const cur = hv(m).state.current
        return cur?.clueId === clueId && cur.buzzLocked && cur.queue.length === 3
      })
      const byTime = [0, 1, 2].sort((a, b) => trueAt[a]! - trueAt[b]!)
      const gaps = byTime.slice(1).map((pi, i) => trueAt[pi]! - trueAt[byTime[i]!]!)
      if (Math.min(...gaps) >= 15) {
        // only judge rounds where the timers really fired ≥ 15 ms apart (an overloaded event loop can bunch them)
        expect(hv(locked).state.current!.queue.map((q) => q.playerId)).toEqual(byTime.map((i) => phones[i]!.id))
        checked++
      }
      h.send({ type: 'cmd', cmd: { type: 'close' } }, 0)
      await h.next('view', (m) => hv(m).state.current === null)
    }
    expect(checked).toBeGreaterThanOrEqual(3)
  }, 30_000)

  it('locks out an early press, refuses a press inside the lockout, then accepts', async () => {
    const s = await boot({ earlyBuzzLockoutMs: 250, graceMs: 50, buzzLeadMs: 100 })
    const h = await host(s)
    const p = await player(s, 'Anna')
    await p.c.warmUp(10)
    h.send({ type: 'cmd', cmd: { type: 'gameStart' } }, 0)
    h.send({ type: 'cmd', cmd: { type: 'open', clueId: 'space-100' } }, 0)
    await h.next('view', (m) => hv(m).state.current?.clueId === 'space-100')
    const early = p.c.serverTime()
    p.c.send({ type: 'buzz', pressAt: early, uncertaintyMs: 1, seq: 1 }, 0)
    expect((await p.c.next('error')).code).toBe('early')
    const lv = await p.c.next('view', (m) => m.runtime.lockedUntil !== null)
    expect(lv.runtime.lockedUntil!).toBeCloseTo(early + 250, -1)
    h.send({ type: 'cmd', cmd: { type: 'buzzOpen', leadMs: 0 } }, 0)
    const ov = await h.next('view', (m) => m.runtime.buzz.openAt !== null)
    const openAt = ov.runtime.buzz.openAt!
    await sleep(Math.max(0, openAt + 10 - p.c.serverTime()))
    p.c.send({ type: 'buzz', pressAt: p.c.serverTime(), uncertaintyMs: 1, seq: 2 }, 0)
    expect((await p.c.next('error')).code).toBe('locked')
    await sleep(Math.max(0, early + 300 - p.c.serverTime()))
    p.c.send({ type: 'buzz', pressAt: p.c.serverTime(), uncertaintyMs: 1, seq: 3 }, 0)
    await h.next('view', (m) => hv(m).state.current?.queue.length === 1)
  }, 15_000)

  it('rejects a stale press', async () => {
    const s = await boot()
    const h = await host(s)
    const p = await player(s, 'Anna')
    await p.c.warmUp(10)
    h.send({ type: 'cmd', cmd: { type: 'gameStart' } }, 0)
    h.send({ type: 'cmd', cmd: { type: 'open', clueId: 'space-100' } }, 0)
    h.send({ type: 'cmd', cmd: { type: 'buzzOpen', leadMs: 0 } }, 0)
    await h.next('view', (m) => m.runtime.buzz.openAt !== null)
    await sleep(300)
    p.c.send({ type: 'buzz', pressAt: p.c.serverTime() - 5000, uncertaintyMs: 1, seq: 1 }, 0)
    expect((await p.c.next('error')).code).toBe('stale')
  })

  it('a restart closes an open buzz window but keeps the queue, and changes the boot id', async () => {
    const s = await boot({ graceMs: 50 })
    const h = await host(s)
    const p = await player(s, 'Anna')
    await p.c.warmUp(10)
    h.send({ type: 'cmd', cmd: { type: 'gameStart' } }, 0)
    h.send({ type: 'cmd', cmd: { type: 'open', clueId: 'space-100' } }, 0)
    h.send({ type: 'cmd', cmd: { type: 'buzzOpen', leadMs: 0 } }, 0)
    const ov = await h.next('view', (m) => m.runtime.buzz.openAt !== null)
    await sleep(Math.max(0, ov.runtime.buzz.openAt! + 50 - p.c.serverTime()))
    p.c.send({ type: 'buzz', pressAt: p.c.serverTime(), uncertaintyMs: 1, seq: 1 }, 0)
    await h.next('view', (m) => hv(m).state.current?.queue.length === 1 && hv(m).state.current!.buzzLocked)
    const oldBoot = s.hub.bootId
    const s2 = await restart()
    const h2 = await host(s2)
    expect(s2.hub.bootId).not.toBe(oldBoot)
    expect(s2.hub.state.current!.buzzOpen).toBe(false)
    expect(s2.hub.state.current!.queue).toHaveLength(1)
    expect(s2.hub.events.at(-1)!.type).toBe('buzzClose')
    h2.ws.close()
  })

  it('a restart during the grace window fixes #1', async () => {
    const s = await boot({ graceMs: 5000 })
    const h = await host(s)
    const p = await player(s, 'Anna')
    await p.c.warmUp(10)
    h.send({ type: 'cmd', cmd: { type: 'gameStart' } }, 0)
    h.send({ type: 'cmd', cmd: { type: 'open', clueId: 'space-100' } }, 0)
    h.send({ type: 'cmd', cmd: { type: 'buzzOpen', leadMs: 0 } }, 0)
    const ov = await h.next('view', (m) => m.runtime.buzz.openAt !== null)
    await sleep(Math.max(0, ov.runtime.buzz.openAt! + 50 - p.c.serverTime()))
    p.c.send({ type: 'buzz', pressAt: p.c.serverTime(), uncertaintyMs: 1, seq: 1 }, 0)
    await h.next('view', (m) => hv(m).state.current?.queue.length === 1)
    expect(s.hub.state.current!.buzzLocked).toBe(false)
    const s2 = await restart()
    expect(s2.hub.state.current!.buzzLocked).toBe(true)
    expect(s2.hub.state.current!.buzzOpen).toBe(false)
  })

  it('after a restart with MC options shown, a pick is accepted with no host action', async () => {
    const s = await boot()
    const h = await host(s)
    const { id } = await player(s, 'Anna')
    const token = s.hub.state.players[0]!.token
    h.send({ type: 'cmd', cmd: { type: 'gameStart' } }, 0)
    h.send({ type: 'cmd', cmd: { type: 'open', clueId: 'space-200' } }, 0)
    h.send({ type: 'cmd', cmd: { type: 'optionsShow' } }, 0)
    await h.next('view', (m) => m.runtime.buzz.optionsShownAt !== null)
    const s2 = await restart()
    const n = s2.hub.events.length
    const h2 = await host(s2)
    // the same phone comes back by token: nothing is appended, so only the restart itself can arm picks
    const c = await SimClient.open(s2.port)
    c.send({ type: 'hello', v: 1, role: 'player', room: s2.hub.session.roomCode, token }, 0)
    expect((await c.next('welcome')).you.playerId).toBe(id)
    await c.warmUp(10)
    c.send({ type: 'pick', optionId: 'b', pressAt: c.serverTime(), uncertaintyMs: 1 }, 0)
    await h2.next('view', (m) => (hv(m).state.current?.picks.length ?? 0) === 1)
    expect(s2.hub.events.length).toBe(n + 1)
  })

  it('reopens after a wrong answer when afterWrong is "reopen"', async () => {
    const s = await boot({ afterWrong: 'reopen', graceMs: 50 })
    const h = await host(s)
    const p = await player(s, 'Anna')
    await p.c.warmUp(10)
    h.send({ type: 'cmd', cmd: { type: 'gameStart' } }, 0)
    h.send({ type: 'cmd', cmd: { type: 'open', clueId: 'space-100' } }, 0)
    h.send({ type: 'cmd', cmd: { type: 'buzzOpen', leadMs: 0 } }, 0)
    const ov = await h.next('view', (m) => m.runtime.buzz.openAt !== null)
    const firstOpen = ov.runtime.buzz.openAt!
    await sleep(Math.max(0, firstOpen + 50 - p.c.serverTime()))
    p.c.send({ type: 'buzz', pressAt: p.c.serverTime(), uncertaintyMs: 1, seq: 1 }, 0)
    await h.next('view', (m) => hv(m).state.current?.queue.length === 1)
    h.send({ type: 'cmd', cmd: { type: 'wrong', playerId: p.id } }, 0)
    const rv = await h.next('view', (m) => hv(m).state.current?.queue.length === 0 && (m.runtime.buzz.openAt ?? 0) > firstOpen)
    expect(hv(rv).state.current!.buzzOpen).toBe(true)
  })

  it('opens automatically when the clue appears (onClue)', async () => {
    const s = await boot({ buzzOpenMode: { kind: 'onClue' } })
    const h = await host(s)
    h.send({ type: 'cmd', cmd: { type: 'gameStart' } }, 0)
    h.send({ type: 'cmd', cmd: { type: 'open', clueId: 'space-100' } }, 0)
    await h.next('view', (m) => hv(m).state.current?.buzzOpen === true && m.runtime.buzz.openAt !== null)
  })

  it('times an Everyone-answers pick from when options were shown', async () => {
    const s = await boot()
    const h = await host(s)
    const p = await player(s, 'Anna')
    await p.c.warmUp(10)
    h.send({ type: 'cmd', cmd: { type: 'gameStart' } }, 0)
    h.send({ type: 'cmd', cmd: { type: 'open', clueId: 'space-200' } }, 0)
    h.send({ type: 'cmd', cmd: { type: 'optionsShow' } }, 0)
    const ov = await h.next('view', (m) => m.runtime.buzz.optionsShownAt !== null)
    const shown = ov.runtime.buzz.optionsShownAt!
    await sleep(Math.max(0, shown + 150 - p.c.serverTime()))
    p.c.send({ type: 'pick', optionId: 'b', pressAt: shown + 100, uncertaintyMs: 1 }, 0)
    const pv = await h.next('view', (m) => (hv(m).state.current?.picks.length ?? 0) === 1)
    expect(hv(pv).state.current!.picks[0]!.elapsedMs).toBe(100)
  })

  it('runs the buzzer test in the lobby without writing events', async () => {
    const s = await boot()
    const h = await host(s)
    const p = await player(s, 'Anna')
    await p.c.warmUp(10)
    const n = s.hub.events.length
    h.send({ type: 'buzzTest', action: 'on' }, 0)
    h.send({ type: 'buzzTest', action: 'arm' }, 0)
    const tv = await h.next('view', (m) => m.runtime.buzzTest?.openAt != null)
    const openAt = tv.runtime.buzzTest!.openAt!
    await sleep(Math.max(0, openAt + 80 - p.c.serverTime()))
    p.c.send({ type: 'buzz', pressAt: p.c.serverTime(), uncertaintyMs: 1, seq: 1 }, 0)
    const pv = await h.next('view', (m) => m.runtime.buzzTest?.presses.length === 1)
    expect(pv.runtime.buzzTest!.presses[0]!.playerId).toBe(p.id)
    expect(s.hub.events.length).toBe(n)
    h.send({ type: 'cmd', cmd: { type: 'gameStart' } }, 0) // starting the game ends a test that is still on
    await h.next('view', (m) => hv(m).state.phase === 'board' && m.runtime.buzzTest === null)
    h.send({ type: 'buzzTest', action: 'on' }, 0)
    expect((await h.next('error')).code).toBe('phase')
  })
})
