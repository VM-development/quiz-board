import { describe, expect, it } from 'vitest'
import * as E from './edit'
import { imageRefs } from './game'
import { DEFAULT_SETTINGS, GameSchema, type Clue, type Game } from './types'

const vals = (g: Game, ri: number, ci = 0) => g.rounds[ri]!.categories[ci]!.clues.map((c) => c.value)
const firstClue = (g: Game) => g.rounds[0]!.categories[0]!.clues[0]!
const ids = (x: Clue) => x.options!.map((o) => o.id)
/** choice clue with options a, b, c; a is correct */
const choiceClue = (): Clue =>
  E.addOption({
    ...E.blankClue(100),
    kind: 'choice',
    options: [
      { id: 'a', text: '' },
      { id: 'b', text: '' },
    ],
    correctOptionId: 'a',
  }) as Clue
const deepFreeze = <T>(o: T): T => {
  if (o && typeof o === 'object') for (const v of Object.values(o)) deepFreeze(v)
  return Object.freeze(o)
}

describe('edit', () => {
  it('blankGame', () => {
    const g = E.blankGame('T')
    expect(g.version).toBe(1)
    expect(g.id).toBeTruthy()
    expect(g.rounds).toHaveLength(1)
    expect(g.rounds[0]!.name).toBe('Round 1')
    expect(g.rounds[0]!.categories).toHaveLength(5)
    expect(vals(g, 0)).toEqual([100, 200, 300, 400, 500])
    expect(g.settings).toEqual(DEFAULT_SETTINGS)
    expect(g.final).toBeUndefined()
  })
  it('addRound doubles values, same shape, fresh ids', () => {
    const g = E.addRound(E.blankGame('T'))
    expect(g.rounds).toHaveLength(2)
    const r = g.rounds[1]!
    expect(r.name).toBe('Round 2')
    expect(r.categories.map((c) => c.name)).toEqual(['Category 1', 'Category 2', 'Category 3', 'Category 4', 'Category 5'])
    expect(vals(g, 1)).toEqual([200, 400, 600, 800, 1000])
    expect(r.id).not.toBe(g.rounds[0]!.id)
    expect(r.categories[0]!.clues[0]!.id).not.toBe(g.rounds[0]!.categories[0]!.clues[0]!.id)
  })
  it('remove* never go below one', () => {
    let g = E.blankGame('T')
    expect(E.removeRound(g, 0).rounds).toHaveLength(1)
    expect(E.removeRound(E.addRound(g), 0).rounds).toHaveLength(1)
    for (let i = 0; i < 6; i++) g = E.removeCategory(g, 0, 0)
    expect(g.rounds[0]!.categories).toHaveLength(1)
    for (let i = 0; i < 6; i++) g = E.removeRow(g, 0)
    expect(vals(g, 0)).toHaveLength(1)
  })
  it('renameRound / renameCategory', () => {
    const g = E.renameCategory(E.renameRound(E.blankGame('T'), 0, 'X'), 0, 1, 'Y')
    expect(g.rounds[0]!.name).toBe('X')
    expect(g.rounds[0]!.categories[1]!.name).toBe('Y')
  })
  it('addCategory copies first category values', () => {
    let g = E.applyLadder(E.blankGame('T'), 0, 10, 10)
    g = E.addCategory(g, 0)
    expect(g.rounds[0]!.categories).toHaveLength(6)
    expect(vals(g, 0, 5)).toEqual([10, 20, 30, 40, 50])
  })
  it('addRow extends by the last step, or 100 with one row', () => {
    const g = E.addRow(E.blankGame('T'), 0)
    for (const c of g.rounds[0]!.categories) expect(c.clues.map((x) => x.value)).toEqual([100, 200, 300, 400, 500, 600])
    let one = E.blankGame('T')
    for (let i = 0; i < 4; i++) one = E.removeRow(one, 0)
    one = E.applyLadder(one, 0, 300, 0)
    expect(vals(E.addRow(one, 0), 0)).toEqual([300, 400])
  })
  it('applyLadder', () => {
    const g = E.applyLadder(E.blankGame('T'), 0, 50, 25)
    for (let ci = 0; ci < 5; ci++) expect(vals(g, 0, ci)).toEqual([50, 75, 100, 125, 150])
  })
  it('updateClue patches by id', () => {
    const g0 = E.blankGame('T')
    const g = E.updateClue(g0, firstClue(g0).id, { value: 7, hostNote: 'n' })
    expect(firstClue(g).value).toBe(7)
    expect(firstClue(g).hostNote).toBe('n')
    expect(firstClue(g).id).toBe(firstClue(g0).id)
  })
  it('setKind choice / open', () => {
    const g0 = E.blankGame('T')
    const id = firstClue(g0).id
    const g1 = E.setKind(g0, id, 'choice')
    expect(firstClue(g1).options).toEqual(['a', 'b', 'c', 'd'].map((i) => ({ id: i, text: '' })))
    expect(firstClue(g1).correctOptionId).toBe('a')
    const g2 = E.updateClue(g1, id, {
      options: [
        { id: 'a', text: 'x' },
        { id: 'b', text: 'y' },
      ],
      correctOptionId: 'b',
      choiceMode: 'buzz',
      shuffle: true,
    })
    expect(firstClue(E.setKind(g2, id, 'choice')).options).toHaveLength(2)
    const c = firstClue(E.setKind(g2, id, 'open'))
    expect(c.kind).toBe('open')
    for (const k of ['options', 'correctOptionId', 'choiceMode', 'shuffle']) expect(k in c).toBe(false)
  })
  it('addOption max 6, first unused id, empty text', () => {
    let c = E.removeOption(choiceClue(), 'a') as Clue
    expect(ids(c)).toEqual(['b', 'c'])
    c = E.addOption(c) as Clue
    expect(ids(c)).toEqual(['b', 'c', 'a'])
    expect(c.options!.at(-1)!.text).toBe('')
    for (let i = 0; i < 10; i++) c = E.addOption(c) as Clue
    expect(c.options).toHaveLength(6)
  })
  it('removeOption min 2; correct falls to first remaining', () => {
    const c = E.removeOption(choiceClue(), 'a') as Clue
    expect(ids(c)).toEqual(['b', 'c'])
    expect(c.correctOptionId).toBe('b')
    expect(E.removeOption(c, 'b')).toEqual(c)
  })
  it('moveOption swaps, no-op at ends', () => {
    const c = choiceClue()
    expect(ids(E.moveOption(c, 'a', 1) as Clue)).toEqual(['b', 'a', 'c'])
    expect(ids(E.moveOption(c, 'a', -1) as Clue)).toEqual(['a', 'b', 'c'])
    expect(ids(E.moveOption(c, 'c', 1) as Clue)).toEqual(['a', 'b', 'c'])
  })
  it('setFinal / updateSettings / addCsvRound', () => {
    const g = E.setFinal(E.blankGame('T'), E.blankFinal())
    expect(g.final?.kind).toBe('open')
    expect(E.setFinal(g, undefined).final).toBeUndefined()
    expect(E.updateSettings(g, { timerSec: 9 }).settings.timerSec).toBe(9)
    const g2 = E.addCsvRound(g, E.blankRound('Imported', 1, 1, 100, 100))
    expect(g2.rounds).toHaveLength(2)
    expect(g2.rounds.at(-1)!.name).toBe('Imported')
  })
  it('clueOrder / neighbour go down a category, then next', () => {
    const g = E.addRound(E.blankGame('T'))
    const order = E.clueOrder(g)
    expect(order).toHaveLength(50)
    expect(order.slice(0, 6)).toEqual([...g.rounds[0]!.categories[0]!.clues.map((c) => c.id), g.rounds[0]!.categories[1]!.clues[0]!.id])
    expect(order[25]).toBe(g.rounds[1]!.categories[0]!.clues[0]!.id)
    expect(E.neighbour(g, order[3]!, 1)).toBe(order[4])
    expect(E.neighbour(g, order[3]!, -1)).toBe(order[2])
    expect(E.neighbour(g, order[0]!, -1)).toBeNull()
    expect(E.neighbour(g, order.at(-1)!, 1)).toBeNull()
  })
  it('never mutates its input', () => {
    const g = deepFreeze(structuredClone(E.setFinal(E.blankGame('T'), E.blankFinal())))
    const id = firstClue(g).id
    const snap = JSON.stringify(g)
    const c = deepFreeze(choiceClue())
    expect(() => {
      E.addRound(g)
      E.removeRound(g, 0)
      E.renameRound(g, 0, 'x')
      E.addCategory(g, 0)
      E.removeCategory(g, 0, 0)
      E.renameCategory(g, 0, 0, 'x')
      E.addRow(g, 0)
      E.removeRow(g, 0)
      E.applyLadder(g, 0, 1, 1)
      E.updateClue(g, id, { value: 1 })
      E.setKind(g, id, 'choice')
      E.setFinal(g, undefined)
      E.updateSettings(g, { timerSec: 3 })
      E.addCsvRound(g, E.blankRound('r', 1, 1, 1, 1))
      E.addOption(c)
      E.removeOption(c, 'a')
      E.moveOption(c, 'a', 1)
    }).not.toThrow()
    expect(JSON.stringify(g)).toBe(snap)
  })
})

