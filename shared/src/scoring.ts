import { choiceModeOf, findClue, roundTopValue } from './game'
import type { ClueRun, FinalRun, State } from './state'
import type { Game, Id } from './types'

/** Negate without producing -0 (so a zero wager scores 0, not -0). */
const neg = (n: number): number => 0 - n

/** round(value × (0.5 + 0.5 × (1 − t/T)), 10), with t clamped to [0, T]. */
export function speedPoints(value: number, elapsedMs: number, timerSec: number): number {
  const T = timerSec * 1000
  const t = Math.min(Math.max(elapsedMs, 0), T)
  return Math.round((value * (0.5 + 0.5 * (1 - t / T))) / 10) * 10
}

export function runPoints(game: Game, run: ClueRun): Record<Id, number> {
  const clue = findClue(game, run.clueId)?.clue
  const out: Record<Id, number> = {}
  if (!clue) return out
  const st = game.settings
  const add = (id: Id, n: number) => {
    out[id] = (out[id] ?? 0) + n
  }
  const judged = Object.entries(run.judgments)
  if (run.ddPlayerId !== null) {
    const w = run.ddWager ?? 0
    for (const [id, ok] of judged) add(id, ok ? w : neg(w))
    return out
  }
  const all = clue.kind === 'choice' && choiceModeOf(game, clue) === 'all'
  for (const [id, ok] of judged) {
    if (!all) add(id, ok ? clue.value : st.wrongSubtracts ? neg(clue.value) : 0)
    else if (!ok) add(id, st.mcWrongSubtracts ? neg(clue.value) : 0)
    else {
      const pick = run.picks.find((p) => p.scorerId === id)
      add(id, st.mcSpeedScoring && pick ? speedPoints(clue.value, pick.elapsedMs, st.timerSec) : clue.value)
    }
  }
  return out
}

export function finalPoints(f: FinalRun): Record<Id, number> {
  const out: Record<Id, number> = {}
  for (const [id, ok] of Object.entries(f.marks)) {
    const w = f.wagers[id] ?? 0
    out[id] = ok ? w : neg(w)
  }
  return out
}

/** Scoreboard ids in display order: teams with members, then players without a team (team mode), else players. */
export function scorerIds(game: Game, s: State): Id[] {
  if (!game.settings.teamMode) return s.players.map((p) => p.id)
  const out: Id[] = []
  for (const t of s.teams) if (s.players.some((p) => p.teamId === t.id)) out.push(t.id)
  for (const p of s.players) if (!p.teamId) out.push(p.id)
  return out
}

// ponytail: recomputed from all runs on every call; fine for hundreds of clues
export function scores(game: Game, s: State): Record<Id, number> {
  const out: Record<Id, number> = {}
  for (const id of scorerIds(game, s)) out[id] = 0
  const add = (pts: Record<Id, number>) => {
    for (const [id, n] of Object.entries(pts)) if (id in out) out[id] = (out[id] ?? 0) + n
  }
  for (const r of s.runs) add(runPoints(game, r))
  if (s.current) add(runPoints(game, s.current))
  add(s.adjustments)
  if (s.final) add(finalPoints(s.final))
  return out
}

/** Largest Daily Double wager: the larger of the scorer's score and the top value in the clue's round. */
export function ddMaxWager(game: Game, s: State, scorerId: Id, clueId: Id): number {
  const hit = findClue(game, clueId)
  const top = hit ? roundTopValue(game, hit.roundIndex) : 0
  return Math.max(scores(game, s)[scorerId] ?? 0, top)
}
