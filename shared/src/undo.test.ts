import { describe, expect, it } from 'vitest'
import { Log, testGame } from './testing'
import { undoTarget } from './undo'

const started = () => new Log(testGame()).join('Anna', 'Ben', 'Chris').host({ type: 'gameStart' })

describe('undo', () => {
  it('removes the last host event and the player events after it, step by step', () => {
    const l = started().host({ type: 'open', clueId: 'open100' }).host({ type: 'buzzOpen', leadMs: 0 })
    l.buzz('p1', 400).buzz('p2', 450)
    l.undo()
    expect(l.state.current!.buzzOpen).toBe(false)
    expect(l.state.current!.queue).toEqual([])
    l.undo()
    expect(l.state.current).toBeNull()
    l.undo()
    expect(l.state.phase).toBe('lobby')
    expect(() => l.undo()).toThrow(/nothing to undo/)
    expect(l.state.players).toHaveLength(3)
  })

  it('restores a score after undoing a judgement', () => {
    const l = started().host({ type: 'open', clueId: 'open100' }).host({ type: 'buzzOpen', leadMs: 0 }).buzz('p1', 400)
    l.host({ type: 'wrong', playerId: 'p1' })
    expect(l.scores.p1).toBe(-100)
    l.undo()
    expect(l.scores.p1).toBe(0)
    expect(l.state.current!.queue.map((q) => q.playerId)).toEqual(['p1'])
  })

  it('never undoes joins that happened after the target', () => {
    const l = started().host({ type: 'open', clueId: 'open100' }).join('Dan')
    l.undo()
    expect(l.state.current).toBeNull()
    expect(l.state.players.map((p) => p.name)).toEqual(['Anna', 'Ben', 'Chris', 'Dan'])
  })

  it('undoes server events caused after the target (e.g. timer end)', () => {
    const l = started().host({ type: 'open', clueId: 'all200' }).host({ type: 'optionsShow' })
    l.host({ type: 'timerStart', durationMs: 20000 }).server({ type: 'timerEnd' })
    l.undo()
    expect(l.state.timer.status).toBe('idle')
  })

  it('undoTarget skips undo events and already-undone events', () => {
    const l = started().host({ type: 'open', clueId: 'open100' })
    const openSeq = l.events.at(-1)!.seq
    expect(undoTarget(l.events)).toBe(openSeq)
    l.undo()
    expect(undoTarget(l.events)).toBe(openSeq - 1) // gameStart
  })
})
