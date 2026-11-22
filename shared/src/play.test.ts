import { describe, expect, it } from 'vitest'
import { distribution, hostKeyAction, optionMarks, phoneScreen, progressLine, speedRanking, standings } from './play'
import { Log, testGame } from './testing'
import { viewFor, type PublicView } from './view'

const started = (s = {}) => new Log(testGame(s)).join('Anna', 'Ben', 'Chris').host({ type: 'gameStart' })
const pv = (l: Log, id: string) => viewFor(l.game, l.state, 'player', id) as PublicView
const screen = (l: Log, id: string, opts = true) => phoneScreen(pv(l, id), opts)
const key = (l: Log, k: string, shift = false) => hostKeyAction(l.game, l.state, k, { shift, meta: false, ctrl: false })
const withFinal = () => started().host({ type: 'open', clueId: 'open100' }).host({ type: 'correct', playerId: 'p1' }).host({ type: 'close' }).host({ type: 'finalStart' })

describe('phoneScreen', () => {
  it('lobby, board, podium', () => {
    const l = new Log(testGame()).join('Anna', 'Ben')
    expect(screen(l, 'p1')).toEqual({ kind: 'lobby' })
    l.host({ type: 'gameStart' })
    expect(screen(l, 'p1')).toEqual({ kind: 'wait', key: 'phone.watch' })
    l.host({ type: 'open', clueId: 'open100' }).host({ type: 'correct', playerId: 'p2' }).host({ type: 'close' }).host({ type: 'showPodium' })
    expect(screen(l, 'p2')).toEqual({ kind: 'podium', place: 1 })
    expect(screen(l, 'p1')).toEqual({ kind: 'podium', place: 2 })
  })

  it('Daily Double: wager, out loud, not mine', () => {
    const l = started().host({ type: 'open', clueId: 'dd200', ddPlayerId: 'p1' })
    expect(screen(l, 'p1')).toMatchObject({ kind: 'ddWager', current: null })
    expect(screen(l, 'p2')).toEqual({ kind: 'answering', name: 'Anna' })
    l.add('p1', { type: 'ddWager', playerId: 'p1', amount: 100 })
    expect(screen(l, 'p1')).toMatchObject({ kind: 'ddWager', current: 100 })
    l.host({ type: 'ddConfirm' })
    expect(screen(l, 'p1')).toEqual({ kind: 'wait', key: 'phone.outLoud' })
  })

  it('Daily Double with options', () => {
    const g = testGame()
    const clue = g.rounds[0]!.categories[1]!.clues[1]!
    Object.assign(clue, { kind: 'choice', choiceMode: 'all', options: g.rounds[0]!.categories[0]!.clues[1]!.options, correctOptionId: 'a' })
    const l = new Log(g).join('Anna', 'Ben').host({ type: 'gameStart' }).host({ type: 'open', clueId: 'dd200', ddPlayerId: 'p1' })
    l.add('p1', { type: 'ddWager', playerId: 'p1', amount: 100 }).host({ type: 'ddConfirm' }).host({ type: 'optionsShow' })
    expect(screen(l, 'p1')).toEqual({ kind: 'options', canPick: true })
    l.pick('p1', 'a')
    expect(screen(l, 'p1')).toEqual({ kind: 'options', canPick: false })
  })

  it('open clue: armed, queued, answerer, others answering, locked out', () => {
    const l = started().host({ type: 'open', clueId: 'open100' })
    expect(screen(l, 'p1')).toEqual({ kind: 'buzz', armed: false, lockedOut: false })
    l.host({ type: 'buzzOpen', leadMs: 0 })
    expect(screen(l, 'p1')).toEqual({ kind: 'buzz', armed: true, lockedOut: false })
    l.buzz('p1', 300).buzz('p2', 400)
    expect(screen(l, 'p2')).toEqual({ kind: 'buzz', armed: false, lockedOut: false })
    l.server({ type: 'buzzLock' })
    expect(screen(l, 'p1')).toEqual({ kind: 'wait', key: 'phone.youAnswer' })
    expect(screen(l, 'p3')).toEqual({ kind: 'answering', name: 'Anna' })
    l.host({ type: 'wrong', playerId: 'p1' })
    expect(screen(l, 'p2')).toEqual({ kind: 'wait', key: 'phone.youAnswer' })
    expect(screen(l, 'p3')).toEqual({ kind: 'answering', name: 'Ben' })
    l.host({ type: 'wrong', playerId: 'p2' })
    expect(screen(l, 'p1')).toEqual({ kind: 'buzz', armed: false, lockedOut: true })
  })

  it('Buzz & choose: answerer picks, others watch', () => {
    const l = started().host({ type: 'open', clueId: 'buzz100' }).host({ type: 'buzzOpen', leadMs: 0 }).buzz('p1', 300).buzz('p2', 400).server({ type: 'buzzLock' })
    expect(screen(l, 'p1', false)).toEqual({ kind: 'wait', key: 'phone.youAnswer' })
    l.host({ type: 'optionsShow' })
    expect(screen(l, 'p1')).toEqual({ kind: 'options', canPick: true })
    expect(screen(l, 'p2')).toEqual({ kind: 'answering', name: 'Anna' })
    l.pick('p1', 'a') // wrong; p2 is next in the queue
    expect(screen(l, 'p2')).toEqual({ kind: 'options', canPick: true })
    expect(screen(l, 'p1')).toEqual({ kind: 'answering', name: 'Ben' })
    l.pick('p2', 'b') // wrong too, nobody left
    expect(screen(l, 'p1')).toEqual({ kind: 'buzz', armed: false, lockedOut: true })
  })

  it('Everyone answers: get ready, pick, locked in, result after reveal', () => {
    const l = started().host({ type: 'open', clueId: 'all200' }).host({ type: 'optionsShow' })
    expect(screen(l, 'p1', false)).toEqual({ kind: 'wait', key: 'phone.getReady' })
    expect(screen(l, 'p1')).toEqual({ kind: 'options', canPick: true })
    l.pick('p1', 'b').pick('p2', 'a')
    expect(screen(l, 'p1')).toEqual({ kind: 'lockedIn', key: 'phone.lockedIn' })
    l.host({ type: 'answersClose', reason: 'host' })
    expect(screen(l, 'p3')).toEqual({ kind: 'options', canPick: false })
    l.host({ type: 'reveal' })
    expect(screen(l, 'p1')).toEqual({ kind: 'wait', key: 'phone.correct' })
    expect(screen(l, 'p2')).toEqual({ kind: 'wait', key: 'phone.wrong' })
    expect(screen(l, 'p3')).toEqual({ kind: 'wait', key: 'phone.noAnswer' })
  })

  it('done clue: result for me if I played', () => {
    const l = started().host({ type: 'open', clueId: 'open100' }).host({ type: 'buzzOpen', leadMs: 0 }).buzz('p1', 300).server({ type: 'buzzLock' }).host({ type: 'correct', playerId: 'p1' })
    expect(screen(l, 'p1')).toEqual({ kind: 'wait', key: 'phone.correct' })
    expect(screen(l, 'p2')).toEqual({ kind: 'wait', key: 'phone.watch' })
  })

  it('team mode: shared wager, answering, lockout, progress counts teams', () => {
    const l = new Log(testGame({ teamMode: true })).join('Anna', 'Ben', 'Chris')
    l.host({ type: 'teamCreate', team: { id: 'red', name: 'Red', color: '#f00' } }).host({ type: 'teamCreate', team: { id: 'blue', name: 'Blue', color: '#00f' } })
    l.host({ type: 'teamAssign', playerId: 'p1', teamId: 'red' }).host({ type: 'teamAssign', playerId: 'p2', teamId: 'red' }).host({ type: 'teamAssign', playerId: 'p3', teamId: 'blue' }).host({ type: 'gameStart' })
    l.host({ type: 'open', clueId: 'dd200', ddPlayerId: 'p1' })
    expect(screen(l, 'p2')).toMatchObject({ kind: 'ddWager' })
    expect(screen(l, 'p3')).toEqual({ kind: 'answering', name: 'Anna' })
    l.host({ type: 'close' })
    l.host({ type: 'open', clueId: 'open100' }).host({ type: 'buzzOpen', leadMs: 0 }).buzz('p1', 300).server({ type: 'buzzLock' })
    expect(screen(l, 'p2')).toEqual({ kind: 'wait', key: 'phone.youAnswer' })
    l.host({ type: 'wrong', playerId: 'p1' })
    expect(screen(l, 'p2')).toEqual({ kind: 'buzz', armed: false, lockedOut: true })
    l.host({ type: 'close' }).host({ type: 'open', clueId: 'all200' }).host({ type: 'optionsShow' }).pick('p1', 'a')
    expect(progressLine(pv(l, 'p1'), ['p1', 'p2', 'p3'])).toEqual({ key: 'board.answered', done: 1, total: 2 })
  })

  it('final: wager, locked in, not eligible, answer, closed, reveal', () => {
    const l = withFinal()
    expect(screen(l, 'p1')).toEqual({ kind: 'finalWager', max: 100 })
    expect(screen(l, 'p2')).toEqual({ kind: 'wait', key: 'phone.watchingFinal' })
    l.add('p1', { type: 'finalWager', playerId: 'p1', amount: 50 })
    expect(screen(l, 'p1')).toEqual({ kind: 'lockedIn', key: 'phone.wagerLocked' })
    l.host({ type: 'finalShowQuestion' })
    expect(screen(l, 'p1')).toEqual({ kind: 'finalAnswer', choice: false })
    l.add('p1', { type: 'finalAnswer', playerId: 'p1', text: 'x' })
    expect(screen(l, 'p1')).toEqual({ kind: 'lockedIn', key: 'phone.answerLocked' })
    l.host({ type: 'answersClose', reason: 'host' }).host({ type: 'finalReveal', scorerId: 'p1', what: 'answer' } as never)
    expect(screen(l, 'p1')).toEqual({ kind: 'wait', key: 'phone.reveal' })
  })

  it('final: time is up, and choice final', () => {
    const l = withFinal().add('p1', { type: 'finalWager', playerId: 'p1', amount: 50 }).host({ type: 'finalShowQuestion' }).host({ type: 'answersClose', reason: 'host' })
    expect(screen(l, 'p1')).toEqual({ kind: 'wait', key: 'phone.timeUp' })
    const g = testGame()
    Object.assign(g.final!, { kind: 'choice', options: [{ id: 'x', text: 'X' }, { id: 'y', text: 'Y' }], correctOptionId: 'x' })
    const c = new Log(g).join('Anna', 'Ben', 'Chris').host({ type: 'gameStart' }).host({ type: 'open', clueId: 'open100' }).host({ type: 'correct', playerId: 'p1' }).host({ type: 'close' }).host({ type: 'finalStart' })
    c.add('p1', { type: 'finalWager', playerId: 'p1', amount: 50 }).host({ type: 'finalShowQuestion' })
    expect(screen(c, 'p1')).toEqual({ kind: 'finalAnswer', choice: true })
  })
})

