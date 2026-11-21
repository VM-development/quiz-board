import { describe, expect, it } from 'vitest'
import { autoLeadMs, buzzLines, isLatePress, isNearTie, judgePick, judgePress } from './buzz'

describe('judgePress', () => {
  it('measures reaction from openAt', () => {
    expect(judgePress(1412, 1500, 1000, 250)).toEqual({ kind: 'ok', at: 1412, reactionMs: 412 })
  })
  it('clamps a press later than its receive time to the receive time', () => {
    expect(judgePress(9999, 1300, 1000, 250)).toEqual({ kind: 'ok', at: 1300, reactionMs: 300 })
  })
  it('rejects presses more than 2 s older than their receive time', () => {
    expect(judgePress(1000, 3001, 500, 250)).toEqual({ kind: 'stale' })
    expect(judgePress(1001, 3001, 500, 250).kind).toBe('ok')
  })
  it('flags early presses (before openAt, or buzzers not open) with a lockout', () => {
    expect(judgePress(900, 950, 1000, 250)).toEqual({ kind: 'early', at: 900, lockUntil: 1150 })
    expect(judgePress(900, 950, null, 250)).toEqual({ kind: 'early', at: 900, lockUntil: 1150 })
    expect(judgePress(900, 950, null, 0)).toEqual({ kind: 'early', at: 900, lockUntil: 900 })
  })
})

describe('judgePick', () => {
  it('times from options shown, clamped to the receive time and to zero', () => {
    expect(judgePick(6234, 6300, 5000)).toBe(1234)
    expect(judgePick(9999, 6300, 5000)).toBe(1300)
    expect(judgePick(4990, 5010, 5000)).toBe(0)
  })
  it('is null before options were shown or when stale', () => {
    expect(judgePick(6000, 6100, null)).toBeNull()
    expect(judgePick(1000, 3500, 500)).toBeNull()
  })
})

describe('autoLeadMs', () => {
  it('is 1.2 × the worst RTT, clamped to 150–400 ms', () => {
    expect(autoLeadMs([])).toBe(150)
    expect(autoLeadMs([40, 100])).toBe(150)
    expect(autoLeadMs([200, 50])).toBe(240)
    expect(autoLeadMs([900])).toBe(400)
  })
})

describe('ties, late presses and display lines', () => {
  it('near tie when the gap is below the combined uncertainty', () => {
    expect(isNearTie({ reactionMs: 412, uncertaintyMs: 5 }, { reactionMs: 420, uncertaintyMs: 4 })).toBe(true)
    expect(isNearTie({ reactionMs: 412, uncertaintyMs: 3 }, { reactionMs: 420, uncertaintyMs: 4 })).toBe(false)
  })
  it('late only after the lock and only when beating #1', () => {
    const first = { reactionMs: 400, uncertaintyMs: 3 }
    expect(isLatePress(true, first, 380)).toBe(true)
    expect(isLatePress(true, first, 420)).toBe(false)
    expect(isLatePress(false, first, 380)).toBe(false)
    expect(isLatePress(true, undefined, 380)).toBe(false)
  })
  it('formats #1 as reaction time and others as the margin behind #1', () => {
    const lines = buzzLines([
      { playerId: 'a', reactionMs: 412, uncertaintyMs: 3 },
      { playerId: 'b', reactionMs: 496, uncertaintyMs: 3 },
      { playerId: 'c', reactionMs: 722, uncertaintyMs: 3 },
    ])
    expect(lines.map((l) => l.text)).toEqual(['0.412 s', '+0.084 s', '+0.310 s'])
    expect(lines.map((l) => l.tie)).toEqual([false, false, false])
    expect(buzzLines([{ playerId: 'a', reactionMs: 400, uncertaintyMs: 3 }, { playerId: 'b', reactionMs: 390, uncertaintyMs: 3 }])[1]!.text).toBe(
      '-0.010 s',
    )
    expect(buzzLines([{ playerId: 'a', reactionMs: 412, uncertaintyMs: 10 }, { playerId: 'b', reactionMs: 420, uncertaintyMs: 10 }])[1]!.tie).toBe(true)
  })
})
