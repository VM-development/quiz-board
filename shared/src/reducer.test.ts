import { describe, expect, it } from 'vitest'
import { reduce } from './reducer'
import { currentAnswerer } from './state'
import { Log, testGame } from './testing'
import type { Settings } from './types'

const started = (settings: Partial<Settings> = {}) =>
  new Log(testGame(settings)).join('Anna', 'Ben', 'Chris').host({ type: 'gameStart' })

describe('timer and buzz close', () => {
  it('timerStop keeps the remaining time and timerStart resumes it', () => {
    const l = started().host({ type: 'open', clueId: 'open100' })
    l.host({ type: 'timerStart', durationMs: 20_000 }).host({ type: 'timerStop', remainingMs: 12_345 })
    expect(l.state.timer).toEqual({ status: 'stopped', durationMs: 20_000, remainingMs: 12_345 })
    l.host({ type: 'timerStart', durationMs: 12_345 })
    expect(l.state.timer).toEqual({ status: 'running', durationMs: 12_345, remainingMs: null })
    l.server({ type: 'timerEnd' })
    expect(l.state.timer).toEqual({ status: 'ended', durationMs: 12_345, remainingMs: 0 })
  })

  it('buzzClose during the grace window fixes #1', () => {
    const l = started().host({ type: 'open', clueId: 'open100' }).server({ type: 'buzzOpen', leadMs: 0 })
    l.buzz('p1', 300).host({ type: 'buzzClose' })
    expect(l.state.current!.buzzOpen).toBe(false)
    expect(l.state.current!.buzzLocked).toBe(true)
  })

  it('a buzzOpen after a locking buzzClose resets the lock and ranks the new wave by press time', () => {
    const l = started().host({ type: 'open', clueId: 'open100' }).server({ type: 'buzzOpen', leadMs: 0 })
    l.buzz('p1', 300).host({ type: 'buzzClose' })
    expect(l.state.current!.buzzLocked).toBe(true)
    l.host({ type: 'buzzOpen', leadMs: 0 })
    expect(l.state.current!.buzzLocked).toBe(false)
    l.buzz('p2', 500).buzz('p1', 200).buzz('p3', 350)
    expect(l.state.current!.queue.map((q) => [q.playerId, q.late])).toEqual([
      ['p1', false],
      ['p3', false],
      ['p2', false],
    ])
  })
})