describe('edit follow-ups', () => {
  const withDd = () => {
    const g = E.blankGame('T')
    return E.updateClue(g, firstClue(g).id, { dailyDouble: true, hostNote: 'note' })
  }
  const keeps = (g: Game) => {
    const c = firstClue(g)
    expect([c.dailyDouble, c.hostNote]).toEqual([true, 'note'])
  }
  it('dailyDouble and hostNote survive structural edits', () => {
    const g = withDd()
    keeps(E.addRow(g, 0))
    keeps(E.addCategory(g, 0))
    keeps(E.applyLadder(g, 0, 5, 5))
    keeps(E.renameRound(g, 0, 'x'))
    keeps(E.renameCategory(g, 0, 0, 'x'))
  })
  it('minimum removals return the same object', () => {
    let g = E.blankGame('T')
    for (let i = 0; i < 4; i++) g = E.removeCategory(g, 0, 0)
    for (let i = 0; i < 4; i++) g = E.removeRow(g, 0)
    expect(E.removeRound(g, 0)).toBe(g)
    expect(E.removeCategory(g, 0, 0)).toBe(g)
    expect(E.removeRow(g, 0)).toBe(g)
  })
  it('out-of-range or negative indices return the input', () => {
    const g = E.addRound(E.blankGame('T'))
    for (const i of [-1, 9]) {
      expect(E.removeRound(g, i)).toBe(g)
      expect(E.renameRound(g, i, 'x')).toBe(g)
      expect(E.removeCategory(g, i, 0)).toBe(g)
      expect(E.removeCategory(g, 0, i)).toBe(g)
      expect(E.renameCategory(g, 0, i, 'x')).toBe(g)
      expect(E.renameCategory(g, i, 0, 'x')).toBe(g)
      expect(E.removeRow(g, i)).toBe(g)
      expect(E.addRow(g, i)).toBe(g)
      expect(E.addCategory(g, i)).toBe(g)
      expect(E.applyLadder(g, i, 1, 1)).toBe(g)
    }
  })
  it('addCategory on a round with no categories uses the default ladder', () => {
    const g = E.blankGame('T')
    g.rounds[0]!.categories = []
    expect(vals(E.addCategory(g, 0), 0)).toEqual([100, 200, 300, 400, 500])
  })
  it('neighbour with an unknown id is null', () => {
    expect(E.neighbour(E.blankGame('T'), 'nope', 1)).toBeNull()
  })
  it('no-op edits return the same object', () => {
    const g = E.blankGame('T')
    expect(E.updateClue(g, 'nope', { value: 1 })).toBe(g)
    expect(E.setKind(g, 'nope', 'choice')).toBe(g)
    const six = [...'abcdef'].map((id) => ({ id, text: '' }))
    const c6: Clue = { ...E.blankClue(1, 'choice'), options: six, correctOptionId: 'a' }
    expect(E.addOption(c6)).toBe(c6)
    const c2: Clue = { ...c6, options: six.slice(0, 2) }
    expect(E.removeOption(c2, 'a')).toBe(c2)
    expect(E.removeOption(c6, 'zz')).toBe(c6)
    expect(E.moveOption(c6, 'a', -1)).toBe(c6)
    expect(E.moveOption(c6, 'f', 1)).toBe(c6)
    expect(E.moveOption(c6, 'zz', 1)).toBe(c6)
  })
})

describe('played tile image', () => {
  it('is optional: a game without it parses, and sets / clears without leaving the key', () => {
    const g = E.blankGame('T')
    expect(GameSchema.parse(JSON.parse(JSON.stringify(g))).settings.playedImage).toBeUndefined()
    const set = E.updateSettings(g, { playedImage: 'images/logo.png' })
    expect(set.settings.playedImage).toBe('images/logo.png')
    const cleared = E.updateSettings(set, { playedImage: undefined })
    expect('playedImage' in cleared.settings).toBe(false)
  })
  it('counts as an image ref', () => {
    const g = E.updateSettings(E.blankGame('T'), { playedImage: 'images/logo.png' })
    expect(imageRefs(g)).toContain('images/logo.png')
    expect(imageRefs(E.blankGame('T'))).not.toContain(undefined)
  })
})
