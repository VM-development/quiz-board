import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { findClue, type EventPayload } from '@quiz/shared'
import { rig } from './testHarness'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

const pick = (playerId: string, optionId: string): EventPayload => ({ type: 'choicePick', playerId, optionId, elapsedMs: 900, uncertaintyMs: 5 })

describe('Flow', () => {
  it('auto-starts the timer when options show in all mode, ending T after options appear', () => {
    const h = rig({ timerSec: 20 }) // optionsShownAt = now + 150 lead (auto lead over rtts 40, 80)
    h.host({ type: 'open', clueId: 'all200' })
    h.host({ type: 'optionsShow' })
    expect(h.state().timer.status).toBe('running')
    expect(h.events().at(-1)).toMatchObject({ type: 'timerStart', durationMs: 20_000, by: 'server' })
    expect(h.flow.endsAt).toBe(h.now() + 150 + 20_000)
    vi.advanceTimersByTime(20_149)
    expect(h.state().timer.status).toBe('running')
    vi.advanceTimersByTime(1)
    expect(h.state().timer.status).toBe('ended')
    expect(h.flow.endsAt).toBeNull()
    expect(h.state().current!.answersClosed).toBe(true)
    expect(h.events().at(-1)).toMatchObject({ type: 'answersClose', reason: 'timer' })
  })

  it('does not auto-start a timer for Buzz & choose options, and timer end on an open clue closes nothing', () => {
    const h = rig({ timerSec: 5 })
    h.host({ type: 'open', clueId: 'buzz100' })
    h.host({ type: 'optionsShow' })
    expect(h.state().timer.status).toBe('idle')
    h.host({ type: 'close' })
    h.host({ type: 'open', clueId: 'open100' })
    h.host({ type: 'timerStart', durationMs: 5000 })
    vi.advanceTimersByTime(5000)
    expect(h.events().at(-1)).toMatchObject({ type: 'timerEnd', by: 'server' })
  })

  it('no timerEnd fires after an early answersClose', () => {
    const h = rig({ timerSec: 20 })
    h.connected.push('p1')
    h.host({ type: 'open', clueId: 'all200' })
    h.host({ type: 'optionsShow' })
    h.append('p1', pick('p1', 'a'))
    expect(h.state().timer.status).toBe('idle')
    vi.advanceTimersByTime(30_000)
    expect(h.events().some((e) => e.type === 'timerEnd')).toBe(false)
  })

  it('closes answers when every connected scorer has picked', () => {
    const h = rig()
    h.connected.push('p1', 'p2')
    h.host({ type: 'open', clueId: 'all200' })
    h.host({ type: 'optionsShow' })
    h.append('p1', pick('p1', 'a'))
    expect(h.state().current!.answersClosed).toBe(false)
    h.append('p2', pick('p2', 'b'))
    expect(h.state().current!.answersClosed).toBe(true)
    expect(h.events().at(-1)).toMatchObject({ type: 'answersClose', reason: 'all', by: 'server' })
  })

  it('closes answers when the only scorer still to pick disconnects; never with nobody connected', () => {
    const h = rig()
    h.host({ type: 'open', clueId: 'all200' })
    h.host({ type: 'optionsShow' })
    h.append('p1', pick('p1', 'a'))
    expect(h.state().current!.answersClosed).toBe(false) // nobody connected: nothing to wait for, but nothing to close on
    h.connected.push('p1', 'p2')
    h.flow.checkAllAnswered()
    expect(h.state().current!.answersClosed).toBe(false)
    h.connected.splice(1) // p2 leaves
    h.flow.checkAllAnswered()
    expect(h.events().at(-1)).toMatchObject({ type: 'answersClose', reason: 'all' })
  })

  it('closes answers when the only scorer still to pick is kicked or merged away', () => {
    for (const gone of [{ type: 'playerKick', playerId: 'p2' } as const, { type: 'playerMerge', from: 'p2', into: 'p1' } as const]) {
      const h = rig()
      h.connected.push('p1', 'p2')
      h.host({ type: 'open', clueId: 'all200' })
      h.host({ type: 'optionsShow' })
      h.append('p1', pick('p1', 'a'))
      expect(h.state().current!.answersClosed).toBe(false)
      h.host(gone)
      expect(h.events().at(-1)).toMatchObject({ type: 'answersClose', reason: 'all' })
    }
  })

  it('an all-mode choice Daily Double gets no automatic timer', () => {
    const h = rig({ timerSec: 20 })
    Object.assign(findClue(h.l.game, 'dd200')!.clue, {
      kind: 'choice',
      options: [
        { id: 'a', text: 'A' },
        { id: 'b', text: 'B' },
      ],
      correctOptionId: 'a',
    })
    h.host({ type: 'open', clueId: 'dd200', ddPlayerId: 'p1' })
    h.append('p1', { type: 'ddWager', playerId: 'p1', amount: 100 })
    h.host({ type: 'ddConfirm' })
    h.host({ type: 'optionsShow' })
    expect(h.state().timer.status).toBe('idle')
  })

  it('remainingMs never exceeds the duration during the options lead', () => {
    const h = rig({ timerSec: 20 })
    h.host({ type: 'open', clueId: 'all200' })
    h.host({ type: 'optionsShow' }) // the timer ends 150 ms after now, beyond its 20 s
    expect(h.flow.remainingMs()).toBe(20_000)
  })

  it('shows options automatically after optionsAutoShowSec, and after ddConfirm for a Daily Double', () => {
    const h = rig({ optionsAutoShowSec: 3 })
    h.host({ type: 'open', clueId: 'all200' })
    vi.advanceTimersByTime(2999)
    expect(h.state().current!.optionsShown).toBe(false)
    vi.advanceTimersByTime(1)
    expect(h.state().current!.optionsShown).toBe(true)
    expect(h.events().some((e) => e.type === 'optionsShow' && e.by === 'server')).toBe(true)
    h.host({ type: 'close' })
    // a choice Daily Double: the countdown starts at ddConfirm, never while the wager is pending
    Object.assign(findClue(h.l.game, 'dd200')!.clue, {
      kind: 'choice',
      options: [
        { id: 'a', text: 'A' },
        { id: 'b', text: 'B' },
      ],
      correctOptionId: 'a',
    })
    h.host({ type: 'open', clueId: 'dd200', ddPlayerId: 'p1' })
    vi.advanceTimersByTime(10_000)
    expect(h.state().current!.optionsShown).toBe(false)
    h.append('p1', { type: 'ddWager', playerId: 'p1', amount: 100 })
    h.host({ type: 'ddConfirm' })
    vi.advanceTimersByTime(2999)
    expect(h.state().current!.optionsShown).toBe(false)
    vi.advanceTimersByTime(1)
    expect(h.state().current!.optionsShown).toBe(true)
  })

  it('does not auto-show options the host already showed, or for a clue closed in the meantime', () => {
    const h = rig({ optionsAutoShowSec: 3 })
    h.host({ type: 'open', clueId: 'buzz100' })
    h.host({ type: 'close' })
    h.host({ type: 'open', clueId: 'all200' })
    vi.advanceTimersByTime(1000)
    h.host({ type: 'optionsShow' })
    const n = h.events().length
    vi.advanceTimersByTime(5000)
    expect(h.events().length).toBe(n)
  })

  it('sync() re-arms options auto-show from now after a restart', () => {
    const h = rig({ optionsAutoShowSec: 3 }, (l) => l.host({ type: 'open', clueId: 'all200' }))
    h.flow.sync()
    vi.advanceTimersByTime(2999)
    expect(h.state().current!.optionsShown).toBe(false)
    vi.advanceTimersByTime(1)
    expect(h.state().current!.optionsShown).toBe(true)
  })

  it('final: auto timer on finalShowQuestion; timer end closes answers; all eligible answered closes early', () => {
    const final = (h: ReturnType<typeof rig>) => {
      h.host({ type: 'adjust', scorerId: 'p1', delta: 300 })
      h.host({ type: 'adjust', scorerId: 'p2', delta: 200 })
      h.host({ type: 'finalStart' })
      h.append('p1', { type: 'finalWager', playerId: 'p1', amount: 100 })
      h.append('p2', { type: 'finalWager', playerId: 'p2', amount: 50 })
      h.host({ type: 'finalShowQuestion' })
    }
    const answer = (playerId: string): EventPayload => ({ type: 'finalAnswer', playerId, text: 'X' })

    const h = rig({ timerSec: 30 })
    h.connected.push('p1', 'p2', 'p3') // p3 has no points, so is not eligible and is not waited for
    final(h)
    expect(h.state().timer.status).toBe('running')
    expect(h.flow.endsAt).toBe(h.now() + 30_000)
    h.append('p1', answer('p1'))
    expect(h.state().final!.closed).toBe(false)
    h.append('p2', answer('p2'))
    expect(h.state().final!.closed).toBe(true)
    expect(h.events().at(-1)).toMatchObject({ type: 'answersClose', reason: 'all' })

    const t = rig({ timerSec: 30 })
    t.connected.push('p1', 'p2')
    final(t)
    t.append('p1', answer('p1'))
    vi.advanceTimersByTime(30_000)
    expect(t.state().final!.closed).toBe(true)
    expect(t.events().slice(-2)).toMatchObject([{ type: 'timerEnd' }, { type: 'answersClose', reason: 'timer' }])
  })

  it('remainingMs reflects elapsed time; an undone timerStop resumes with its old end', () => {
    const h = rig()
    h.host({ type: 'open', clueId: 'open100' })
    expect(h.flow.remainingMs()).toBeNull()
    h.host({ type: 'timerStart', durationMs: 20_000 })
    const end = h.flow.endsAt!
    expect(end).toBe(h.now() + 20_000)
    h.tick(5000)
    expect(h.flow.remainingMs()).toBe(15_000)
    h.host({ type: 'timerStop', remainingMs: h.flow.remainingMs()! })
    expect(h.state().timer).toEqual({ status: 'stopped', durationMs: 20_000, remainingMs: 15_000 })
    expect(h.flow.endsAt).toBeNull()
    expect(h.flow.remainingMs()).toBeNull()
    h.tick(3000)
    h.undo()
    expect(h.state().timer.status).toBe('running')
    expect(h.flow.endsAt).toBe(end)
    expect(h.flow.remainingMs()).toBe(12_000)
    h.tick(11_999)
    expect(h.state().timer.status).toBe('running')
    h.tick(1)
    expect(h.state().timer.status).toBe('ended')
  })

  it('an unknown running timer (undo of a timerStop from before this boot) comes back stopped with no remaining time', () => {
    const h = rig({}, (l) => l.host({ type: 'open', clueId: 'open100' }).host({ type: 'timerStart', durationMs: 20_000 }).host({ type: 'timerStop', remainingMs: 9000 }))
    h.flow.sync()
    expect(h.state().timer.status).toBe('stopped')
    h.undo()
    expect(h.events().at(-1)).toMatchObject({ type: 'timerStop', by: 'server' })
    expect(h.events().at(-1)).not.toHaveProperty('remainingMs')
    expect(h.state().timer).toEqual({ status: 'stopped', durationMs: 20_000, remainingMs: null })
    expect(h.flow.endsAt).toBeNull()
  })

  it('a timer restarted by the host replaces the old countdown', () => {
    const h = rig()
    h.host({ type: 'open', clueId: 'open100' })
    h.host({ type: 'timerStart', durationMs: 5000 })
    h.tick(4000)
    h.host({ type: 'timerStart', durationMs: 5000 })
    h.tick(4999)
    expect(h.state().timer.status).toBe('running')
    h.tick(1)
    expect(h.state().timer.status).toBe('ended')
  })

  it('restart pause: timerStop remainingMs from wall-clock t', () => {
    vi.setSystemTime(1_000_000)
    const h = rig({}, (l) => {
      l.host({ type: 'open', clueId: 'open100' }).host({ type: 'timerStart', durationMs: 20_000 })
      l.events.at(-1)!.t = Date.now()
    })
    vi.setSystemTime(1_007_000) // the server was down for 7 s
    expect(h.flow.remainingMs()).toBe(13_000) // what the hub's restart timerStop records
    vi.setSystemTime(1_100_000)
    expect(h.flow.remainingMs()).toBe(0)
    h.append('server', { type: 'timerStop', remainingMs: h.flow.remainingMs() ?? undefined })
    expect(h.state().timer).toEqual({ status: 'stopped', durationMs: 20_000, remainingMs: 0 })
  })

  it('close() cancels pending timers', () => {
    const h = rig({ optionsAutoShowSec: 1 })
    h.host({ type: 'open', clueId: 'open100' })
    h.host({ type: 'timerStart', durationMs: 1000 })
    h.host({ type: 'close' })
    h.host({ type: 'open', clueId: 'all200' })
    h.flow.close()
    const n = h.events().length
    vi.advanceTimersByTime(5000)
    expect(h.events().length).toBe(n)
  })
})
