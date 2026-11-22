import { choiceModeOf, findClue, orderOptions } from './game'
import { ddMaxWager, scores } from './scoring'
import { scorerOf, type BuzzEntry, type ClueRun, type FinalAnswer, type FinalRun, type Phase, type PickEntry, type State, type TimerState } from './state'
import type { ChoiceMode, Final, Game, Id, Kind, Option, Side, Team } from './types'

export type Role = 'host' | 'board' | 'player'

export interface GridClue {
  id: Id
  value: number
}
export interface Grid {
  gameId: string
  title: string
  rounds: { id: Id; name: string; categories: { id: Id; name: string; clues: GridClue[] }[] }[]
  hasFinal: boolean
  timerSec: number
  teamMode: boolean
  /** Shown on every played tile; absent when the game has none. */
  playedImage?: string
}
export interface PublicPlayer {
  id: Id
  name: string
  color: string
  teamId?: Id
  scorerId: Id
}
export interface CurrentView {
  clueId: Id
  value: number
  kind: Kind
  choiceMode: ChoiceMode | null
  dailyDouble: boolean
  ddPlayerId: Id | null
  ddWager: number | null
  ddConfirmed: boolean
  /** Wager limit, only for the Daily Double scorer's own phones; null otherwise. */
  ddMax: number | null
  question: Side | null
  options: Option[] | null
  answer: Side | null
  correctOptionId: Id | null
  buzzOpen: boolean
  buzzLocked: boolean
  queue: BuzzEntry[]
  greyed: Id[]
  answered: Id[]
  picks: PickEntry[] | null
  myPick: Id | null
  judgments: Record<Id, boolean>
  answersClosed: boolean
  revealed: boolean
}
export interface FinalView {
  category: string
  stage: FinalRun['stage']
  eligible: Id[]
  wagered: Id[]
  answered: Id[]
  closed: boolean
  question: Side | null
  options: Option[] | null
  answer: Side | null
  correctOptionId: Id | null
  revealed: Record<Id, { answer?: FinalAnswer | null; wager?: number }>
  marks: Record<Id, boolean>
  myWager: number | null
  myAnswer: FinalAnswer | null
}
export interface PublicView {
  role: 'board' | 'player'
  me: { playerId: Id; scorerId: Id } | null
  phase: Phase
  board: Grid
  played: Id[]
  roundIndex: number
  players: PublicPlayer[]
  teams: Team[]
  scores: Record<Id, number>
  current: CurrentView | null
  final: FinalView | null
  timer: TimerState
}
export interface HostView {
  role: 'host'
  game: Game
  state: State
  scores: Record<Id, number>
}
export type View = HostView | PublicView

type Me = PublicView['me']

const pickKeys = <T,>(rec: Record<Id, T>, keep: (id: Id) => boolean): Record<Id, T> =>
  Object.fromEntries(Object.entries(rec).filter(([id]) => keep(id)))

function grid(game: Game): Grid {
  return {
    gameId: game.id,
    title: game.title,
    rounds: game.rounds.map((r) => ({
      id: r.id,
      name: r.name,
      categories: r.categories.map((c) => ({ id: c.id, name: c.name, clues: c.clues.map((x) => ({ id: x.id, value: x.value })) })),
    })),
    hasFinal: !!game.final,
    timerSec: game.settings.timerSec,
    teamMode: game.settings.teamMode,
    ...(game.settings.playedImage ? { playedImage: game.settings.playedImage } : {}),
  }
}

/** True while a clue's judgments would give away answers: choice clue, not revealed, and Everyone-answers or Daily Double. */
export function judgmentsSecret(game: Game, run: ClueRun): boolean {
  const clue = findClue(game, run.clueId)?.clue
  return !!clue && !run.revealed && clue.kind === 'choice' && (choiceModeOf(game, clue) === 'all' || run.ddPlayerId !== null)
}

