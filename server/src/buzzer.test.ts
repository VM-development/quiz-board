import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EventPayload, Settings } from '@quiz/shared'
import { Log, testGame } from '../../shared/src/testing'
import { Buzzer } from './buzzer'

/** A Buzzer over an in-memory event log (guarded like the hub), with a manual server clock. */
function rig(settings: Partial<Settings> = {}, pre?: (l: Log) => void, start = true) {
  const l = new Log(testGame(settings)).join('Anna', 'Ben', 'Chris', 'Dan')
  if (start) l.host({ type: 'gameStart' })
  pre?.(l)
  let t = 10_000
  const append = (by: string, p: EventPayload): string | null => {
    try {
      l.add(by, p)
    } catch (e) {
      return (e as Error).message.split(': ').pop() ?? 'error'
    }
    b.afterEvent(l.events.at(-1)!)
    return null
  }
  const b: Buzzer = new Buzzer({ game: () => l.game, state: () => l.state, events: () => l.events, rtts: () => [40, 80], now: () => t, append })
  const undo = () => {
    l.undo()
    b.afterEvent(l.events.at(-1)!)
  }
  return { l, b, host: (p: EventPayload) => append('host', p), undo, advance: (ms: number) => (t += ms), now: () => t }
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('Buzzer', () => {
  it('opens after an auto lead of 1.2 × worst RTT, at least 150 ms', () => {
    const r = rig()
    r.host({ type: 'open', clueId: 'open100' })
    expect(r.b.open('host')).toBeNull()
    expect(r.b.openAt).toBe(r.now() + 150)
    const e = r.l.events.at(-1)!
    expect(e.type === 'buzzOpen' && e.leadMs).toBe(150)
  })

  it('uses a fixed lead when configured', () => {
    const r = rig({ buzzLeadMs: 250 })
    r.host({ type: 'open', clueId: 'open100' })
    r.b.open('host')
    expect(r.b.openAt).toBe(r.now() + 250)
  })

  it('ranks by reaction time; a press claiming a time after its arrival is clamped', () => {
    const r = rig()
    r.host({ type: 'open', clueId: 'open100' })
    r.b.open('host')
    const openAt = r.b.openAt!
    expect(r.b.press('p1', openAt + 300, 4, 1, openAt + 350)).toBeNull()
    expect(r.b.press('p2', openAt + 900, 4, 1, openAt + 280)).toBeNull()
    expect(r.l.state.current!.queue.map((q) => [q.playerId, q.reactionMs])).toEqual([
      ['p2', 280],
      ['p1', 300],
    ])
  })

  it('locks out an early press, refuses presses inside the lockout, then accepts', () => {
    const r = rig({ earlyBuzzLockoutMs: 250 })
    r.host({ type: 'open', clueId: 'open100' })
    expect(r.b.press('p1', r.now(), 4, 1, r.now())).toBe('early')
    expect(r.b.lockedUntilFor('p1')).toBe(r.now() + 250)
    r.b.open('host') // openAt = now + 150
    const openAt = r.b.openAt!
    expect(r.b.press('p1', openAt + 10, 4, 2, openAt + 20)).toBe('locked')
    expect(r.b.press('p1', r.now() + 300, 4, 3, r.now() + 310)).toBeNull()
    expect(r.l.state.current!.queue).toHaveLength(1)
  })

  it('a zero lockout disables early-buzz locking', () => {
    const r = rig({ earlyBuzzLockoutMs: 0 })
    r.host({ type: 'open', clueId: 'open100' })
    expect(r.b.press('p1', r.now(), 4, 1, r.now())).toBe('early')
    r.b.open('host')
    expect(r.b.press('p1', r.b.openAt! + 1, 4, 2, r.b.openAt! + 5)).toBeNull()
  })

  it('rejects stale presses and presses with no open clue', () => {
    const r = rig()
    expect(r.b.press('p1', 0, 4, 1, 100)).toBe('closed')
    r.host({ type: 'open', clueId: 'open100' })
    r.b.open('host')
    expect(r.b.press('p1', r.b.openAt! + 100, 4, 1, r.b.openAt! + 2600)).toBe('stale')
  })

  it('ignores a repeated (player, seq): a press re-sent after a reconnect', () => {
    const r = rig()
    r.host({ type: 'open', clueId: 'open100' })
    r.b.open('host')
    const n = r.l.events.length
    expect(r.b.press('p1', r.b.openAt! + 100, 4, 77, r.b.openAt! + 120)).toBeNull()
    expect(r.b.press('p1', r.b.openAt! + 100, 4, 77, r.b.openAt! + 400)).toBeNull()
    expect(r.l.events.length).toBe(n + 1)
  })

  it('locks #1 after the grace window; a later, faster press is flagged late at #2', () => {
    const r = rig({ graceMs: 300 })
    r.host({ type: 'open', clueId: 'open100' })
    r.b.open('host')
    const openAt = r.b.openAt!
    r.b.press('p1', openAt + 400, 4, 1, openAt + 450)
    vi.advanceTimersByTime(299)
    expect(r.l.state.current!.buzzLocked).toBe(false)
    vi.advanceTimersByTime(1)
    expect(r.l.state.current!.buzzLocked).toBe(true)
    r.b.press('p2', openAt + 380, 4, 1, openAt + 700)
    expect(r.l.state.current!.queue.map((q) => [q.playerId, q.late])).toEqual([
      ['p1', false],
      ['p2', true],
    ])
  })

  it('reopens with a fresh lead after a wrong answer when afterWrong is "reopen"', () => {
    const r = rig({ afterWrong: 'reopen' })
    r.host({ type: 'open', clueId: 'open100' })
    r.b.open('host')
    r.b.press('p1', r.b.openAt! + 200, 4, 1, r.b.openAt! + 210)
    r.advance(1000)
    r.host({ type: 'wrong', playerId: 'p1' })
    expect(r.l.events.at(-1)!.type).toBe('buzzOpen')
    expect(r.b.openAt).toBe(r.now() + 150)
    expect(r.l.state.current!.queue).toEqual([])
  })

  it('keeps buzzers open after a wrong answer in queue mode', () => {
    const r = rig({ afterWrong: 'queue' })
    r.host({ type: 'open', clueId: 'open100' })
    r.b.open('host')
    const openAt = r.b.openAt
    r.b.press('p1', openAt! + 200, 4, 1, openAt! + 210)
    r.host({ type: 'wrong', playerId: 'p1' })
    expect(r.l.events.at(-1)!.type).toBe('wrong')
    expect(r.b.openAt).toBe(openAt)
  })

  it('opens when the clue appears (onClue), but not for Everyone-answers MC or a Daily Double', () => {
    const r = rig({ buzzOpenMode: { kind: 'onClue' } })
    r.host({ type: 'open', clueId: 'open100' })
    expect(r.l.state.current!.buzzOpen).toBe(true)
    expect(r.b.openAt).toBe(r.now() + 150)
    r.host({ type: 'close' })
    r.host({ type: 'open', clueId: 'all200' })
    expect(r.l.state.current!.buzzOpen).toBe(false)
    r.host({ type: 'close' })
    r.host({ type: 'open', clueId: 'dd200', ddPlayerId: 'p1' })
    expect(r.l.state.current!.buzzOpen).toBe(false)
  })

  it('opens N seconds after the clue appears (afterSec), unless the clue closed first', () => {
    const r = rig({ buzzOpenMode: { kind: 'afterSec', sec: 2 } })
    r.host({ type: 'open', clueId: 'open100' })
    vi.advanceTimersByTime(1999)
    expect(r.l.state.current!.buzzOpen).toBe(false)
    vi.advanceTimersByTime(1)
    expect(r.l.state.current!.buzzOpen).toBe(true)
    r.host({ type: 'close' })
    r.host({ type: 'open', clueId: 'buzz100' })
    r.host({ type: 'close' })
    vi.advanceTimersByTime(5000)
    expect(r.l.state.current).toBeNull()
  })

  it('times a pick from when options were shown', () => {
    const r = rig()
    r.host({ type: 'open', clueId: 'all200' })
    expect(r.b.pick('p1', 'b', r.now(), 4, r.now())).toBe('not-shown')
    r.host({ type: 'optionsShow' })
    const shown = r.b.optionsShownAt!
    expect(shown).toBe(r.now())
    expect(r.b.pick('p1', 'b', shown + 1234, 4, shown + 1300)).toBeNull()
    expect(r.l.state.current!.picks[0]!.elapsedMs).toBe(1234)
    expect(r.b.pick('p2', 'a', shown, 4, shown + 2500)).toBe('stale')
  })

  it('clears openAt when the clue closes and lockouts when a new clue opens', () => {
    const r = rig()
    r.host({ type: 'open', clueId: 'open100' })
    r.b.press('p1', r.now(), 4, 1, r.now())
    r.b.open('host')
    r.host({ type: 'close' })
    expect(r.b.openAt).toBeNull()
    r.host({ type: 'open', clueId: 'buzz100' })
    expect(r.b.lockedUntilFor('p1')).toBeNull()
  })

  it('runs a buzzer test without touching the event log', () => {
    const r = rig()
    const n = r.l.events.length
    r.b.setTest('on')
    expect(r.b.test).toEqual({ openAt: null, presses: [] })
    expect(r.b.press('p1', r.now(), 4, 1, r.now())).toBe('closed')
    r.b.setTest('arm')
    const openAt = r.b.test!.openAt!
    expect(openAt).toBe(r.now() + 150)
    expect(r.b.press('p2', openAt - 10, 4, 1, openAt)).toBe('early')
    expect(r.b.press('p2', openAt + 300, 4, 2, openAt + 310)).toBeNull()
    expect(r.b.press('p1', openAt + 200, 4, 3, openAt + 320)).toBeNull()
    expect(r.b.press('p1', openAt + 250, 4, 4, openAt + 330)).toBe('already')
    expect(r.b.test!.presses.map((p) => p.playerId)).toEqual(['p1', 'p2'])
    expect(r.l.events.length).toBe(n)
    r.b.setTest('off')
    expect(r.b.test).toBeNull()
  })

  it('a stale grace timer does not lock the window reopened by a wrong answer', () => {
    const r = rig({ graceMs: 300, afterWrong: 'reopen' })
    r.host({ type: 'open', clueId: 'open100' })
    r.b.open('host')
    r.b.press('p1', r.b.openAt! + 200, 4, 1, r.b.openAt! + 210)
    vi.advanceTimersByTime(100)
    r.host({ type: 'wrong', playerId: 'p1' })
    expect(r.l.state.current!.buzzOpen).toBe(true)
    vi.advanceTimersByTime(250)
    expect(r.l.state.current!.buzzLocked).toBe(false)
    expect(r.l.state.current!.buzzOpen).toBe(true)
    r.b.press('p2', r.b.openAt! + 200, 4, 1, r.b.openAt! + 210)
    vi.advanceTimersByTime(300)
    expect(r.l.state.current!.buzzLocked).toBe(true)
  })

  it('a buzzer test ends when the game starts', () => {
    const r = rig({}, undefined, false)
    r.b.setTest('on')
    r.l.host({ type: 'gameStart' })
    r.b.afterEvent(r.l.events.at(-1)!)
    expect(r.b.test).toBeNull()
  })

  it('afterSec does not reopen buzzers the host already opened and closed', () => {
    const r = rig({ buzzOpenMode: { kind: 'afterSec', sec: 2 } })
    r.host({ type: 'open', clueId: 'open100' })
    vi.advanceTimersByTime(500)
    r.b.open('host')
    vi.advanceTimersByTime(500)
    r.host({ type: 'buzzClose' })
    vi.advanceTimersByTime(5000)
    expect(r.l.state.current!.buzzOpen).toBe(false)
  })

  it('arming the buzzer test honours a fixed buzzLeadMs', () => {
    const r = rig({ buzzLeadMs: 250 })
    r.b.setTest('arm')
    expect(r.b.test!.openAt).toBe(r.now() + 250)
  })

  it('after a restart with options already shown, picks are timed from when the server came back', () => {
    const r = rig({}, (l) => l.host({ type: 'open', clueId: 'all200' }).host({ type: 'optionsShow' }))
    expect(r.b.optionsShownAt).toBeNull()
    r.b.sync() // what the hub does on start
    const shown = r.b.optionsShownAt!
    expect(shown).toBe(r.now())
    expect(r.b.pick('p1', 'b', shown + 500, 4, shown + 520)).toBeNull()
  })

  it('the next wave after everyone queued was judged wrong is a fresh race ranked by press time', () => {
    const r = rig({ graceMs: 300, afterWrong: 'queue' })
    r.host({ type: 'open', clueId: 'open100' })
    r.b.open('host')
    const o = r.b.openAt!
    r.b.press('p1', o + 300, 4, 1, o + 310)
    vi.advanceTimersByTime(300)
    expect(r.l.state.current!.buzzLocked).toBe(true)
    r.host({ type: 'wrong', playerId: 'p1' })
    // Ben presses at +3000 but his message is slow; Chris presses later at +3050 and arrives first
    expect(r.b.press('p3', o + 3050, 4, 1, o + 3060)).toBeNull()
    expect(r.b.press('p2', o + 3000, 4, 1, o + 3100)).toBeNull()
    expect(r.l.state.current!.buzzLocked).toBe(false)
    vi.advanceTimersByTime(299)
    expect(r.l.state.current!.buzzLocked).toBe(false)
    vi.advanceTimersByTime(1)
    expect(r.l.state.current!.buzzLocked).toBe(true)
    // after this wave's lock, a press that beats the current answerer (Ben) is late, never one that only beats judged Anna
    r.b.press('p4', o + 2990, 4, 1, o + 3400)
    expect(r.l.state.current!.queue.map((q) => [q.playerId, q.late])).toEqual([
      ['p1', false],
      ['p2', false],
      ['p4', true],
      ['p3', false],
    ])
  })

  it('a wrong judged during the grace window cancels that lock; the next wave gets its own', () => {
    const r = rig({ graceMs: 300, afterWrong: 'queue' })
    r.host({ type: 'open', clueId: 'open100' })
    r.b.open('host')
    const o = r.b.openAt!
    r.b.press('p1', o + 300, 4, 1, o + 310)
    vi.advanceTimersByTime(100)
    r.host({ type: 'wrong', playerId: 'p1' })
    vi.advanceTimersByTime(250) // the first wave's timer would have fired here
    expect(r.l.state.current!.buzzLocked).toBe(false)
    r.b.press('p3', o + 700, 4, 1, o + 710)
    r.b.press('p2', o + 650, 4, 1, o + 760)
    vi.advanceTimersByTime(300)
    expect(r.l.state.current!.buzzLocked).toBe(true)
    expect(r.l.state.current!.queue.map((q) => q.playerId)).toEqual(['p1', 'p2', 'p3'])
  })

  it('an undo that brings back an unlocked queue re-arms its grace lock', () => {
    const r = rig({ graceMs: 300, afterWrong: 'reopen' })
    r.host({ type: 'open', clueId: 'open100' })
    r.b.open('host')
    r.b.press('p1', r.b.openAt! + 200, 4, 1, r.b.openAt! + 210)
    vi.advanceTimersByTime(100)
    r.host({ type: 'wrong', playerId: 'p1' }) // before the lock: reopens, clearing the timer
    r.undo()
    expect(r.l.state.current!.queue.map((q) => q.playerId)).toEqual(['p1'])
    vi.advanceTimersByTime(300)
    expect(r.l.state.current!.buzzLocked).toBe(true)
  })

  it('undoing a wrong that reopened restores the earlier openAt, and presses are timed against it', () => {
    const r = rig({ graceMs: 300, afterWrong: 'reopen' })
    r.host({ type: 'open', clueId: 'open100' })
    r.b.open('host')
    const o1 = r.b.openAt!
    r.b.press('p1', o1 + 300, 4, 1, o1 + 310)
    r.b.press('p2', o1 + 500, 4, 1, o1 + 510)
    vi.advanceTimersByTime(300)
    r.advance(5000)
    r.host({ type: 'wrong', playerId: 'p1' })
    expect(r.b.openAt).toBe(r.now() + 150)
    r.undo()
    expect(r.b.openAt).toBe(o1)
    expect(r.l.state.current!.queue.map((q) => q.playerId)).toEqual(['p1', 'p2'])
    r.advance(200)
    expect(r.b.press('p3', r.now(), 4, 1, r.now() + 5)).toBeNull()
    expect(r.l.state.current!.queue.map((q) => [q.playerId, q.reactionMs])).toEqual([
      ['p1', 300],
      ['p2', 500],
      ['p3', r.now() - o1],
    ])
  })

  it('undoing a correct gives back the original openAt, not now', () => {
    const r = rig()
    r.host({ type: 'open', clueId: 'open100' })
    r.b.open('host')
    const o = r.b.openAt!
    r.b.press('p1', o + 300, 4, 1, o + 310)
    r.advance(3000)
    r.host({ type: 'correct', playerId: 'p1' })
    expect(r.b.openAt).toBeNull()
    r.advance(1000)
    r.undo()
    expect(r.b.openAt).toBe(o)
  })

  it('reopening a played clue does not auto-open (onClue) and keeps its queue', () => {
    const r = rig({ buzzOpenMode: { kind: 'onClue' }, graceMs: 300 })
    r.host({ type: 'open', clueId: 'open100' })
    const o = r.b.openAt!
    r.b.press('p1', o + 300, 4, 1, o + 310)
    vi.advanceTimersByTime(300)
    r.host({ type: 'wrong', playerId: 'p1' })
    r.host({ type: 'close' })
    r.host({ type: 'open', clueId: 'open100' })
    expect(r.l.state.current!.buzzOpen).toBe(false)
    expect(r.l.state.current!.queue).toHaveLength(1)
    expect(r.l.events.at(-1)!.type).toBe('open')
    expect(r.b.openAt).toBeNull()
  })

  it('sync() re-arms afterSec for a clue that never opened (restart)', () => {
    const r = rig({ buzzOpenMode: { kind: 'afterSec', sec: 2 } }, (l) => l.host({ type: 'open', clueId: 'open100' }))
    r.b.sync()
    vi.advanceTimersByTime(1999)
    expect(r.l.state.current!.buzzOpen).toBe(false)
    vi.advanceTimersByTime(1)
    expect(r.l.state.current!.buzzOpen).toBe(true)
  })

  it('a wrong Buzz & choose pick reopens buzzers when afterWrong is "reopen"', () => {
    const r = rig({ graceMs: 300, afterWrong: 'reopen' })
    r.host({ type: 'open', clueId: 'buzz100' })
    r.host({ type: 'optionsShow' })
    r.b.open('host')
    r.b.press('p1', r.b.openAt! + 200, 4, 1, r.b.openAt! + 210)
    vi.advanceTimersByTime(300)
    r.advance(1000)
    expect(r.b.pick('p1', 'a', r.now(), 4, r.now() + 5)).toBeNull()
    const last = r.l.events.at(-1)!
    expect([last.type, last.by]).toEqual(['buzzOpen', 'server'])
    expect(r.b.openAt).toBe(r.now() + 150)
    expect(r.l.state.current!.queue).toEqual([])
    expect(r.l.state.current!.greyed).toEqual(['a'])
  })

  it('an undo that restores a pre-restart open window brings it back closed, keeping the queue', () => {
    const r = rig({ graceMs: 300, afterWrong: 'queue' }, (l) => {
      l.host({ type: 'open', clueId: 'open100' })
      l.host({ type: 'buzzOpen', leadMs: 150 })
      l.buzz('p1', 300).buzz('p2', 500)
      l.server({ type: 'buzzLock' })
      l.host({ type: 'wrong', playerId: 'p1' })
      l.server({ type: 'buzzClose' }) // the restart
    })
    r.b.sync()
    expect(r.l.state.current!.buzzOpen).toBe(false)
    const wrong = r.l.events.find((e) => e.type === 'wrong')!
    r.host({ type: 'undo', targetSeq: wrong.seq }) // also takes the restart's buzzClose with it, reopening the old window
    expect(r.l.events.at(-1)!.type).toBe('buzzClose')
    expect(r.l.state.current!.buzzOpen).toBe(false)
    expect(r.b.openAt).toBeNull()
    expect(r.l.state.current!.queue.map((q) => q.playerId)).toEqual(['p1', 'p2'])
  })
})
