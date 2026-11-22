import { describe, expect, it } from 'vitest'
import { ddMaxWager, scores } from './scoring'
import { Log, testGame } from './testing'
import type { EventPayload } from './types'
import { judgmentsSecret, viewFor, type HostView, type PublicView } from './view'

const started = () => new Log(testGame()).join('Anna', 'Ben', 'Chris').host({ type: 'gameStart' })
const board = (l: Log) => viewFor(l.game, l.state, 'board') as PublicView
const player = (l: Log, id: string) => viewFor(l.game, l.state, 'player', id) as PublicView

describe('ddMax', () => {
  it('goes only to the Daily Double player', () => {
    const l = started().host({ type: 'open', clueId: 'dd200', ddPlayerId: 'p1' })
    expect(player(l, 'p1').current!.ddMax).toBe(ddMaxWager(l.game, l.state, 'p1', 'dd200'))
    expect(player(l, 'p2').current!.ddMax).toBeNull()
    expect(board(l).current!.ddMax).toBeNull()
  })
})

describe('viewFor', () => {
  it('board hides answer, correct option, picks and notes until reveal', () => {
    const l = started().host({ type: 'open', clueId: 'all200' }).host({ type: 'optionsShow' }).pick('p1', 'b')
    let v = board(l)
    expect(v.current!.answer).toBeNull()
    expect(v.current!.correctOptionId).toBeNull()
    expect(v.current!.picks).toBeNull()
    expect(v.current!.judgments).toEqual({})
    expect(v.current!.answered).toEqual(['p1'])
    expect(JSON.stringify(v)).not.toMatch(/ANS_SECRET|NOTE_SECRET/)
    l.server({ type: 'answersClose', reason: 'timer' })
    expect(board(l).current!.judgments).toEqual({})
    l.host({ type: 'reveal' })
    v = board(l)
    expect(v.current!.answer!.text).toBe('ANS_SECRET all200')
    expect(v.current!.correctOptionId).toBe('b')
    expect(v.current!.picks).toHaveLength(1)
  })

  it('options appear only once shown, in the stored order', () => {
    const l = started().host({ type: 'open', clueId: 'buzz100' })
    expect(board(l).current!.options).toBeNull()
    l.host({ type: 'optionsOrder', order: ['c', 'a', 'b'] }).host({ type: 'optionsShow' })
    expect(board(l).current!.options!.map((o) => o.id)).toEqual(['c', 'a', 'b'])
  })

  it('players see only their own pick', () => {
    const l = started().host({ type: 'open', clueId: 'all200' }).host({ type: 'optionsShow' }).pick('p1', 'b')
    expect(player(l, 'p1').current!.myPick).toBe('b')
    expect(player(l, 'p2').current!.myPick).toBeNull()
    expect(player(l, 'p1').me).toEqual({ playerId: 'p1', scorerId: 'p1' })
  })

  it('grid hides Daily Double flags; tokens never leave the host view', () => {
    const l = started()
    const json = JSON.stringify(board(l))
    expect(json).not.toContain('dailyDouble')
    expect(json).not.toContain('t-Anna')
    expect(board(l).board.rounds[0]!.categories[1]!.clues[1]).toEqual({ id: 'dd200', value: 200 })
    const host = viewFor(l.game, l.state, 'host') as HostView
    expect(host.state.players[0]!.token).toBe('t-Anna')
  })

  it('DD wager: visible to the DD player before confirm, to everyone after', () => {
    const l = started().host({ type: 'open', clueId: 'dd200', ddPlayerId: 'p1' }).add('p1', { type: 'ddWager', playerId: 'p1', amount: 120 })
    expect(board(l).current!.ddWager).toBeNull()
    expect(player(l, 'p1').current!.ddWager).toBe(120)
    l.host({ type: 'ddConfirm' })
    expect(board(l).current!.ddWager).toBe(120)
    expect(board(l).current!.dailyDouble).toBe(true)
  })

  it('final wagers and answers stay hidden until revealed', () => {
    const l = started().host({ type: 'adjust', scorerId: 'p1', delta: 500 }).host({ type: 'finalStart' })
    expect(board(l).final!.question).toBeNull()
    l.add('p1', { type: 'finalWager', playerId: 'p1', amount: 300 }).host({ type: 'finalShowQuestion' })
    l.add('p1', { type: 'finalAnswer', playerId: 'p1', text: 'Bell' })
    let v = board(l)
    expect(v.final!.wagered).toEqual(['p1'])
    expect(v.final!.answered).toEqual(['p1'])
    expect(v.final!.revealed).toEqual({})
    expect(v.final!.answer).toBeNull()
    expect(player(l, 'p1').final!.myWager).toBe(300)
    l.host({ type: 'answersClose', reason: 'host' }).host({ type: 'finalReveal', scorerId: 'p1', step: 'answer' }).host({ type: 'finalMark', scorerId: 'p1', correct: true })
    v = board(l)
    expect(v.final!.revealed).toEqual({ p1: { answer: { text: 'Bell' } } })
    expect(v.scores.p1).toBe(500) // mark is hidden until the wager is revealed
    l.host({ type: 'finalReveal', scorerId: 'p1', step: 'wager' })
    expect(board(l).final!.revealed.p1!.wager).toBe(300)
    expect(board(l).scores.p1).toBe(800)
  })

  it('Everyone answers: public scores do not move until reveal', () => {
    const l = started().host({ type: 'open', clueId: 'all200' }).host({ type: 'optionsShow' }).pick('p1', 'b')
    l.server({ type: 'answersClose', reason: 'timer' })
    expect(board(l).scores.p1).toBe(0)
    expect(player(l, 'p2').scores.p1).toBe(0)
    expect((viewFor(l.game, l.state, 'host') as HostView).scores.p1).toBe(200)
    l.host({ type: 'reveal' })
    expect(board(l).scores.p1).toBe(200)
  })

  it('Daily Double MC: public scores do not move until reveal', () => {
    const game = testGame()
    game.rounds[0]!.categories[1]!.clues[0]!.dailyDouble = true
    const l = new Log(game).join('Anna', 'Ben', 'Chris').host({ type: 'gameStart' })
    l.host({ type: 'open', clueId: 'buzz100', ddPlayerId: 'p1' }).add('p1', { type: 'ddWager', playerId: 'p1', amount: 50 }).host({ type: 'ddConfirm' })
    l.host({ type: 'optionsShow' }).pick('p1', 'a')
    expect(board(l).scores.p1).toBe(0)
    expect(player(l, 'p1').scores.p1).toBe(0)
    l.host({ type: 'reveal' })
    expect(board(l).scores.p1).toBe(-50)
  })

  it('puts the played tile image on the public grid only when set', () => {
    const plain = new Log(testGame())
    expect('playedImage' in (viewFor(plain.game, plain.state, 'board') as PublicView).board).toBe(false)
    const g = testGame()
    const l = new Log({ ...g, settings: { ...g.settings, playedImage: 'images/logo.png' } }).join('Anna')
    expect((viewFor(l.game, l.state, 'board') as PublicView).board.playedImage).toBe('images/logo.png')
    expect((viewFor(l.game, l.state, 'player', 'p1') as PublicView).board.playedImage).toBe('images/logo.png')
  })
})

