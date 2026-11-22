import { describe, expect, it } from 'vitest'
import { clueSteps, finalSteps, type Step } from './steps'
import { Log, testGame } from './testing'

const started = (game = testGame()) => new Log(game).join('Anna', 'Ben', 'Chris').host({ type: 'gameStart' })
const show = (steps: Step[]) => steps.map((s) => `${s.id}:${s.status}`).join(' ')

describe('clueSteps', () => {
  it('is empty with no open clue', () => {
    expect(clueSteps(testGame(), started().state)).toEqual([])
  })

  it('open answer: buzz → judge → reveal → close, a wrong answer keeps judge current', () => {
    const l = started().host({ type: 'open', clueId: 'open100' })
    const st = () => show(clueSteps(l.game, l.state))
    expect(st()).toBe('buzz:current judge:todo reveal:todo close:todo')
    l.host({ type: 'buzzOpen', leadMs: 0 })
    expect(st()).toBe('buzz:done judge:current reveal:todo close:todo')
    l.buzz('p1', 300).buzz('p2', 400).host({ type: 'wrong', playerId: 'p1' })
    expect(st()).toBe('buzz:done judge:current reveal:todo close:todo')
    l.host({ type: 'correct', playerId: 'p2' })
    expect(st()).toBe('buzz:done judge:done reveal:current close:todo')
    l.host({ type: 'reveal' })
    expect(st()).toBe('buzz:done judge:done reveal:done close:current')
  })

  it('skipping ahead: reveal before anyone buzzed makes close current, skipped steps todo', () => {
    const l = started().host({ type: 'open', clueId: 'open100' }).host({ type: 'reveal' })
    expect(show(clueSteps(l.game, l.state))).toBe('buzz:todo judge:done reveal:done close:current')
  })

  it('options in a buzz mode come first', () => {
    const l = started().host({ type: 'open', clueId: 'buzz100' })
    expect(show(clueSteps(l.game, l.state))).toBe('options:current buzz:todo judge:todo reveal:todo close:todo')
    l.host({ type: 'optionsShow' })
    expect(show(clueSteps(l.game, l.state))).toBe('options:done buzz:current judge:todo reveal:todo close:todo')
  })

  it('everyone answers: options → closeAnswers → reveal → close', () => {
    const l = started().host({ type: 'open', clueId: 'all200' })
    expect(show(clueSteps(l.game, l.state))).toBe('options:current closeAnswers:todo reveal:todo close:todo')
    l.host({ type: 'optionsShow' }).pick('p1', 'b')
    expect(show(clueSteps(l.game, l.state))).toBe('options:done closeAnswers:current reveal:todo close:todo')
    l.host({ type: 'answersClose', reason: 'host' })
    expect(show(clueSteps(l.game, l.state))).toBe('options:done closeAnswers:done reveal:current close:todo')
  })

  it('Daily Double, open answer: ddConfirm → judge → reveal → close', () => {
    const l = started().host({ type: 'open', clueId: 'dd200', ddPlayerId: 'p1' })
    expect(show(clueSteps(l.game, l.state))).toBe('ddConfirm:current judge:todo reveal:todo close:todo')
    l.add('p1', { type: 'ddWager', playerId: 'p1', amount: 50 }).host({ type: 'ddConfirm' })
    expect(show(clueSteps(l.game, l.state))).toBe('ddConfirm:done judge:current reveal:todo close:todo')
    l.host({ type: 'correct', playerId: 'p1' })
    expect(show(clueSteps(l.game, l.state))).toBe('ddConfirm:done judge:done reveal:current close:todo')
  })

  it('Daily Double judged wrong: no buzzers to reopen, so judging is done', () => {
    const l = started().host({ type: 'open', clueId: 'dd200', ddPlayerId: 'p1' })
    l.add('p1', { type: 'ddWager', playerId: 'p1', amount: 50 }).host({ type: 'ddConfirm' }).host({ type: 'wrong', playerId: 'p1' })
    expect(show(clueSteps(l.game, l.state))).toBe('ddConfirm:done judge:done reveal:current close:todo')
  })

  it('Daily Double with options: ddConfirm → options → judge → reveal → close', () => {
    const game = testGame()
    game.rounds[0]!.categories[1]!.clues[0]!.dailyDouble = true // buzz100
    const l = started(game).host({ type: 'open', clueId: 'buzz100', ddPlayerId: 'p1' })
    expect(show(clueSteps(l.game, l.state))).toBe('ddConfirm:current options:todo judge:todo reveal:todo close:todo')
    l.add('p1', { type: 'ddWager', playerId: 'p1', amount: 50 }).host({ type: 'ddConfirm' })
    expect(show(clueSteps(l.game, l.state))).toBe('ddConfirm:done options:current judge:todo reveal:todo close:todo')
    l.host({ type: 'optionsShow' })
    expect(show(clueSteps(l.game, l.state))).toBe('ddConfirm:done options:done judge:current reveal:todo close:todo')
  })
})

describe('finalSteps', () => {
  const toFinal = () => {
    const l = started()
    l.host({ type: 'open', clueId: 'open100' }).host({ type: 'buzzOpen', leadMs: 0 }).buzz('p1', 300)
    l.host({ type: 'correct', playerId: 'p1' }).host({ type: 'close' })
    return l.host({ type: 'finalStart' })
  }

  it('is empty with no final', () => {
    expect(finalSteps(started().state)).toEqual([])
  })

  it('finalQuestion → closeAnswers → finalJudge → podium', () => {
    const l = toFinal()
    const st = () => show(finalSteps(l.state))
    expect(st()).toBe('finalQuestion:current closeAnswers:todo finalJudge:todo podium:todo')
    l.add('p1', { type: 'finalWager', playerId: 'p1', amount: 50 }).host({ type: 'finalShowQuestion' })
    expect(st()).toBe('finalQuestion:done closeAnswers:current finalJudge:todo podium:todo')
    l.add('p1', { type: 'finalAnswer', playerId: 'p1', text: 'Bell' }).host({ type: 'answersClose', reason: 'host' })
    expect(st()).toBe('finalQuestion:done closeAnswers:done finalJudge:current podium:todo')
    l.host({ type: 'finalReveal', scorerId: 'p1', step: 'answer' }).host({ type: 'finalMark', scorerId: 'p1', correct: true })
    expect(st()).toBe('finalQuestion:done closeAnswers:done finalJudge:done podium:current')
  })

  it('nobody eligible: judging counts as done, podium is current', () => {
    const l = started().host({ type: 'finalStart' })
    expect(show(finalSteps(l.state))).toBe('finalQuestion:todo closeAnswers:todo finalJudge:done podium:current')
  })
})
