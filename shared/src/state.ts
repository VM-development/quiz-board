import { findClue } from './game'
import type { Game, Id, Player, Team } from './types'

export interface BuzzEntry {
  playerId: Id
  scorerId: Id
  reactionMs: number
  uncertaintyMs: number
  late: boolean
}

export interface PickEntry {
  playerId: Id
  scorerId: Id
  optionId: Id
  elapsedMs: number
  uncertaintyMs: number
}

export interface ClueRun {
  clueId: Id
  ddPlayerId: Id | null
  ddWager: number | null
  ddWagerBy: Id | null
  ddConfirmed: boolean
  optionOrder: Id[] | null
  optionsShown: boolean
  buzzOpen: boolean
  buzzLocked: boolean
  queue: BuzzEntry[] // by reactionMs within each wave; new entries never go before a judged entry or a locked answerer
  greyed: Id[] // options eliminated by wrong picks in Buzz & choose
  picks: PickEntry[]
  answersClosed: boolean
  judgments: Record<Id, boolean> // scorerId -> correct?
  revealed: boolean
}

export interface FinalAnswer {
  text?: string
  optionId?: Id
}

export interface FinalRun {
  stage: 'category' | 'question' | 'reveal'
  eligible: Id[] // scorer ids with score > 0 at finalStart
  wagers: Record<Id, number>
  answers: Record<Id, FinalAnswer>
  revealed: Record<Id, { answer: boolean; wager: boolean }>
  marks: Record<Id, boolean>
  closed: boolean
}

export interface TimerState {
  status: 'idle' | 'running' | 'stopped' | 'ended'
  durationMs: number
  /** Time left when stopped (null if unknown or not stopped); 0 once ended. */
  remainingMs: number | null
}

export type Phase = 'lobby' | 'board' | 'clue' | 'final' | 'podium'

export interface State {
  phase: Phase
  players: Player[] // display order
  kicked: Id[]
  teams: Team[]
  roundIndex: number
  current: ClueRun | null
  runs: ClueRun[] // closed runs; reopening a clue moves its run back to `current`
  played: Id[]
  adjustments: Record<Id, number>
  final: FinalRun | null
  timer: TimerState
}

export const idleTimer = (): TimerState => ({ status: 'idle', durationMs: 0, remainingMs: null })

export function initialState(): State {
  return {
    phase: 'lobby',
    players: [],
    kicked: [],
    teams: [],
    roundIndex: 0,
    current: null,
    runs: [],
    played: [],
    adjustments: {},
    final: null,
    timer: idleTimer(),
  }
}

export function newRun(clueId: Id, ddPlayerId: Id | null): ClueRun {
  return {
    clueId,
    ddPlayerId,
    ddWager: null,
    ddWagerBy: null,
    ddConfirmed: false,
    optionOrder: null,
    optionsShown: false,
    buzzOpen: false,
    buzzLocked: false,
    queue: [],
    greyed: [],
    picks: [],
    answersClosed: false,
    judgments: {},
    revealed: false,
  }
}

export const playerById = (s: State, id: Id): Player | undefined => s.players.find((p) => p.id === id)
export const playerByToken = (s: State, token: string): Player | undefined => s.players.find((p) => p.token === token || p.oldTokens?.includes(token))

/** The id that owns points for this player: their team in team mode, otherwise themselves. */
export function scorerOf(game: Game, s: State, playerId: Id): Id {
  const p = playerById(s, playerId)
  return game.settings.teamMode && p?.teamId ? p.teamId : playerId
}

/** First queue entry that hasn't been judged yet. */
export function currentAnswerer(run: ClueRun): BuzzEntry | null {
  return run.queue.find((q) => !(q.scorerId in run.judgments)) ?? null
}

export const isLockedOut = (run: ClueRun, scorerId: Id): boolean => run.judgments[scorerId] === false

/** A clue is done once someone is correct (or, for a Daily Double, once it's judged at all). */
export function isDone(run: ClueRun): boolean {
  const v = Object.values(run.judgments)
  return run.ddPlayerId !== null ? v.length > 0 : v.some(Boolean)
}

/** Close answers and auto-judge every pick that hasn't been judged yet. */
export function closeAnswers(game: Game, run: ClueRun): void {
  if (run.answersClosed) return
  run.answersClosed = true
  const correctId = findClue(game, run.clueId)?.clue.correctOptionId
  for (const p of run.picks) if (!(p.scorerId in run.judgments)) run.judgments[p.scorerId] = p.optionId === correctId
}

function moveKey<T>(rec: Record<Id, T>, from: Id, into: Id, combine?: (a: T, b: T) => T): void {
  if (!(from in rec)) return
  const a = rec[from] as T
  rec[into] = into in rec ? (combine ? combine(rec[into] as T, a) : (rec[into] as T)) : a
  delete rec[from]
}

/** Merge a duplicate join: `from`'s points and device (token, ip) move into `into`; `from` disappears. `into`'s own device stays signed in. */
export function mergePlayers(s: State, from: Id, into: Id): void {
  const a = playerById(s, from)
  const b = playerById(s, into)
  if (!a || !b || from === into) return
  b.oldTokens = [...(b.oldTokens ?? []), b.token, ...(a.oldTokens ?? [])]
  b.token = a.token
  if (a.ip) b.ip = a.ip
  s.players = s.players.filter((p) => p.id !== from)
  const re = (id: Id) => (id === from ? into : id)
  for (const r of s.current ? [...s.runs, s.current] : s.runs) {
    for (const q of r.queue) {
      q.playerId = re(q.playerId)
      q.scorerId = re(q.scorerId)
    }
    for (const p of r.picks) {
      p.playerId = re(p.playerId)
      p.scorerId = re(p.scorerId)
    }
    moveKey(r.judgments, from, into)
    if (r.ddPlayerId) r.ddPlayerId = re(r.ddPlayerId)
    if (r.ddWagerBy) r.ddWagerBy = re(r.ddWagerBy)
  }
  moveKey(s.adjustments, from, into, (x, y) => x + y)
  const f = s.final
  if (f) {
    f.eligible = [...new Set(f.eligible.map(re))]
    moveKey(f.wagers, from, into)
    moveKey(f.answers, from, into)
    moveKey(f.revealed, from, into)
    moveKey(f.marks, from, into)
  }
}