describe('optionMarks / distribution / speedRanking', () => {
  const played = () => started().host({ type: 'open', clueId: 'all200' }).host({ type: 'optionsShow' }).pick('p1', 'b', 1204).pick('p2', 'b', 1522).pick('p3', 'a', 900)
  it('marks: mine before reveal, correct/wrong after', () => {
    const l = played()
    expect(optionMarks(pv(l, 'p3').current!)).toEqual({ a: 'mine', b: 'idle', c: 'idle' })
    l.host({ type: 'answersClose', reason: 'host' }).host({ type: 'reveal' })
    expect(optionMarks(pv(l, 'p3').current!)).toEqual({ a: 'wrong', b: 'correct', c: 'idle' })
  })
  it('marks: greyed in Buzz & choose', () => {
    const l = started().host({ type: 'open', clueId: 'buzz100' }).host({ type: 'buzzOpen', leadMs: 0 }).buzz('p1', 300).server({ type: 'buzzLock' }).host({ type: 'optionsShow' }).pick('p1', 'a')
    expect(optionMarks(pv(l, 'p2').current!).a).toBe('greyed')
    expect(optionMarks(pv(l, 'p1').current!).a).toBe('greyed')
  })
  it('distribution is null before reveal, then counts and colours', () => {
    const l = played()
    expect(distribution(pv(l, 'p1').current!, pv(l, 'p1').players)).toBeNull()
    l.host({ type: 'answersClose', reason: 'host' }).host({ type: 'reveal' })
    const v = pv(l, 'p1')
    expect(distribution(v.current!, v.players)).toEqual({ a: { count: 1, colors: ['#ff3b30'] }, b: { count: 2, colors: ['#ff3b30', '#ff3b30'] }, c: { count: 0, colors: [] } })
  })
  it('speed ranking: correct picks fastest first', () => {
    const l = played().host({ type: 'answersClose', reason: 'host' }).host({ type: 'reveal' })
    expect(speedRanking(pv(l, 'p1').current!)).toEqual([
      { playerId: 'p1', text: '1.204 s', tie: false },
      { playerId: 'p2', text: '+0.318 s', tie: false },
    ])
    expect(speedRanking(pv(played(), 'p1').current!)).toEqual([])
  })
})

