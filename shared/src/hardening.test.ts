import { describe, expect, it } from 'vitest'
import { Log, testGame } from './testing'
import { EventSchema } from './types'

const started = () => new Log(testGame()).join('Anna', 'Ben').host({ type: 'gameStart' })

describe('guard: amounts', () => {
  it('refuses negative or fractional Daily Double wagers', () => {
    const l = started().host({ type: 'open', clueId: 'dd200', ddPlayerId: 'p1' })
    expect(() => l.add('p1', { type: 'ddWager', playerId: 'p1', amount: -5 })).toThrow(/bad-amount/)
    expect(() => l.add('p1', { type: 'ddWager', playerId: 'p1', amount: 10.5 })).toThrow(/bad-amount/)
  })
  it('refuses negative or fractional final wagers', () => {
    const l = started().host({ type: 'adjust', scorerId: 'p1', delta: 100 }).host({ type: 'finalStart' })
    expect(() => l.add('p1', { type: 'finalWager', playerId: 'p1', amount: -1 })).toThrow(/bad-amount/)
    expect(() => l.add('p1', { type: 'finalWager', playerId: 'p1', amount: 0.5 })).toThrow(/bad-amount/)
  })
  it('refuses fractional score adjustments', () => {
    expect(() => started().host({ type: 'adjust', scorerId: 'p1', delta: 2.5 })).toThrow(/bad-amount/)
  })
})

describe('guard: finalReveal', () => {
  it('refuses to reveal while final answers are still open', () => {
    const l = started().host({ type: 'adjust', scorerId: 'p1', delta: 100 }).host({ type: 'finalStart' }).host({ type: 'finalShowQuestion' })
    expect(() => l.host({ type: 'finalReveal', scorerId: 'p1', step: 'answer' })).toThrow(/phase/)
    l.host({ type: 'answersClose', reason: 'host' }).host({ type: 'finalReveal', scorerId: 'p1', step: 'answer' })
  })
})

describe('guard: round and override', () => {
  it('open only accepts a clue in the active round', () => {
    const l = new Log(testGame({}, { rounds: 2 })).join('Anna', 'Ben').host({ type: 'gameStart' })
    expect(() => l.host({ type: 'open', clueId: 'r2open' })).toThrow(/other-round/)
  })
  it('judgeOverride needs a scorer with a judgement, pick or queue entry', () => {
    const l = started().host({ type: 'open', clueId: 'open100' })
    expect(() => l.host({ type: 'judgeOverride', scorerId: 'p1', correct: true })).toThrow(/no-judgement/)
    l.server({ type: 'buzzOpen', leadMs: 0 }).buzz('p1', 300).host({ type: 'wrong', playerId: 'p1' })
    l.host({ type: 'judgeOverride', scorerId: 'p1', correct: true })
  })
})

describe('event schema: timing fields are finite', () => {
  it('rejects Infinity and NaN', () => {
    const base = { seq: 1, t: 0, by: 'p1', type: 'buzz', playerId: 'p1', uncertaintyMs: 1, late: false }
    expect(EventSchema.safeParse({ ...base, reactionMs: Infinity }).success).toBe(false)
    expect(EventSchema.safeParse({ ...base, reactionMs: 5, uncertaintyMs: NaN }).success).toBe(false)
    expect(EventSchema.safeParse({ ...base, reactionMs: 5, t: Infinity }).success).toBe(false)
  })
})