// Seeded random test: random legal games never leak secrets to the board or phones.
function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

describe('Daily Double question', () => {
  it('stays hidden from board and players until the wager is confirmed', () => {
    const l = started().host({ type: 'open', clueId: 'dd200', ddPlayerId: 'p1' })
    expect(board(l).current!.question).toBeNull()
    expect(player(l, 'p1').current!.question).toBeNull()
    expect((viewFor(l.game, l.state, 'host') as HostView).game.rounds[0]!.categories[1]!.clues[1]!.question).toEqual({ text: 'Q dd200' })
    l.add('p1', { type: 'ddWager', playerId: 'p1', amount: 100 }).host({ type: 'ddConfirm' })
    expect(board(l).current!.question).toEqual({ text: 'Q dd200' })
    expect(player(l, 'p1').current!.question).toEqual({ text: 'Q dd200' })
  })
})

describe('redaction property', () => {
  it('holds over 200 random games of 80 steps', () => {
    for (let g = 0; g < 200; g++) {
      const rng = mulberry32(g + 1)
      const pick = <T,>(a: readonly T[]): T => a[Math.floor(rng() * a.length)]!
      const l = started()
      for (let step = 0; step < 80; step++) {
        const p = pick(['p1', 'p2', 'p3'])
        const proposals: [string, EventPayload][] = [
          ['host', { type: 'open', clueId: pick(['open100', 'all200', 'buzz100']) }],
          ['host', { type: 'open', clueId: 'dd200', ddPlayerId: p }],
          ['host', { type: 'optionsShow' }],
          ['host', { type: 'buzzOpen', leadMs: 0 }],
          [p, { type: 'buzz', playerId: p, reactionMs: rng() * 1000, uncertaintyMs: 3, late: false }],
          [p, { type: 'choicePick', playerId: p, optionId: pick(['a', 'b', 'c']), elapsedMs: rng() * 20000, uncertaintyMs: 3 }],
          [p, { type: 'ddWager', playerId: p, amount: Math.floor(rng() * 200) }],
          ['host', { type: 'ddConfirm' }],
          ['server', { type: 'answersClose', reason: 'timer' }],
          ['host', { type: 'correct', playerId: p }],
          ['host', { type: 'wrong', playerId: p }],
          ['host', { type: 'reveal' }],
          ['host', { type: 'close' }],
          ['host', { type: 'putBack' }],
          ['host', { type: 'adjust', scorerId: p, delta: 100 }],
          ['host', { type: 'finalStart' }],
          [p, { type: 'finalWager', playerId: p, amount: Math.floor(rng() * 100) }],
          ['host', { type: 'finalShowQuestion' }],
          [p, { type: 'finalAnswer', playerId: p, text: 'guess' }],
          ['host', { type: 'finalReveal', scorerId: p, step: pick(['answer', 'wager'] as const) }],
        ]
        const [by, payload] = pick(proposals)
        try {
          if (rng() < 0.05) l.undo()
          else l.add(by, payload)
        } catch {
          // refused by guard, or nothing to undo: fine
        }
        const s = l.state
        const allowed = new Set<string>()
        if (s.current?.revealed) allowed.add(`ANS_SECRET ${s.current.clueId}`)
        if (s.final?.stage === 'reveal') allowed.add('ANS_SECRET final')
        for (const v of [board(l), player(l, 'p1'), player(l, 'p2'), player(l, 'p3')]) {
          const json = JSON.stringify(v)
          expect(json).not.toContain('NOTE_SECRET')
          expect(json).not.toContain('"token"')
          expect(JSON.stringify(v.board)).not.toContain('dailyDouble')
          for (const m of json.match(/ANS_SECRET \w+/g) ?? []) expect(allowed.has(m), `${m} leaked at game ${g} step ${step}`).toBe(true)
          if (v.current && !v.current.revealed) expect(v.current.correctOptionId).toBeNull()
          if (s.current && judgmentsSecret(l.game, s.current)) expect(v.scores).toEqual(scores(l.game, { ...s, current: null }))
          if (s.current?.ddPlayerId && !s.current.ddConfirmed) expect(v.current?.question ?? null).toBeNull()
          if (v.current && !v.current.revealed && v.current.choiceMode === 'all') expect(v.current.picks).toBeNull()
          for (const [id, r] of Object.entries(v.final?.revealed ?? {})) {
            if (r.wager !== undefined) expect(s.final!.revealed[id]!.wager).toBe(true)
            if (r.answer !== undefined) expect(s.final!.revealed[id]!.answer).toBe(true)
          }
        }
      }
    }
  })
})