describe('standings', () => {
  it('sorts and shares places', () => {
    expect(standings({ a: 100, b: 300, c: 300, d: 50 })).toEqual([
      { scorerId: 'b', score: 300, place: 1 },
      { scorerId: 'c', score: 300, place: 1 },
      { scorerId: 'a', score: 100, place: 3 },
      { scorerId: 'd', score: 50, place: 4 },
    ])
  })
})

describe('progressLine', () => {
  it('all mode: answered over connected scorers', () => {
    const l = started().host({ type: 'open', clueId: 'all200' }).host({ type: 'optionsShow' }).pick('p1', 'a')
    expect(progressLine(pv(l, 'p1'), ['p1', 'p2', 'p3'])).toEqual({ key: 'board.answered', done: 1, total: 3 })
    expect(progressLine(pv(l, 'p1'), ['p1', 'p2'])).toEqual({ key: 'board.answered', done: 1, total: 2 })
    expect(progressLine(pv(started().host({ type: 'open', clueId: 'open100' }), 'p1'), ['p1'])).toBeNull()
  })
  it('final: locked in', () => {
    const l = withFinal()
    expect(progressLine(pv(l, 'p1'), ['p1', 'p2'])).toEqual({ key: 'board.lockedIn', done: 0, total: 1 })
    l.add('p1', { type: 'finalWager', playerId: 'p1', amount: 0 })
    expect(progressLine(pv(l, 'p1'), ['p1'])).toEqual({ key: 'board.lockedIn', done: 1, total: 1 })
  })
})

