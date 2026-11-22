import { describe, expect, it } from 'vitest'
import { csvToRound, parseCsv, parseCsvRows, roundToCsv, toCsv } from './csv'
import { testGame } from './testing'
import type { Round } from './types'

describe('parseCsv / toCsv', () => {
  it('handles quotes, commas, newlines, CRLF and blank lines', () => {
    const text = 'a,"b, c","say ""hi""","line1\nline2"\r\n\r\nx,y,,z\n'
    expect(parseCsv(text)).toEqual([
      ['a', 'b, c', 'say "hi"', 'line1\nline2'],
      ['x', 'y', '', 'z'],
    ])
  })
  it('round-trips through toCsv', () => {
    const rows = [['plain', 'with,comma', 'with "quote"', 'multi\nline', '']]
    expect(parseCsv(toCsv(rows))).toEqual(rows)
  })
})

describe('csv round trip', () => {
  it('keeps option text that looks like a letter prefix, and skips blank template rows', () => {
    const round: Round = { id: 'r', name: 'R', categories: [{ id: 'c', name: 'C', clues: [{ id: 'k', value: 100, kind: 'choice', question: { text: 'Q' }, answer: { text: 'A' }, options: [{ id: 'a', text: 'A. Lincoln' }, { id: 'b', text: 'B' }], correctOptionId: 'a' }] }] }
    const csv = roundToCsv(round)
    expect(csv).toContain('A) A. Lincoln|B) B')
    expect(csvToRound(csv).round!.categories[0]!.clues[0]!.options!.map((o) => o.text)).toEqual(['A. Lincoln', 'B'])
    const withBlank = csv + 'C,200,open,,,,\r\n'
    expect(csvToRound(withBlank)).toMatchObject({ errors: [] })
    expect(csvToRound(withBlank).round!.categories).toHaveLength(1)
  })
})

describe('csvToRound', () => {
  const csv = [
    'category,value,type,question,answer,options,correct',
    'Space,200,open,Red planet?,Mars,,',
    'Space,100,choice,How many planets?,8,A) 7|B) 8|C) 9,B',
    'Food,100,open,"Pizza cheese, usually?",Mozzarella,,',
  ].join('\n')

  it('groups by category in first-seen order and sorts by value', () => {
    const { round, errors } = csvToRound('﻿' + csv, 'Imported')
    expect(errors).toEqual([])
    expect(round!.name).toBe('Imported')
    expect(round!.categories.map((c) => c.name)).toEqual(['Space', 'Food'])
    expect(round!.categories[0]!.clues.map((c) => c.value)).toEqual([100, 200])
    const mc = round!.categories[0]!.clues[0]!
    expect(mc.kind).toBe('choice')
    expect(mc.options!.map((o) => [o.id, o.text])).toEqual([
      ['a', '7'],
      ['b', '8'],
      ['c', '9'],
    ])
    expect(mc.correctOptionId).toBe('b')
    expect(round!.categories[1]!.clues[0]!.question.text).toBe('Pizza cheese, usually?')
  })

  it('reports errors by line number', () => {
    const bad = [
      'category,value,type,question,answer,options,correct',
      ',100,open,Q,A,,',
      'Cat,abc,open,Q,A,,',
      'Cat,100,choice,Q,A,One|Two|Three,D',
      'Cat,100,quiz,Q,A,,',
      'Cat,100,choice,Q,A,Only,A',
      'Cat,100,open,,A,,',
    ].join('\n')
    expect(csvToRound(bad).errors).toEqual([
      'line 2: category is empty',
      'line 3: value "abc" is not a whole number',
      'line 4: correct letter D but only 3 options',
      'line 5: type must be open or choice',
      'line 6: choice needs 2–6 non-empty options',
      'line 7: question is empty',
    ])
    expect(csvToRound(bad).round).toBeNull()
  })

  it('rejects a wrong header and empty files', () => {
    expect(csvToRound('a,b,c\n1,2,3').errors[0]).toMatch(/^line 1: header must be category,value,type/)
    expect(csvToRound('').errors).toEqual(['empty file'])
  })
})

describe('roundToCsv', () => {
  const norm = (r: Round) =>
    r.categories.map((c) => ({
      name: c.name,
      clues: c.clues.map((x) => ({
        value: x.value,
        kind: x.kind,
        q: x.question.text,
        a: x.answer.text,
        options: x.options?.map((o) => o.text) ?? [],
        correct: x.correctOptionId ?? null,
      })),
    }))

  it('round-trips through csvToRound', () => {
    const round = testGame().rounds[0]!
    const back = csvToRound(roundToCsv(round), round.name)
    expect(back.errors).toEqual([])
    expect(norm(back.round!)).toEqual(norm(round))
  })
})

describe('csv M6 fixes', () => {
  const head = 'category,value,type,question,answer,options,correct'
  it('parseCsvRows reports physical lines, counting newlines inside quotes', () => {
    const rows = parseCsvRows('a,b\n\n"x\ny",z\nlast,row\r\nend,1')
    expect(rows.map((r) => r.line)).toEqual([1, 3, 5, 6])
  })
  it('csvToRound reports the physical line after a multi-line quoted field', () => {
    const csv = [head, 'A,100,open,"two\nlines",x,,', 'B,abc,open,q,a,,'].join('\n')
    expect(csvToRound(csv).errors).toEqual(['line 4: value "abc" is not a whole number'])
  })
  it('round-trips option text containing | and \\', () => {
    const round: Round = {
      id: 'r',
      name: 'R',
      categories: [
        {
          id: 'c',
          name: 'C',
          clues: [
            {
              id: 'k',
              value: 100,
              kind: 'choice',
              question: { text: 'q' },
              answer: { text: 'a' },
              options: [
                { id: 'a', text: 'A|B' },
                { id: 'b', text: 'C\\D' },
              ],
              correctOptionId: 'b',
            },
          ],
        },
      ],
    }
    const back = csvToRound(roundToCsv(round)).round!
    expect(back.categories[0]!.clues[0]!.options!.map((o) => o.text)).toEqual(['A|B', 'C\\D'])
    expect(back.categories[0]!.clues[0]!.correctOptionId).toBe('b')
  })
  it('round-trips trailing backslash, \\| and CRLF inside a quoted field', () => {
    const texts = (opts: string[]) =>
      csvToRound(
        roundToCsv({
          id: 'r',
          name: 'R',
          categories: [
            {
              id: 'c',
              name: 'C',
              clues: [
                {
                  id: 'k',
                  value: 1,
                  kind: 'choice',
                  question: { text: 'q' },
                  answer: { text: 'a' },
                  options: opts.map((text, i) => ({ id: 'ab'[i]!, text })),
                  correctOptionId: 'a',
                },
              ],
            },
          ],
        }),
      ).round!.categories[0]!.clues[0]!.options!.map((o) => o.text)
    expect(texts(['x\\', '\\|'])).toEqual(['x\\', '\\|'])
    expect(parseCsv('a,"x\r\ny",z')).toEqual([['a', 'x\r\ny', 'z']])
    expect(parseCsvRows('"x\r\ny",1\r\nnext,2').map((r) => r.line)).toEqual([1, 3])
  })
  it('header only is an error', () => {
    expect(csvToRound(head + '\n')).toEqual({ round: null, errors: ['no clues: add rows under the header'] })
  })
})
