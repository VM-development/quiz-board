import type { ChoiceMode, Clue, Game, Id, Option } from './types'

export interface ClueHit {
  clue: Clue
  roundIndex: number
  categoryIndex: number
  row: number
}

export function findClue(game: Game, clueId: Id): ClueHit | null {
  for (const [roundIndex, round] of game.rounds.entries())
    for (const [categoryIndex, cat] of round.categories.entries())
      for (const [row, clue] of cat.clues.entries()) if (clue.id === clueId) return { clue, roundIndex, categoryIndex, row }
  return null
}

export function choiceModeOf(game: Game, clue: Clue): ChoiceMode {
  return clue.choiceMode ?? game.settings.defaultChoiceMode
}

export function roundTopValue(game: Game, roundIndex: number): number {
  const values = game.rounds[roundIndex]?.categories.flatMap((c) => c.clues.map((x) => x.value)) ?? []
  return values.length ? Math.max(...values) : 0
}

/** Every image string the game sets (question/answer sides, options, final), unique, in order, whatever its form. */
export function imageRefs(game: Game): string[] {
  const clues = game.rounds.flatMap((r) => r.categories.flatMap((c) => c.clues))
  const refs = [...clues, ...(game.final ? [game.final] : [])].flatMap((x) => [x.question.image, x.answer.image, ...(x.options ?? []).map((o) => o.image)])
  return [...new Set([...refs, game.settings.playedImage].filter((s): s is string => !!s))]
}

/** The `images/<file>` refs of the game. */
export const referencedImages = (game: Game): string[] => imageRefs(game).filter((s) => s.startsWith('images/'))

export function orderOptions(options: Option[], order: Id[] | null): Option[] {
  if (!order) return options
  const byId = new Map(options.map((o) => [o.id, o]))
  return order.flatMap((id) => {
    const o = byId.get(id)
    return o ? [o] : []
  })
}