describe('open clue buzzing', () => {
  it('orders buzzes by reaction time, not arrival order', () => {
    const l = started().host({ type: 'open', clueId: 'open100' }).host({ type: 'buzzOpen', leadMs: 200 })
    l.buzz('p2', 480).buzz('p1', 412).buzz('p3', 722)
    expect(l.state.current!.queue.map((q) => q.playerId)).toEqual(['p1', 'p2', 'p3'])
  })

  it('wrong passes to the next in queue; wrongSubtracts applies', () => {
    const l = started().host({ type: 'open', clueId: 'open100' }).host({ type: 'buzzOpen', leadMs: 0 })
    l.buzz('p1', 400).buzz('p2', 450).host({ type: 'wrong', playerId: 'p1' })
    expect(currentAnswerer(l.state.current!)!.playerId).toBe('p2')
    l.host({ type: 'correct', playerId: 'p2' }).host({ type: 'close' })
    expect(l.scores).toEqual({ p1: -100, p2: 100, p3: 0 })
    expect(l.state.played).toEqual(['open100'])
    expect(l.state.phase).toBe('board')
  })

  it('wrong is 0 when wrongSubtracts is off', () => {
    const l = started({ wrongSubtracts: false }).host({ type: 'open', clueId: 'open100' }).host({ type: 'buzzOpen', leadMs: 0 })
    l.buzz('p1', 400).host({ type: 'wrong', playerId: 'p1' })
    expect(l.scores.p1).toBe(0)
  })

  it('a player who answered wrong cannot buzz again after reopen', () => {
    const l = started().host({ type: 'open', clueId: 'open100' }).host({ type: 'buzzOpen', leadMs: 0 })
    l.buzz('p1', 400).host({ type: 'wrong', playerId: 'p1' }).server({ type: 'buzzOpen', leadMs: 200 })
    expect(() => l.buzz('p1', 300)).toThrow(/locked-out/)
    l.buzz('p2', 300)
    expect(l.state.current!.queue.map((q) => q.playerId)).toEqual(['p2'])
  })

  it('buzzers stay open after a wrong answer so others can still join the queue', () => {
    const l = started().host({ type: 'open', clueId: 'open100' }).host({ type: 'buzzOpen', leadMs: 0 })
    l.buzz('p1', 400).host({ type: 'wrong', playerId: 'p1' })
    expect(l.state.current!.buzzOpen).toBe(true)
    l.buzz('p2', 900)
    expect(currentAnswerer(l.state.current!)!.playerId).toBe('p2')
    expect(() => l.host({ type: 'buzzOpen', leadMs: 0 })).toThrow(/already/)
  })

  it('refuses buzzes while closed and duplicate buzzes', () => {
    const l = started().host({ type: 'open', clueId: 'open100' })
    expect(() => l.buzz('p1', 100)).toThrow(/closed/)
    l.host({ type: 'buzzOpen', leadMs: 0 }).buzz('p1', 100)
    expect(() => l.buzz('p1', 90)).toThrow(/already/)
  })

  it('a late buzz after the lock never takes #1', () => {
    const l = started().host({ type: 'open', clueId: 'open100' }).host({ type: 'buzzOpen', leadMs: 0 })
    l.buzz('p1', 400).server({ type: 'buzzLock' }).buzz('p2', 300, true)
    expect(l.state.current!.queue.map((q) => [q.playerId, q.late])).toEqual([
      ['p1', false],
      ['p2', true],
    ])
    l.host({ type: 'buzzSwap', a: 'p1', b: 'p2' })
    expect(l.state.current!.queue.map((q) => q.playerId)).toEqual(['p2', 'p1'])
  })

  it('after every queued answer is judged wrong, the next wave is a fresh race after the judged entries', () => {
    const l = started().host({ type: 'open', clueId: 'open100' }).host({ type: 'buzzOpen', leadMs: 0 })
    l.buzz('p1', 400).server({ type: 'buzzLock' }).host({ type: 'wrong', playerId: 'p1' })
    expect(l.state.current!.buzzLocked).toBe(false)
    l.buzz('p2', 350).buzz('p3', 300) // both claim to beat the judged p1, and p3 arrives second
    expect(l.state.current!.queue.map((q) => q.playerId)).toEqual(['p1', 'p3', 'p2'])
  })

  it('a wrong Buzz & choose pick by the last queued player unlocks the next wave', () => {
    const l = started().host({ type: 'open', clueId: 'buzz100' }).host({ type: 'optionsShow' }).host({ type: 'buzzOpen', leadMs: 0 })
    l.buzz('p1', 300).server({ type: 'buzzLock' }).pick('p1', 'a')
    expect(l.state.current!.buzzLocked).toBe(false)
  })

  it('kicking the locked answerer with nobody behind unlocks the next wave', () => {
    const l = started().host({ type: 'open', clueId: 'open100' }).host({ type: 'buzzOpen', leadMs: 0 })
    l.buzz('p1', 400).server({ type: 'buzzLock' }).host({ type: 'playerKick', playerId: 'p1' })
    expect(l.state.current!.buzzLocked).toBe(false)
  })

  it('players can only act as themselves; players cannot send host commands', () => {
    const l = started().host({ type: 'open', clueId: 'open100' }).host({ type: 'buzzOpen', leadMs: 0 })
    expect(() => l.add('p2', { type: 'buzz', playerId: 'p1', reactionMs: 1, uncertaintyMs: 1, late: false })).toThrow(/forbidden/)
    expect(() => l.add('host', { type: 'buzz', playerId: 'p1', reactionMs: 1, uncertaintyMs: 1, late: false })).toThrow(/forbidden/)
    expect(() => l.add('p1', { type: 'close' })).toThrow(/forbidden/)
    expect(() => l.add('host', { type: 'buzzLock' })).toThrow(/forbidden/)
  })

  it('apply is lenient: an inapplicable raw event changes nothing', () => {
    const l = started()
    const before = JSON.stringify(l.state)
    l.raw('p1', { type: 'buzz', playerId: 'p1', reactionMs: 1, uncertaintyMs: 1, late: false })
    expect(JSON.stringify(l.state)).toBe(before)
  })
})

