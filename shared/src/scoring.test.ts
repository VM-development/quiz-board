import { describe, expect, it } from 'vitest'
import { finalPoints, runPoints, speedPoints } from './scoring'
import { newRun, type ClueRun, type FinalRun } from './state'
import { testGame } from './testing'

const run = (clueId: string, patch: Partial<ClueRun>): ClueRun => ({ ...newRun(clueId, null), ...patch })
const pick = (scorerId: string, optionId: string, elapsedMs: number) => ({ playerId: scorerId, scorerId, optionId, elapsedMs, uncertaintyMs: 0 })

describe('speedPoints', () => {
  it('follows round(value × (0.5 + 0.5 × (1 − t/T)), 10)', () => {
    expect(speedPoints(200, 0, 20)).toBe(200)
    expect(speedPoints(200, 20000, 20)).toBe(100)
    expect(speedPoints(300, 7000, 20)).toBe(250) // 247.5 rounds to 250
    expect(speedPoints(100, 9000, 20)).toBe(80) // 77.5 rounds to 80
  })
  it('clamps t to [0, T]', () => {
    expect(speedPoints(200, -50, 20)).toBe(200)
    expect(speedPoints(200, 99000, 20)).toBe(100)
  })
})

describe('runPoints', () => {
  it('open clue: +value, and -value when wrongSubtracts', () => {
    expect(runPoints(testGame(), run('open100', { judgments: { p1: false, p2: true } }))).toEqual({ p1: -100, p2: 100 })
  })
  it('open clue: wrong is 0 when wrongSubtracts is off', () => {
    expect(runPoints(testGame({ wrongSubtracts: false }), run('open100', { judgments: { p1: false } }))).toEqual({ p1: 0 })
  })
  it('Buzz & choose follows wrongSubtracts', () => {
    expect(runPoints(testGame(), run('buzz100', { judgments: { p1: false, p2: true } }))).toEqual({ p1: -100, p2: 100 })
  })
  it('Everyone answers: wrong is 0 by default, -value with mcWrongSubtracts', () => {
    const r = run('all200', { judgments: { p1: true, p2: false }, picks: [pick('p1', 'b', 1000), pick('p2', 'a', 900)] })
    expect(runPoints(testGame(), r)).toEqual({ p1: 200, p2: 0 })
    expect(runPoints(testGame({ mcWrongSubtracts: true }), r)).toEqual({ p1: 200, p2: -200 })
  })
  it('Everyone answers: speed scoring uses the pick time', () => {
    const r = run('all200', {
      judgments: { p1: true, p2: true, p3: true },
      picks: [pick('p1', 'b', 0), pick('p2', 'b', 10000), pick('p3', 'b', 20000)],
    })
    expect(runPoints(testGame({ mcSpeedScoring: true, timerSec: 20 }), r)).toEqual({ p1: 200, p2: 150, p3: 100 })
  })
  it('Daily Double: ±wager, wrong always subtracts', () => {
    const r = { ...newRun('dd200', 'p1'), ddWager: 150, ddConfirmed: true }
    expect(runPoints(testGame({ wrongSubtracts: false }), { ...r, judgments: { p1: false } })).toEqual({ p1: -150 })
    expect(runPoints(testGame(), { ...r, judgments: { p1: true } })).toEqual({ p1: 150 })
  })
})

describe('finalPoints', () => {
  it('adds or subtracts the wager for each mark', () => {
    const f: FinalRun = {
      stage: 'reveal',
      eligible: ['p1', 'p2', 'p3'],
      wagers: { p1: 100, p2: 50 },
      answers: {},
      revealed: {},
      marks: { p1: true, p2: false, p3: false },
      closed: true,
    }
    expect(finalPoints(f)).toEqual({ p1: 100, p2: -50, p3: 0 })
  })
})