describe('hostKeyAction', () => {
  it('Space reveals an open clue, not on the board', () => {
    expect(key(started(), ' ')).toBeNull()
    expect(key(started().host({ type: 'open', clueId: 'open100' }), ' ')).toEqual({ cmd: { type: 'reveal' } })
  })
  it('B, O, A', () => {
    const open = started().host({ type: 'open', clueId: 'open100' })
    expect(key(open, 'B')).toEqual({ cmd: { type: 'buzzOpen', leadMs: 0 } })
    expect(key(open, 'o')).toBeNull()
    const all = started().host({ type: 'open', clueId: 'all200' })
    expect(key(all, 'o')).toEqual({ cmd: { type: 'optionsShow' } })
    expect(key(all, 'a')).toBeNull()
    expect(key(all.host({ type: 'optionsShow' }), 'a')).toEqual({ cmd: { type: 'answersClose', reason: 'host' } })
  })
  it('T starts with timerSec, stops when running, resumes remaining', () => {
    const l = started({ timerSec: 15 }).host({ type: 'open', clueId: 'open100' })
    expect(key(l, 't')).toEqual({ cmd: { type: 'timerStart', durationMs: 15000 } })
    l.host({ type: 'timerStart', durationMs: 15000 })
    expect(key(l, 'T')).toEqual({ cmd: { type: 'timerStop' } })
    l.host({ type: 'timerStop', remainingMs: 4000 })
    expect(key(l, 't')).toEqual({ cmd: { type: 'timerStart', durationMs: 4000 } })
    l.host({ type: 'timerStart', durationMs: 4000 }).server({ type: 'timerEnd' })
    expect(key(l, 't')).toEqual({ cmd: { type: 'timerStart', durationMs: 15000 } })
  })
  it('Enter and Backspace judge the current answerer', () => {
    const l = started().host({ type: 'open', clueId: 'open100' })
    expect(key(l, 'Enter')).toBeNull()
    l.host({ type: 'buzzOpen', leadMs: 0 }).buzz('p2', 300).server({ type: 'buzzLock' })
    expect(key(l, 'Enter')).toEqual({ cmd: { type: 'correct', playerId: 'p2' } })
    expect(key(l, 'Backspace')).toEqual({ cmd: { type: 'wrong', playerId: 'p2' } })
  })
  it('digits judge the nth player; shift is wrong', () => {
    const l = started().host({ type: 'open', clueId: 'open100' })
    expect(key(l, 'Digit3')).toEqual({ cmd: { type: 'correct', playerId: 'p3' } })
    expect(key(l, 'Digit1', true)).toEqual({ cmd: { type: 'wrong', playerId: 'p1' } })
    expect(key(l, 'Digit9')).toBeNull()
  })
  it('Escape, F, Z and Cmd/Ctrl+Z', () => {
    const l = started()
    expect(key(l, 'Escape')).toEqual({ local: 'escape' })
    expect(key(l, 'f')).toEqual({ local: 'fullscreen' })
    expect(key(l, 'z')).toEqual({ cmd: { type: 'undo', targetSeq: 1 } })
    expect(hostKeyAction(l.game, l.state, 'z', { shift: false, meta: true, ctrl: false })).toEqual({ cmd: { type: 'undo', targetSeq: 1 } })
    expect(hostKeyAction(l.game, l.state, 'z', { shift: true, meta: true, ctrl: false })).toBeNull()
    expect(hostKeyAction(l.game, l.state, 'Z', { shift: true, meta: false, ctrl: true })).toBeNull()
    expect(hostKeyAction(l.game, l.state, 'r', { shift: false, meta: true, ctrl: false })).toBeNull()
  })
  it('refused commands return null (Daily Double unconfirmed)', () => {
    const l = started().host({ type: 'open', clueId: 'dd200', ddPlayerId: 'p1' })
    expect(key(l, 'Digit1')).toBeNull()
    expect(key(l, 'b')).toBeNull()
  })
})