describe('MC Buzz & choose', () => {
  it('a wrong pick greys the option and passes to the next in queue', () => {
    const l = started().host({ type: 'open', clueId: 'buzz100' })
    expect(() => l.pick('p1', 'a')).toThrow(/not-shown/)
    l.host({ type: 'optionsShow' }).host({ type: 'buzzOpen', leadMs: 0 }).buzz('p1', 300).buzz('p2', 350).server({ type: 'buzzLock' })
    expect(() => l.pick('p2', 'c')).toThrow(/not-yours/)
    l.pick('p1', 'a')
    expect(l.state.current!.greyed).toEqual(['a'])
    expect(() => l.pick('p2', 'a')).toThrow(/greyed/)
    l.pick('p2', 'c').host({ type: 'close' })
    expect(l.scores).toEqual({ p1: -100, p2: 100, p3: 0 })
  })
})

describe('MC Everyone answers', () => {
  const openAll = (settings: Partial<Settings> = {}) =>
    started(settings).host({ type: 'open', clueId: 'all200' }).host({ type: 'optionsShow' })

  it('cannot open buzzers', () => {
    expect(() => openAll().host({ type: 'buzzOpen', leadMs: 0 })).toThrow(/no-buzz/)
  })

  it('locks one pick each and judges at close; wrong is 0 by default', () => {
    const l = openAll().pick('p1', 'b').pick('p2', 'a')
    expect(l.state.current!.judgments).toEqual({})
    expect(() => l.pick('p1', 'c')).toThrow(/already/)
    l.server({ type: 'answersClose', reason: 'timer' })
    expect(() => l.pick('p3', 'b')).toThrow(/closed/)
    l.host({ type: 'reveal' }).host({ type: 'close' })
    expect(l.scores).toEqual({ p1: 200, p2: 0, p3: 0 })
  })

  it('answersClose idles the timer unless the timer closed it; reveal idles it', () => {
    const t = () => openAll().server({ type: 'timerStart', durationMs: 20000 })
    expect(t().server({ type: 'answersClose', reason: 'all' }).state.timer.status).toBe('idle')
    const l = t().server({ type: 'timerEnd' }).server({ type: 'answersClose', reason: 'timer' })
    expect(l.state.timer.status).toBe('ended')
    expect(l.host({ type: 'reveal' }).state.timer.status).toBe('idle')
  })

  it('the host restarting the timer after time ran out reopens answers until it ends again', () => {
    const l = openAll().server({ type: 'timerStart', durationMs: 20000 }).pick('p1', 'b')
    l.server({ type: 'timerEnd' }).server({ type: 'answersClose', reason: 'timer' })
    expect(() => l.pick('p2', 'b')).toThrow(/closed/)
    l.host({ type: 'timerStart', durationMs: 20000 })
    expect(l.state.current!.answersClosed).toBe(false)
    expect(() => l.pick('p1', 'a')).toThrow(/already/) // the first answer stays locked
    l.pick('p2', 'b').server({ type: 'timerEnd' }).server({ type: 'answersClose', reason: 'timer' })
    expect(() => l.pick('p3', 'b')).toThrow(/closed/)
    l.host({ type: 'reveal' }).host({ type: 'timerStart', durationMs: 20000 })
    expect(l.state.current!.answersClosed).toBe(true) // never after the reveal
    expect(l.host({ type: 'close' }).scores).toEqual({ p1: 200, p2: 200, p3: 0 })
  })

  it('mcWrongSubtracts', () => {
    const l = openAll({ mcWrongSubtracts: true }).pick('p2', 'a').host({ type: 'answersClose', reason: 'host' })
    expect(l.scores.p2).toBe(-200)
  })

  it('speed scoring', () => {
    const l = openAll({ mcSpeedScoring: true, timerSec: 20 }).pick('p1', 'b', 0).pick('p2', 'b', 10000).pick('p3', 'b', 20000)
    l.server({ type: 'answersClose', reason: 'all' })
    expect(l.scores).toEqual({ p1: 200, p2: 150, p3: 100 })
  })

  it('reveal closes answers; host override flips a judgement', () => {
    const l = openAll().pick('p2', 'a').host({ type: 'reveal' })
    expect(l.state.current!.answersClosed).toBe(true)
    l.host({ type: 'judgeOverride', scorerId: 'p2', correct: true })
    expect(l.scores.p2).toBe(200)
  })

  it('options can be reordered and must be a permutation', () => {
    const l = started().host({ type: 'open', clueId: 'all200' })
    expect(() => l.host({ type: 'optionsOrder', order: ['a', 'b'] })).toThrow(/bad-order/)
    l.host({ type: 'optionsOrder', order: ['c', 'a', 'b'] })
    expect(l.state.current!.optionOrder).toEqual(['c', 'a', 'b'])
  })
})

