import type { Clue, Game } from './types'

type Checkable = Pick<Clue, 'kind' | 'question' | 'options' | 'correctOptionId'>

/** Editor validation (spec §8). An empty list means the clue is playable. */
export function clueProblems(c: Checkable): string[] {
  const p: string[] = []
  if (!c.question.text.trim()) p.push('Question is empty')
  if (c.kind !== 'choice') return p
  const o = c.options ?? []
  if (o.length < 2) p.push('Needs at least 2 options')
  if (o.length > 6) p.push('At most 6 options')
  if (o.some((x) => !x.text.trim() && !x.image)) p.push('An option is empty')
  if (new Set(o.map((x) => x.id)).size !== o.length) p.push('Option ids must be unique')
  else if (!o.some((x) => x.id === c.correctOptionId)) p.push('Mark the correct option')
  return p
}

export function gameProblems(game: Game): { id: string; problems: string[] }[] {
  const out: { id: string; problems: string[] }[] = []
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
