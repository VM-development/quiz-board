import type { Game } from '@quiz/shared'

/** Stub: Task 4 replaces these with the clue side panel and the final editor. */
export function ClueEditor(_p: { game: Game; clueId: string; readOnly: boolean; onChange: (g: Game) => void; onNavigate: (clueId: string | null) => void }) {
  return null
}
export function FinalEditor(_p: { game: Game; readOnly: boolean; onChange: (g: Game) => void; onClose: () => void }) {
  return null
}