describe('Daily Double', () => {
  it('needs a player when opened', () => {
    expect(() => started().host({ type: 'open', clueId: 'dd200' })).toThrow(/dd-player/)
    expect(() => started().host({ type: 'open', clueId: 'open100', ddPlayerId: 'p1' })).toThrow(/not-dd/)
  })

  it('wager is bounded by max(score, top value); wrong subtracts it', () => {
    const l = started().host({ type: 'open', clueId: 'dd200', ddPlayerId: 'p1' })
    expect(() => l.host({ type: 'buzzOpen', leadMs: 0 })).toThrow(/no-buzz/)
    expect(() => l.add('p1', { type: 'ddWager', playerId: 'p1', amount: 201 })).toThrow(/too-high/)
    expect(() => l.add('p2', { type: 'ddWager', playerId: 'p2', amount: 100 })).toThrow(/not-yours/)
    expect(() => l.host({ type: 'ddConfirm' })).toThrow(/phase/)
    l.add('p1', { type: 'ddWager', playerId: 'p1', amount: 50 }).add('p1', { type: 'ddWager', playerId: 'p1', amount: 150 })
    l.host({ type: 'ddConfirm' })
    expect(() => l.add('p1', { type: 'ddWager', playerId: 'p1', amount: 10 })).toThrow(/phase/)
    l.host({ type: 'wrong', playerId: 'p1' }).host({ type: 'close' })
    expect(l.scores.p1).toBe(-150)
  })
})

