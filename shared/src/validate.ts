import type { Clue, Game } from './types'

type Checkable = Pick<Clue, 'kind' | 'question' | 'options' | 'correctOptionId'>

export type ProblemCode = 'empty-question' | 'few-options' | 'many-options' | 'empty-option' | 'dup-ids' | 'no-correct'

/** Editor validation (spec §8). An empty list means the clue is playable. */
export function clueProblems(c: Checkable): ProblemCode[] {
  const p: ProblemCode[] = []
  if (!c.question.text.trim()) p.push('empty-question')
  if (c.kind !== 'choice') return p
  const o = c.options ?? []
  if (o.length < 2) p.push('few-options')
  if (o.length > 6) p.push('many-options')
  if (o.some((x) => !x.text.trim() && !x.image)) p.push('empty-option')
  if (new Set(o.map((x) => x.id)).size !== o.length) p.push('dup-ids')
  else if (!o.some((x) => x.id === c.correctOptionId)) p.push('no-correct')
  return p
}

export function gameProblems(game: Game): { id: string; problems: ProblemCode[] }[] {
  const out: { id: string; problems: ProblemCode[] }[] = []
  for (const r of game.rounds)
    for (const cat of r.categories)
      for (const clue of cat.clues) {
        const problems = clueProblems(clue)
        if (problems.length) out.push({ id: clue.id, problems })
      }
  if (game.final) {
    const problems = clueProblems(game.final)
    if (problems.length) out.push({ id: 'final', problems })
  }
  return out
}
