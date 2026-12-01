import { describe, expect, it } from 'vitest'
import type { PublicView } from '@quiz/shared'
import { host, hv, player, SimClient, sleep, useServer, type Msg } from './testServer'

const { boot, restart } = useServer()
const pv = (m: Msg<'view'>) => m.view as PublicView

describe('play mode over real sockets', () => {
  it('Daily Double: only the chosen player wagers, within ddMax; the host confirms', async () => {
    const s = await boot()
    const h = await host(s)
    const a = await player(s, 'Anna')
    const b = await player(s, 'Ben')
    h.send({ type: 'cmd', cmd: { type: 'gameStart' } }, 0)
    h.send({ type: 'cmd', cmd: { type: 'open', clueId: 'animals-300', ddPlayerId: a.id } }, 0)
    const av = await a.c.next('view', (m) => pv(m).current?.clueId === 'animals-300')
    expect(pv(av).current!.ddMax).toBeGreaterThanOrEqual(300)
    a.c.send({ type: 'wager', amount: 300 }, 0)
    await h.next('view', (m) => hv(m).state.current?.ddWager === 300)
    b.c.send({ type: 'wager', amount: 100 }, 0)
    expect((await b.c.next('error')).code).toBe('not-yours')
    h.send({ type: 'cmd', cmd: { type: 'ddConfirm' } }, 0)
    await h.next('view', (m) => hv(m).state.current?.ddConfirmed === true)
  })

  it('Final: wagers, an automatic timer, and answers close once everyone eligible answered', async () => {
    const s = await boot()
    const h = await host(s)
    const a = await player(s, 'Anna')
    const b = await player(s, 'Ben')
    h.send({ type: 'cmd', cmd: { type: 'gameStart' } }, 0)
    h.send({ type: 'cmd', cmd: { type: 'adjust', scorerId: a.id, delta: 400 } }, 0)
    h.send({ type: 'cmd', cmd: { type: 'adjust', scorerId: b.id, delta: 200 } }, 0)
    h.send({ type: 'cmd', cmd: { type: 'finalStart' } }, 0)
    await h.next('view', (m) => hv(m).state.final?.eligible.length === 2)
    a.c.send({ type: 'wager', amount: 300 }, 0)
    b.c.send({ type: 'wager', amount: 100 }, 0)
    await h.next('view', (m) => Object.keys(hv(m).state.final?.wagers ?? {}).length === 2)
    h.send({ type: 'cmd', cmd: { type: 'finalShowQuestion' } }, 0)
    await h.next('view', (m) => hv(m).state.final?.stage === 'question' && m.runtime.timer.endsAt !== null)
    a.c.send({ type: 'finalAnswer', text: 'Paris' }, 0)
    b.c.send({ type: 'finalAnswer', text: 'Rome' }, 0)
    await h.next('view', (m) => hv(m).state.final?.closed === true)
    expect(s.hub.events.at(-1)).toMatchObject({ type: 'answersClose', reason: 'all', by: 'server' })
    a.c.send({ type: 'finalAnswer', text: 'Again' }, 0)
    expect((await a.c.next('error')).code).toBe('phase')
  })

  it('refuses a buzz carrying another clue id as stale', async () => {
    const s = await boot()
    const h = await host(s)
    const p = await player(s, 'Anna')
    h.send({ type: 'cmd', cmd: { type: 'gameStart' } }, 0)
    h.send({ type: 'cmd', cmd: { type: 'open', clueId: 'space-100' } }, 0)
    h.send({ type: 'cmd', cmd: { type: 'buzzOpen', leadMs: 0 } }, 0)
    await h.next('view', (m) => m.runtime.buzz.openAt !== null)
    await sleep(450) // past any lead, so only the clue id can make it stale (pressAt is clamped to arrival)
    p.c.send({ type: 'buzz', pressAt: 1e12, uncertaintyMs: 1, seq: 1, clueId: 'space-300' }, 0)
    expect((await p.c.next('error')).code).toBe('stale')
    expect(s.hub.state.current!.queue).toEqual([])
    p.c.send({ type: 'buzz', pressAt: 1e12, uncertaintyMs: 1, seq: 2, clueId: 'space-100' }, 0)
    await h.next('view', (m) => hv(m).state.current?.queue.length === 1)
  })

  it('a host timerStop records the time left; a zero-length timerStart uses the game timer', async () => {
    const s = await boot({ timerSec: 15 })
    const h = await host(s)
    h.send({ type: 'cmd', cmd: { type: 'gameStart' } }, 0)
    h.send({ type: 'cmd', cmd: { type: 'open', clueId: 'space-100' } }, 0)
    h.send({ type: 'cmd', cmd: { type: 'timerStart', durationMs: 10_000 } }, 0)
    await h.next('view', (m) => m.runtime.timer.endsAt !== null)
    await sleep(100)
    h.send({ type: 'cmd', cmd: { type: 'timerStop' } }, 0)
    await h.next('view', (m) => hv(m).state.timer.status === 'stopped' && m.runtime.timer.endsAt === null)
    const stop = s.hub.events.at(-1)!
    expect(stop.type).toBe('timerStop')
    const left = stop.type === 'timerStop' ? stop.remainingMs! : -1
    expect(left).toBeGreaterThan(0)
    expect(left).toBeLessThan(10_000)
    h.send({ type: 'cmd', cmd: { type: 'timerStart', durationMs: 0 } }, 0)
    await h.next('view', (m) => hv(m).state.timer.status === 'running')
    expect(s.hub.state.timer.durationMs).toBe(15_000)
  })

  it('a restart pauses a running timer with the time it had left', async () => {
    const s = await boot()
    const h = await host(s)
    h.send({ type: 'cmd', cmd: { type: 'gameStart' } }, 0)
    h.send({ type: 'cmd', cmd: { type: 'open', clueId: 'space-100' } }, 0)
    h.send({ type: 'cmd', cmd: { type: 'timerStart', durationMs: 20_000 } }, 0)
    await h.next('view', (m) => m.runtime.timer.endsAt !== null)
    const s2 = await restart()
    expect(s2.hub.state.timer.status).toBe('stopped')
    expect(s2.hub.state.timer.remainingMs).toBeGreaterThan(15_000)
    expect(s2.hub.state.timer.remainingMs).toBeLessThanOrEqual(20_000)
  })

  it('boardHealth from the board reaches hosts only, and clears when the board leaves', async () => {
    const s = await boot()
    const h = await host(s)
    const board = await SimClient.open(s.port)
    board.send({ type: 'hello', v: 1, role: 'board' }, 0)
    await board.next('welcome')
    board.send({ type: 'boardHealth', tier: 2, fps: 48 }, 0)
    const v = await h.next('view', (m) => m.runtime.host?.board != null)
    expect(v.runtime.host!.board).toEqual({ tier: 2, fps: 48 })
    h.send({ type: 'cmd', cmd: { type: 'gameStart' } }, 0)
    const bv = await board.next('view')
    expect(bv.runtime.host).toBeUndefined()
    const p = await player(s, 'Anna')
    p.c.send({ type: 'boardHealth', tier: 1, fps: 60 }, 0)
    expect((await p.c.next('error')).code).toBe('forbidden')
    board.ws.close()
    await h.next('view', (m) => m.runtime.host?.board === null)
  })

  it('after a merge both phones play on as the surviving player, across a reconnect', async () => {
    const s = await boot()
    const h = await host(s)
    const a = await player(s, 'Anna')
    const b = await player(s, 'Ben')
    const annaToken = s.hub.state.players.find((p) => p.id === a.id)!.token
    h.send({ type: 'cmd', cmd: { type: 'playerMerge', from: b.id, into: a.id } }, 0)
    // Ben's phone is told who it is now, instead of pointing at a player who no longer exists
    expect((await b.c.next('welcome')).you.playerId).toBe(a.id)
    // Anna's own phone reloads: its saved token still signs it in
    a.c.ws.close()
    const c = await SimClient.open(s.port)
    c.send({ type: 'hello', v: 1, role: 'player', room: s.hub.session.roomCode, token: annaToken }, 0)
    expect((await c.next('welcome')).you.playerId).toBe(a.id)
    // undoing the merge gives Ben's phone its own player back
    h.send({ type: 'cmd', cmd: { type: 'undo', targetSeq: 1 } }, 0)
    expect((await b.c.next('welcome')).you.playerId).toBe(b.id)
  })

  it('restarting the timer after it ran out lets the remaining players vote', async () => {
    const s = await boot({ timerSec: 1 })
    const h = await host(s)
    const a = await player(s, 'Anna')
    await a.c.warmUp(10)
    h.send({ type: 'cmd', cmd: { type: 'gameStart' } }, 0)
    h.send({ type: 'cmd', cmd: { type: 'open', clueId: 'space-200' } }, 0)
    h.send({ type: 'cmd', cmd: { type: 'optionsShow' } }, 0)
    await h.next('view', (m) => hv(m).state.current?.answersClosed === true, 4000) // the 1 s timer ran out
    a.c.send({ type: 'pick', optionId: 'b', pressAt: a.c.serverTime(), uncertaintyMs: 1 }, 0)
    expect((await a.c.next('error')).code).toBe('closed')
    h.send({ type: 'cmd', cmd: { type: 'timerStart', durationMs: 0 } }, 0)
    await a.c.next('view', (m) => pv(m).current?.answersClosed === false)
    a.c.send({ type: 'pick', optionId: 'b', pressAt: a.c.serverTime(), uncertaintyMs: 1 }, 0)
    await h.next('view', (m) => hv(m).state.current?.picks.length === 1)
  })

  describe('a dropped phone and "everyone answered"', () => {
    const setup = async (graceMs: number) => {
      const s = await boot({}, graceMs)
      const h = await host(s)
      const a = await player(s, 'Anna')
      const b = await player(s, 'Ben')
      await a.c.warmUp(10)
      h.send({ type: 'cmd', cmd: { type: 'gameStart' } }, 0)
      h.send({ type: 'cmd', cmd: { type: 'open', clueId: 'space-200' } }, 0)
      h.send({ type: 'cmd', cmd: { type: 'optionsShow' } }, 0)
      const ov = await h.next('view', (m) => m.runtime.buzz.optionsShownAt !== null)
      await sleep(Math.max(0, ov.runtime.buzz.optionsShownAt! + 50 - a.c.serverTime()))
      a.c.send({ type: 'pick', optionId: 'b', pressAt: a.c.serverTime(), uncertaintyMs: 1 }, 0)
      await h.next('view', (m) => (hv(m).state.current?.picks.length ?? 0) === 1)
      return { s, h, a, b }
    }
    const closes = (s: { hub: { events: { type: string }[] } }) => s.hub.events.filter((e) => e.type === 'answersClose').length

    it('does not close answers when the last one to answer blips away and back within the grace', async () => {
      const { s, b } = await setup(400)
      const token = s.hub.state.players[1]!.token
      b.c.ws.close()
      await sleep(100)
      expect(closes(s)).toBe(0)
      const c = await SimClient.open(s.port)
      c.send({ type: 'hello', v: 1, role: 'player', room: s.hub.session.roomCode, token }, 0)
      await c.next('welcome')
      await sleep(600)
      expect(closes(s)).toBe(0)
    })

    it('closes answers once the last one to answer stays away past the grace', async () => {
      const { s, h, b } = await setup(150)
      b.c.ws.close()
      await h.next('view', (m) => hv(m).state.current?.answersClosed === true)
      expect(s.hub.events.at(-1)).toMatchObject({ type: 'answersClose', reason: 'all' })
    })

    it('closes answers when the last one to answer is kicked', async () => {
      const { s, h, b } = await setup(5000)
      h.send({ type: 'cmd', cmd: { type: 'playerKick', playerId: b.id } }, 0)
      await h.next('view', (m) => hv(m).state.current?.answersClosed === true)
      expect(s.hub.events.at(-1)).toMatchObject({ type: 'answersClose', reason: 'all' })
    })
  })
})