describe('final round', () => {
  it('only positive scores play; wagers bounded by score; marks apply the wager', () => {
    const l = started()
    l.host({ type: 'open', clueId: 'open100' }).host({ type: 'buzzOpen', leadMs: 0 }).buzz('p1', 300)
    l.host({ type: 'correct', playerId: 'p1' }).host({ type: 'close' })
    l.host({ type: 'open', clueId: 'all200' }).host({ type: 'optionsShow' }).pick('p2', 'b').pick('p1', 'a')
    l.host({ type: 'reveal' }).host({ type: 'close' })
    expect(l.scores).toEqual({ p1: 100, p2: 200, p3: 0 })

    l.host({ type: 'finalStart' })
    expect(l.state.final!.eligible).toEqual(['p1', 'p2'])
    expect(() => l.add('p3', { type: 'finalWager', playerId: 'p3', amount: 0 })).toThrow(/not-eligible/)
    expect(() => l.add('p1', { type: 'finalWager', playerId: 'p1', amount: 101 })).toThrow(/too-high/)
    expect(() => l.add('p1', { type: 'finalAnswer', playerId: 'p1', text: 'x' })).toThrow(/phase/)
    l.add('p1', { type: 'finalWager', playerId: 'p1', amount: 100 }).add('p2', { type: 'finalWager', playerId: 'p2', amount: 50 })
    l.host({ type: 'finalShowQuestion' })
    expect(() => l.add('p1', { type: 'finalAnswer', playerId: 'p1', text: '  ' })).toThrow(/empty/)
    l.add('p1', { type: 'finalAnswer', playerId: 'p1', text: 'Bell' }).add('p2', { type: 'finalAnswer', playerId: 'p2', text: 'Edison' })
    l.host({ type: 'answersClose', reason: 'host' }).host({ type: 'finalReveal', scorerId: 'p1', step: 'answer' }).host({ type: 'finalMark', scorerId: 'p1', correct: true })
    l.host({ type: 'finalReveal', scorerId: 'p2', step: 'answer' }).host({ type: 'finalMark', scorerId: 'p2', correct: false })
    expect(l.scores).toEqual({ p1: 200, p2: 150, p3: 0 })
    l.host({ type: 'showPodium' })
    expect(l.state.phase).toBe('podium')
  })

  it('the host restarting the timer after time ran out reopens final answers, but not during the reveal', () => {
    const l = started().host({ type: 'adjust', scorerId: 'p1', delta: 300 }).host({ type: 'adjust', scorerId: 'p2', delta: 300 })
    l.host({ type: 'finalStart' }).add('p1', { type: 'finalWager', playerId: 'p1', amount: 100 }).add('p2', { type: 'finalWager', playerId: 'p2', amount: 100 })
    l.host({ type: 'finalShowQuestion' }).server({ type: 'timerStart', durationMs: 20000 }).add('p1', { type: 'finalAnswer', playerId: 'p1', text: 'Bell' })
    l.server({ type: 'timerEnd' }).server({ type: 'answersClose', reason: 'timer' })
    expect(() => l.add('p2', { type: 'finalAnswer', playerId: 'p2', text: 'Edison' })).toThrow(/phase/)
    l.host({ type: 'timerStart', durationMs: 20000 }).add('p2', { type: 'finalAnswer', playerId: 'p2', text: 'Edison' })
    expect(Object.keys(l.state.final!.answers)).toEqual(['p1', 'p2'])
    l.host({ type: 'answersClose', reason: 'host' }).host({ type: 'finalReveal', scorerId: 'p1', step: 'answer' }).host({ type: 'timerStart', durationMs: 20000 })
    expect(l.state.final!.closed).toBe(true)
  })

  it('MC final is auto-marked on answer reveal', () => {
    const game = testGame()
    game.final = {
      category: 'F',
      kind: 'choice',
      question: { text: 'Q' },
      answer: { text: 'ANS_SECRET final' },
      options: [
        { id: 'x', text: 'X' },
        { id: 'y', text: 'Y' },
      ],
      correctOptionId: 'y',
    }
    const l = new Log(game).join('Anna').host({ type: 'gameStart' }).host({ type: 'adjust', scorerId: 'p1', delta: 300 })
    l.host({ type: 'finalStart' }).add('p1', { type: 'finalWager', playerId: 'p1', amount: 100 }).host({ type: 'finalShowQuestion' })
    expect(() => l.add('p1', { type: 'finalAnswer', playerId: 'p1', optionId: 'z' })).toThrow(/no-option/)
    l.add('p1', { type: 'finalAnswer', playerId: 'p1', optionId: 'y' }).host({ type: 'answersClose', reason: 'host' }).host({ type: 'finalReveal', scorerId: 'p1', step: 'answer' })
    expect(l.state.final!.marks).toEqual({ p1: true })
    expect(l.scores.p1).toBe(400)
  })
})

