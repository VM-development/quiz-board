import { describe, expect, it } from 'vitest'
import { sampleGame } from './sample'
import { Log } from './testing'
import { GameSchema } from './types'
import { gameProblems } from './validate'

const { game, images } = sampleGame()
const clues = game.rounds.flatMap((r) => r.categories.flatMap((c) => c.clues))

describe('sampleGame', () => {
  it('is a valid game with no editor problems', () => {
    expect(GameSchema.parse(game)).toEqual(game)
    expect(gameProblems(game)).toEqual([])
  })
  it('is 5 × 5 with a final, values 100–500', () => {
    expect(game.rounds).toHaveLength(1)
    expect(game.rounds[0]!.categories).toHaveLength(5)
    for (const c of game.rounds[0]!.categories) expect(c.clues.map((x) => x.value)).toEqual([100, 200, 300, 400, 500])
    expect(game.final).toBeDefined()
  })
  it('mixes open and both MC modes, with one Daily Double and a shuffled clue', () => {
    expect(clues.filter((c) => c.kind === 'open').length).toBeGreaterThanOrEqual(10)
    expect(clues.some((c) => c.kind === 'choice' && c.choiceMode === 'all')).toBe(true)
    expect(clues.some((c) => c.kind === 'choice' && c.choiceMode === 'buzz')).toBe(true)
    expect(clues.filter((c) => c.dailyDouble)).toHaveLength(1)
    expect(clues.some((c) => c.shuffle)).toBe(true)
  })
  it('every referenced image exists and is an SVG', () => {
    const refs = clues.flatMap((c) => [c.question.image, c.answer.image]).filter((x): x is string => !!x)
    expect(refs.length).toBeGreaterThanOrEqual(3)
    for (const ref of refs) {
      const name = ref.replace(/^images\//, '')
      expect(images[name], ref).toBeDefined()
      expect(images[name]!.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true)
    }
  })
  it('is playable end to end', () => {
    const l = new Log(game).join('Anna', 'Ben').host({ type: 'gameStart' })
    const dd = clues.find((c) => c.dailyDouble)!
    l.host({ type: 'open', clueId: dd.id, ddPlayerId: 'p1' }).add('p1', { type: 'ddWager', playerId: 'p1', amount: 500 })
    l.host({ type: 'ddConfirm' }).host({ type: 'correct', playerId: 'p1' }).host({ type: 'close' })
    l.host({ type: 'finalStart' })
    expect(l.state.final!.eligible).toEqual(['p1'])
  })
})
