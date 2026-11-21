import { newId } from './ids'
import type { Clue, Round } from './types'

export const CSV_HEADER = ['category', 'value', 'type', 'question', 'answer', 'options', 'correct'] as const
const LETTERS = 'ABCDEF'

/** RFC 4180 parser. Blank lines are dropped. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (quoted) {
      if (c !== '"') field += c
      else if (text[i + 1] === '"') {
        field += '"'
        i++
      } else quoted = false
    } else if (c === '"' && field === '') quoted = true
    else if (c === ',') {
      row.push(field)
      field = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else field += c
  }
  if (field !== '' || row.length) {
    row.push(field)
    rows.push(row)
  }
  return rows.filter((r) => !(r.length === 1 && r[0] === ''))
}

const quote = (f: string) => (/[",\r\n]/.test(f) ? `"${f.replace(/"/g, '""')}"` : f)

export function toCsv(rows: string[][]): string {
  return rows.map((r) => r.map(quote).join(',')).join('\r\n') + '\r\n'
}

export function csvToRound(text: string, name = 'Imported'): { round: Round | null; errors: string[] } {
  const rows = parseCsv(text.replace(/^﻿/, ''))
  if (!rows.length) return { round: null, errors: ['empty file'] }
  const head = rows[0]!.map((h) => h.trim().toLowerCase())
  if (CSV_HEADER.some((h, i) => head[i] !== h))
    return { round: null, errors: [`line 1: header must be ${CSV_HEADER.join(',')}`] }

  const cats = new Map<string, Clue[]>()
  const errors: string[] = []
  rows.slice(1).forEach((r, i) => {
    const line = i + 2
    const fail = (msg: string) => void errors.push(`line ${line}: ${msg}`)
    const [category = '', value = '', type = '', question = '', answer = '', options = '', correct = ''] = r.map((f) => f.trim())
    if (!category) return fail('category is empty')
    const v = Number(value)
    if (value === '' || !Number.isInteger(v) || v < 0) return fail(`value "${value}" is not a whole number`)
    if (type !== 'open' && type !== 'choice') return fail('type must be open or choice')
    if (!question) return fail('question is empty')
    const clue: Clue = { id: newId(), value: v, kind: type, question: { text: question }, answer: { text: answer } }
    if (type === 'choice') {
      const texts = options.split('|').map((o) => o.trim().replace(/^[A-F][).:]\s+/, ''))
      if (texts.length < 2 || texts.length > 6 || texts.some((t) => !t)) return fail('choice needs 2–6 non-empty options')
      const ci = correct.length === 1 ? LETTERS.indexOf(correct.toUpperCase()) : -1
      if (ci < 0 || ci >= texts.length) return fail(`correct letter ${correct || '(empty)'} but only ${texts.length} options`)
      clue.options = texts.map((t, k) => ({ id: LETTERS[k]!.toLowerCase(), text: t }))
      clue.correctOptionId = clue.options[ci]!.id
    }
    const list = cats.get(category) ?? []
    list.push(clue)
    cats.set(category, list)
  })
  if (errors.length) return { round: null, errors }
  return {
    round: {
      id: newId(),
      name,
      categories: [...cats].map(([n, clues]) => ({ id: newId(), name: n, clues: clues.sort((a, b) => a.value - b.value) })),
    },
    errors: [],
  }
}

export function roundToCsv(round: Round): string {
  const rows: string[][] = [[...CSV_HEADER]]
  for (const c of round.categories)
    for (const x of c.clues) {
      const ci = x.options?.findIndex((o) => o.id === x.correctOptionId) ?? -1
      rows.push([
        c.name,
        String(x.value),
        x.kind,
        x.question.text,
        x.answer.text,
        x.options?.map((o) => o.text).join('|') ?? '',
        ci >= 0 ? LETTERS[ci]! : '',
      ])
    }
  return toCsv(rows)
}
