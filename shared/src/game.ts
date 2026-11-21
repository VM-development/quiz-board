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

export function orderOptions(options: Option[], order: Id[] | null): Option[] {
  if (!order) return options
  const byId = new Map(options.map((o) => [o.id, o]))
  return order.flatMap((id) => {
    const o = byId.get(id)
    return o ? [o] : []
  })
}
