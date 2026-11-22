import type { Id } from './types'

/** One row of the game library (`GET /api/games`). */
export interface GameSummary {
  id: Id
  title: string
  rounds: number
  clues: number
  problems: number
  hasFinal: boolean
  active: boolean
}
