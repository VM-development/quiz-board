import { buzzLines } from './buzz'
import { guard } from './guard'
import type { MsgKey } from './i18n'
import type { State } from './state'
import type { EventPayload, Game, Id } from './types'
import type { CurrentView, PublicPlayer, PublicView } from './view'

export type PhoneScreen =
  | { kind: 'lobby' }
  | { kind: 'wait'; key: MsgKey }
  | { kind: 'buzz'; armed: boolean; lockedOut: boolean }
  | { kind: 'answering'; name: string }
  | { kind: 'options'; canPick: boolean }
  | { kind: 'ddWager'; max: number; current: number | null }
  | { kind: 'finalWager'; max: number }
  | { kind: 'finalAnswer'; choice: boolean }
  | { kind: 'lockedIn'; key: MsgKey }
  | { kind: 'podium'; place: number | null }

/** Standings for the podium: scorers sorted by score desc, ties share a place (1, 1, 3). */
export function standings(scores: Record<string, number>): { scorerId: string; score: number; place: number }[] {
  const sorted = Object.entries(scores)
    .map(([scorerId, score]) => ({ scorerId, score }))
    .sort((a, b) => b.score - a.score)
  const out: { scorerId: string; score: number; place: number }[] = []
  sorted.forEach((e, i) => out.push({ ...e, place: i > 0 && out[i - 1]!.score === e.score ? out[i - 1]!.place : i + 1 }))
  return out
}

const nameOf = (v: PublicView, id: Id | undefined): string => v.players.find((p) => p.id === id)?.name ?? ''
const WATCH: PhoneScreen = { kind: 'wait', key: 'phone.watch' }

/** What a phone shows (spec §5, §6.1, §7). `optionsVisible` = the client reached runtime.buzz.optionsShownAt. */
export function phoneScreen(v: PublicView, optionsVisible: boolean): PhoneScreen {
  const me = v.me
  if (v.phase === 'lobby') return { kind: 'lobby' }
  if (v.phase === 'podium') return { kind: 'podium', place: me ? (standings(v.scores).find((e) => e.scorerId === me.scorerId)?.place ?? null) : null }
  if (!me) return WATCH
  if (v.phase === 'final') return finalScreen(v, me.scorerId)
  const cur = v.current
  if (v.phase !== 'clue' || !cur) return WATCH

  const j = cur.judgments
  const done = cur.revealed || (cur.ddPlayerId !== null ? Object.keys(j).length > 0 : Object.values(j).some(Boolean))
  if (done) {
    const mine = j[me.scorerId]
    if (mine !== undefined) return { kind: 'wait', key: mine ? 'phone.correct' : 'phone.wrong' }
    return cur.choiceMode === 'all' ? { kind: 'wait', key: 'phone.noAnswer' } : WATCH
  }

  const opts = optionsVisible && cur.options !== null
  const canPick = cur.myPick === null && !cur.answersClosed

  if (cur.ddPlayerId !== null) {
    const ddScorer = v.players.find((p) => p.id === cur.ddPlayerId)?.scorerId
    if (ddScorer !== me.scorerId) return { kind: 'answering', name: nameOf(v, cur.ddPlayerId) }
    if (!cur.ddConfirmed) return { kind: 'ddWager', max: cur.ddMax!, current: cur.ddWager }
    if (cur.kind === 'choice') return opts ? { kind: 'options', canPick } : { kind: 'wait', key: 'phone.getReady' }
    return { kind: 'wait', key: 'phone.outLoud' }
  }

  if (cur.choiceMode === 'all') {
    if (!opts) return { kind: 'wait', key: 'phone.getReady' }
    if (cur.myPick !== null) return { kind: 'lockedIn', key: 'phone.lockedIn' }
    return { kind: 'options', canPick }
  }

  // open clue, or Buzz & choose
  const answerer = cur.buzzLocked ? cur.queue.find((q) => !(q.scorerId in j)) : undefined
  if (answerer?.scorerId === me.scorerId) return cur.choiceMode === 'buzz' && opts ? { kind: 'options', canPick: true } : { kind: 'wait', key: 'phone.youAnswer' }
  if (answerer) return { kind: 'answering', name: nameOf(v, answerer.playerId) }
  return { kind: 'buzz', armed: cur.buzzOpen && j[me.scorerId] === undefined && !cur.queue.some((q) => q.scorerId === me.scorerId), lockedOut: j[me.scorerId] === false }
}

function finalScreen(v: PublicView, me: Id): PhoneScreen {
  const f = v.final
  if (!f) return WATCH
  if (f.stage === 'reveal') return { kind: 'wait', key: 'phone.reveal' }
  if (!f.eligible.includes(me)) return { kind: 'wait', key: 'phone.watchingFinal' }
  if (f.stage === 'category') return f.myWager === null ? { kind: 'finalWager', max: v.scores[me] ?? 0 } : { kind: 'lockedIn', key: 'phone.wagerLocked' }
  if (f.myAnswer !== null) return { kind: 'lockedIn', key: 'phone.answerLocked' }
  return f.closed ? { kind: 'wait', key: 'phone.timeUp' } : { kind: 'finalAnswer', choice: f.options !== null }
}