function currentView(game: Game, s: State, run: ClueRun, me: Me): CurrentView | null {
  const clue = findClue(game, run.clueId)?.clue
  if (!clue) return null
  const mode = clue.kind === 'choice' ? choiceModeOf(game, clue) : null
  const r = run.revealed
  const secret = judgmentsSecret(game, run)
  const ddMine = !!me && run.ddPlayerId !== null && me.scorerId === scorerOf(game, s, run.ddPlayerId)
  return {
    clueId: clue.id,
    value: clue.value,
    kind: clue.kind,
    choiceMode: mode,
    dailyDouble: !!clue.dailyDouble,
    ddPlayerId: run.ddPlayerId,
    ddWager: run.ddConfirmed || ddMine ? run.ddWager : null,
    ddConfirmed: run.ddConfirmed,
    ddMax: ddMine && !run.ddConfirmed ? ddMaxWager(game, s, me!.scorerId, run.clueId) : null,
    question: run.ddPlayerId !== null && !run.ddConfirmed ? null : clue.question,
    options: run.optionsShown && clue.options ? orderOptions(clue.options, run.optionOrder) : null,
    answer: r ? clue.answer : null,
    correctOptionId: r ? (clue.correctOptionId ?? null) : null,
    buzzOpen: run.buzzOpen,
    buzzLocked: run.buzzLocked,
    queue: run.queue,
    greyed: run.greyed,
    answered: [...new Set(run.picks.map((p) => p.scorerId))],
    picks: secret ? null : run.picks,
    myPick: me ? (run.picks.find((p) => p.scorerId === me.scorerId)?.optionId ?? null) : null,
    judgments: secret ? {} : run.judgments,
    answersClosed: run.answersClosed,
    revealed: r,
  }
}

function finalView(final: Final, f: FinalRun, me: Me): FinalView {
  const asked = f.stage !== 'category'
  const revealing = f.stage === 'reveal'
  const revealed: FinalView['revealed'] = {}
  for (const [id, r] of Object.entries(f.revealed)) {
    const entry: FinalView['revealed'][Id] = {}
    if (r.answer) entry.answer = f.answers[id] ?? null
    if (r.wager) entry.wager = f.wagers[id] ?? 0
    revealed[id] = entry
  }
  return {
    category: final.category,
    stage: f.stage,
    eligible: f.eligible,
    wagered: Object.keys(f.wagers),
    answered: Object.keys(f.answers),
    closed: f.closed,
    question: asked ? final.question : null,
    options: asked ? (final.options ?? null) : null,
    answer: revealing ? final.answer : null,
    correctOptionId: revealing ? (final.correctOptionId ?? null) : null,
    revealed,
    marks: pickKeys(f.marks, (id) => !!f.revealed[id]?.answer),
    myWager: me ? (f.wagers[me.scorerId] ?? null) : null,
    myAnswer: me ? (f.answers[me.scorerId] ?? null) : null,
  }
}

/** The state as one role may see it. The host gets everything; the board and players get a redacted copy. */
export function viewFor(game: Game, s: State, role: Role, playerId?: Id): View {
  if (role === 'host') return { role, game, state: s, scores: scores(game, s) }
  const me: Me = role === 'player' && playerId ? { playerId, scorerId: scorerOf(game, s, playerId) } : null
  const f = s.final
  let scoreState: State = f ? { ...s, final: { ...f, marks: pickKeys(f.marks, (id) => !!f.revealed[id]?.wager) } } : s
  // Hidden judgments must not move public scores before the reveal.
  if (s.current && judgmentsSecret(game, s.current)) scoreState = { ...scoreState, current: { ...s.current, judgments: {} } }
  return {
    role,
    me,
    phase: s.phase,
    board: grid(game),
    played: s.played,
    roundIndex: s.roundIndex,
    players: s.players.map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      ...(p.teamId ? { teamId: p.teamId } : {}),
      scorerId: scorerOf(game, s, p.id),
    })),
    teams: s.teams,
    scores: scores(game, scoreState),
    current: s.current ? currentView(game, s, s.current, me) : null,
    final: f && game.final ? finalView(game.final, f, me) : null,
    timer: s.timer,
  }
}