describe('team mode', () => {
  const teams = () =>
    new Log(testGame({ teamMode: true }))
      .join('Anna', 'Ben', 'Chris')
      .host({ type: 'teamCreate', team: { id: 'red', name: 'Red', color: '#f00' } })
      .host({ type: 'teamCreate', team: { id: 'blue', name: 'Blue', color: '#00f' } })
      .host({ type: 'teamAssign', playerId: 'p1', teamId: 'red' })
      .host({ type: 'teamAssign', playerId: 'p2', teamId: 'red' })
      .host({ type: 'teamAssign', playerId: 'p3', teamId: 'blue' })
      .host({ type: 'gameStart' })

  it('one buzz per team, points go to the team', () => {
    const l = teams().host({ type: 'open', clueId: 'open100' }).host({ type: 'buzzOpen', leadMs: 0 }).buzz('p1', 400)
    expect(() => l.buzz('p2', 300)).toThrow(/already/)
    l.buzz('p3', 500).host({ type: 'correct', playerId: 'p1' }).host({ type: 'close' })
    expect(l.scores).toEqual({ red: 100, blue: 0 })
  })

  it('Everyone answers: the first pick counts for the team', () => {
    const l = teams().host({ type: 'open', clueId: 'all200' }).host({ type: 'optionsShow' }).pick('p1', 'a')
    expect(() => l.pick('p2', 'b')).toThrow(/already/)
    l.pick('p3', 'b').host({ type: 'reveal' })
    expect(l.scores).toEqual({ red: 0, blue: 200 })
  })

  it('assigning to an unknown team is refused', () => {
    expect(() => teams().host({ type: 'teamAssign', playerId: 'p1', teamId: 'green' })).toThrow(/no-team/)
  })
})

describe('end of the game', () => {
  const playAll = (final: boolean) => {
    const game = testGame()
    if (!final) delete game.final
    const l = new Log(game).join('Anna').host({ type: 'gameStart' })
    for (const clueId of ['open100', 'all200', 'buzz100']) l.host({ type: 'open', clueId }).host({ type: 'close' })
    expect(l.state.phase).toBe('board')
    return l.host({ type: 'open', clueId: 'dd200', ddPlayerId: 'p1' }).host({ type: 'close' })
  }
  it('closing the last clue shows the standings when there is no final round; undo goes back', () => {
    const l = playAll(false)
    expect(l.state.phase).toBe('podium')
    expect(l.undo().state.phase).toBe('clue')
  })
  it('with a final round the board stays, for the host to start the final', () => {
    expect(playAll(true).state.phase).toBe('board')
  })
})

describe('reopening a played tile', () => {
  it('resumes the earlier run, so points are not counted twice', () => {
    const l = started().host({ type: 'open', clueId: 'open100' }).host({ type: 'buzzOpen', leadMs: 0 }).buzz('p1', 300)
    l.host({ type: 'correct', playerId: 'p1' }).host({ type: 'close' })
    l.host({ type: 'open', clueId: 'open100' })
    expect(l.state.current!.judgments).toEqual({ p1: true })
    l.host({ type: 'putBack' })
    expect(l.scores.p1).toBe(100)
    expect(l.state.runs).toHaveLength(1)
  })

  it('a clue closed or put back with buzzers open comes back closed, queue intact', () => {
    const l = started().host({ type: 'open', clueId: 'open100' }).host({ type: 'buzzOpen', leadMs: 0 }).buzz('p1', 300)
    l.host({ type: 'wrong', playerId: 'p1' }).host({ type: 'close' })
    expect(l.state.runs.at(-1)!.buzzOpen).toBe(false)
    l.host({ type: 'open', clueId: 'open100' }).host({ type: 'buzzOpen', leadMs: 0 }).host({ type: 'putBack' })
    expect(l.state.runs.at(-1)!.buzzOpen).toBe(false)
    l.host({ type: 'open', clueId: 'open100' })
    expect(l.state.current!.buzzOpen).toBe(false)
    expect(l.state.current!.judgments).toEqual({ p1: false })
  })
})

describe('reduce', () => {
  it('is deterministic', () => {
    const l = started().host({ type: 'open', clueId: 'open100' })
    expect(reduce(l.game, l.events)).toEqual(reduce(l.game, l.events))
  })
})