export type OptionMarks = Record<string, 'idle' | 'mine' | 'greyed' | 'correct' | 'wrong'>
export function optionMarks(cur: CurrentView): OptionMarks {
  const out: OptionMarks = {}
  for (const o of cur.options ?? []) {
    out[o.id] =
      cur.revealed && o.id === cur.correctOptionId ? 'correct'
      : cur.greyed.includes(o.id) ? 'greyed'
      : o.id === cur.myPick ? (cur.revealed ? 'wrong' : 'mine')
      : 'idle'
  }
  return out
}

export function distribution(cur: CurrentView, players: PublicPlayer[]): Record<string, { count: number; colors: string[] }> | null {
  if (!cur.revealed || !cur.picks || !cur.options) return null
  const out: Record<string, { count: number; colors: string[] }> = Object.fromEntries(cur.options.map((o) => [o.id, { count: 0, colors: [] }]))
  for (const p of cur.picks) {
    const e = out[p.optionId]
    if (!e) continue
    e.count++
    e.colors.push(players.find((x) => x.id === p.playerId)?.color ?? '#888888')
  }
  return out
}

/** Correct picks fastest first: "1.204 s" for the fastest, "+0.318 s" margins after (spec §6.1 reveal). */
export function speedRanking(cur: CurrentView): { playerId: string; text: string; tie: boolean }[] {
  if (!cur.revealed || !cur.picks) return []
  const right = cur.picks.filter((p) => p.optionId === cur.correctOptionId).sort((a, b) => a.elapsedMs - b.elapsedMs)
  return buzzLines(right.map((p) => ({ playerId: p.playerId, reactionMs: p.elapsedMs, uncertaintyMs: p.uncertaintyMs })))
}

export type HostAction = { cmd: EventPayload } | { local: 'fullscreen' | 'escape' } | null

/** Host keys (spec §7). Digits arrive as KeyboardEvent.code ('Digit3'), everything else as KeyboardEvent.key. */
export function hostKeyAction(game: Game, s: State, key: string, mods: { shift: boolean; meta: boolean; ctrl: boolean }): HostAction {
  const cmd = (c: EventPayload): HostAction => (guard(game, s, c, 'host') ? null : { cmd: c })
  const run = s.current
  const k = key.length === 1 ? key.toLowerCase() : key
  if (mods.meta || mods.ctrl) return k === 'z' && !mods.shift ? cmd({ type: 'undo', targetSeq: 1 }) : null
  const digit = /^Digit([1-9])$/.exec(key)
  if (digit) {
    const p = s.players[Number(digit[1]) - 1]
    return p ? cmd({ type: mods.shift ? 'wrong' : 'correct', playerId: p.id }) : null
  }
  const answerer = run?.queue.find((q) => !(q.scorerId in run.judgments))
  switch (k) {
    case ' ': return run && !run.revealed ? cmd({ type: 'reveal' }) : null
    case 'b': return cmd({ type: 'buzzOpen', leadMs: 0 })
    case 'o': return cmd({ type: 'optionsShow' })
    case 'a': return cmd({ type: 'answersClose', reason: 'host' })
    case 't': return cmd(s.timer.status === 'running' ? { type: 'timerStop' } : { type: 'timerStart', durationMs: s.timer.remainingMs || game.settings.timerSec * 1000 })
    case 'Enter': return answerer ? cmd({ type: 'correct', playerId: answerer.playerId }) : null
    case 'Backspace': return answerer ? cmd({ type: 'wrong', playerId: answerer.playerId }) : null
    case 'Escape': return { local: 'escape' }
    case 'f': return { local: 'fullscreen' }
    case 'z': return cmd({ type: 'undo', targetSeq: 1 })
  }
  return null
}

export type ProgressLine = { key: 'board.answered' | 'board.lockedIn'; done: number; total: number }

/** Board line under the clue: "5/7 answered" (all mode) or "3/4 locked in" (final wagers/answers). Render with tp(key, total, { done, total }). */
export function progressLine(v: PublicView, connected: string[]): ProgressLine | null {
  const on = new Set(v.players.filter((p) => connected.includes(p.id)).map((p) => p.scorerId))
  const line = (ids: Id[], done: Id[], key: ProgressLine['key']): ProgressLine => ({
    key,
    done: done.length,
    total: Math.max(done.length, ids.filter((i) => on.has(i)).length),
  })
  if (v.phase === 'final' && v.final && v.final.stage !== 'reveal') {
    return line(v.final.eligible, v.final.stage === 'category' ? v.final.wagered : v.final.answered, 'board.lockedIn')
  }
  const cur = v.current
  if (v.phase === 'clue' && cur && cur.choiceMode === 'all' && cur.ddPlayerId === null && cur.options) return line([...on], cur.answered, 'board.answered')
  return null
}
