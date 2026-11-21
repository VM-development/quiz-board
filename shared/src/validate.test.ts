import { describe, expect, it } from 'vitest'
import { testGame } from './testing'
import type { Option } from './types'
import { clueProblems, gameProblems } from './validate'

const mc = (options: Option[], correctOptionId?: string) => ({
  kind: 'choice' as const,
  question: { text: 'Q' },
  options,
  correctOptionId,
})
const opts = (n: number) => Array.from({ length: n }, (_, i) => ({ id: 'abcdefg'[i]!, text: `opt ${i}` }))

describe('clueProblems', () => {
  it('accepts valid open and MC clues', () => {
    expect(clueProblems({ kind: 'open', question: { text: 'Q' } })).toEqual([])
    expect(clueProblems(mc(opts(2), 'a'))).toEqual([])
    expect(clueProblems(mc(opts(6), 'f'))).toEqual([])
  })
  it('flags every rule', () => {
    expect(clueProblems({ kind: 'open', question: { text: '  ' } })).toEqual(['Question is empty'])
    expect(clueProblems(mc(opts(1), 'a'))).toEqual(['Needs at least 2 options'])
    expect(clueProblems(mc(opts(7), 'a'))).toEqual(['At most 6 options'])
    expect(clueProblems(mc([...opts(2), { id: 'x', text: ' ' }], 'a'))).toEqual(['An option is empty'])
    expect(clueProblems(mc(opts(3)))).toEqual(['Mark the correct option'])
    expect(clueProblems(mc([{ id: 'a', text: '1' }, { id: 'a', text: '2' }], 'a'))).toEqual(['Option ids must be unique'])
  })
  it('an option with only an image is not empty', () => {
    expect(clueProblems(mc([{ id: 'a', text: '', image: 'images/x.webp' }, { id: 'b', text: 'B' }], 'a'))).toEqual([])
  })
})

describe('gameProblems', () => {
  it('is empty for a valid game and names broken clues and the final', () => {
    const g = testGame()
    expect(gameProblems(g)).toEqual([])
    g.rounds[0]!.categories[0]!.clues[1]!.correctOptionId = undefined
    g.final!.question.text = ''
    expect(gameProblems(g)).toEqual([
      { id: 'all200', problems: ['Mark the correct option'] },
      { id: 'final', problems: ['Question is empty'] },
    ])
  })
})