describe('final review fixes', () => {
  const ddMc = () => {
    const g = testGame()
    g.rounds[0]!.categories[1]!.clues[0]!.dailyDouble = true
    return g
  }

  it('Buzz & choose refuses a pick before #1 is locked', () => {
    const l = started().host({ type: 'open', clueId: 'buzz100' }).host({ type: 'optionsShow' }).host({ type: 'buzzOpen', leadMs: 0 }).buzz('p1', 300)
    expect(() => l.pick('p1', 'a')).toThrow(/not-locked/)
    // the reducer ignores it too
    l.raw('p1', { type: 'choicePick', playerId: 'p1', optionId: 'a', elapsedMs: 1, uncertaintyMs: 1 })
    expect(l.state.current!.picks).toEqual([])
  })

  it('finalReveal is refused at the category stage', () => {
    const l = started().host({ type: 'open', clueId: 'open100' }).host({ type: 'buzzOpen', leadMs: 0 }).buzz('p1', 1).host({ type: 'correct', playerId: 'p1' }).host({ type: 'close' })
    l.host({ type: 'finalStart' })
    expect(() => l.host({ type: 'finalReveal', scorerId: 'p1', step: 'answer' })).toThrow(/phase/)
  })

  it('Daily Double judging needs the DD scorer and a confirmed wager', () => {
    const l = started().host({ type: 'open', clueId: 'dd200', ddPlayerId: 'p1' })
    expect(() => l.host({ type: 'wrong', playerId: 'p2' })).toThrow(/not-yours/)
    expect(() => l.host({ type: 'wrong', playerId: 'p1' })).toThrow(/dd-unconfirmed/)
    expect(() => l.host({ type: 'correct', playerId: 'p1' })).toThrow(/dd-unconfirmed/)
  })

  it('closing an Everyone-answers clue judges its picks, and picks are then refused on reopen', () => {
    const l = started().host({ type: 'open', clueId: 'all200' }).host({ type: 'optionsShow' }).pick('p1', 'b').host({ type: 'close' })
    expect(l.scores.p1).toBe(200)
    l.host({ type: 'open', clueId: 'all200' })
    expect(() => l.pick('p2', 'a')).toThrow(/closed/)
  })

  it('a buzz after the clue is done is refused', () => {
    const l = started().host({ type: 'open', clueId: 'open100' }).host({ type: 'buzzOpen', leadMs: 0 })
    l.buzz('p1', 100).host({ type: 'judgeOverride', scorerId: 'p1', correct: true })
    expect(() => l.buzz('p2', 100)).toThrow(/done/)
  })

  it('a kicked player cannot act', () => {
    const l = started().host({ type: 'playerKick', playerId: 'p1' })
    expect(() => l.add('p1', { type: 'finalWager', playerId: 'p1', amount: 0 })).toThrow(/no-player/)
  })

  it('kicking a buzzed player drops their unjudged queue entry', () => {
    const l = started().host({ type: 'open', clueId: 'open100' }).host({ type: 'buzzOpen', leadMs: 0 }).buzz('p1', 100).buzz('p2', 200)
    l.host({ type: 'playerKick', playerId: 'p1' })
    expect(currentAnswerer(l.state.current!)!.playerId).toBe('p2')
  })

  it('team changes are refused during a clue', () => {
    const l = started().host({ type: 'teamCreate', team: { id: 'red', name: 'Red', color: '#f00' } })
    l.host({ type: 'open', clueId: 'open100' })
    expect(() => l.host({ type: 'teamAssign', playerId: 'p1', teamId: 'red' })).toThrow(/phase/)
  })

  it('a Daily Double MC pick needs no buzz lock', () => {
    const l = new Log(ddMc()).join('Anna').host({ type: 'gameStart' }).host({ type: 'open', clueId: 'buzz100', ddPlayerId: 'p1' })
    l.add('p1', { type: 'ddWager', playerId: 'p1', amount: 100 }).host({ type: 'ddConfirm' }).host({ type: 'optionsShow' }).pick('p1', 'c')
    expect(l.state.current!.judgments).toEqual({ p1: true })
  })
})
