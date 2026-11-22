import { choiceModeOf, findClue } from './game'
import type { State } from './state'
import type { Game } from './types'

/** Host checklist (host-step-checklist spec §1). Pure: derives the steps of the open clue / final from state. */
export type StepId = 'options' | 'buzz' | 'judge' | 'closeAnswers' | 'ddConfirm' | 'reveal' | 'close' | 'finalQuestion' | 'finalJudge' | 'podium'
export type StepStatus = 'done' | 'current' | 'todo'
export interface Step {
  id: StepId
  status: StepStatus
}

/** `current` = first not-done step after the last done one; other not-done steps (skipped or later) are `todo`. */
function withStatus(list: [StepId, boolean][]): Step[] {
  let last = -1
  list.forEach(([, done], i) => {
    if (done) last = i
  })
  const cur = list.findIndex(([, done], i) => !done && i > last)
  return list.map(([id, done], i) => ({ id, status: done ? 'done' : i === cur ? 'current' : 'todo' }))
}

export function clueSteps(game: Game, s: State): Step[] {
  const run = s.current
  const clue = run ? findClue(game, run.clueId)?.clue : undefined
  if (!run || !clue) return []
  // a correct answer (or the reveal) ends judging; a wrong one reopens the buzzers, so judging goes on, except on a Daily Double (no buzzers)
  const judged = run.revealed || Object.values(run.judgments).some(Boolean) || (!!run.ddPlayerId && Object.keys(run.judgments).length > 0)
  const choice = clue.kind === 'choice'
  const tail: [StepId, boolean][] = [
    ['reveal', run.revealed],
    ['close', false],
  ]
  if (run.ddPlayerId) return withStatus([['ddConfirm', run.ddConfirmed], ...(choice ? [['options', run.optionsShown] as [StepId, boolean]] : []), ['judge', judged], ...tail])
  if (choice && choiceModeOf(game, clue) === 'all') return withStatus([['options', run.optionsShown], ['closeAnswers', run.answersClosed], ...tail])
  // ponytail: buzzers opened and closed again with no buzz read as not done (state keeps no "was opened" flag); reopening is allowed, so the hint stays true
  const buzz: [StepId, boolean][] = [['buzz', run.buzzOpen || run.queue.length > 0], ['judge', judged], ...tail]
  return withStatus(choice ? [['options', run.optionsShown], ...buzz] : buzz)
}

export function finalSteps(s: State): Step[] {
  const f = s.final
  if (!f) return []
  return withStatus([
    ['finalQuestion', f.stage !== 'category'],
    ['closeAnswers', f.closed],
    ['finalJudge', f.eligible.every((id) => id in f.marks)],
    ['podium', false],
  ])
}
