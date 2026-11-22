import { newId } from './ids'
import type { Clue, Round } from './types'

export const CSV_HEADER = ['category', 'value', 'type', 'question', 'answer', 'options', 'correct'] as const
const LETTERS = 'ABCDEF'

/** RFC 4180 parser. Blank lines are dropped; `line` is the physical line of each row's first character. */
export function parseCsvRows(text: string): { cells: string[]; line: number }[] {
  const rows: { cells: string[]; line: number }[] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  let line = 1
  let start = 1
  const end = () => {
    row.push(field)
    rows.push({ cells: row, line: start })
    row = []
    field = ''
    start = line
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (c === '\n' || (c === '\r' && text[i + 1] !== '\n')) line++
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
      if (c === '\r' && text[i + 1] === '\n') {
        i++
        line++
      }
      end()
    } else field += c
  }
  if (field !== '' || row.length) end()
  return rows.filter((r) => !(r.cells.length === 1 && r.cells[0] === ''))
}

export const parseCsv = (text: string): string[][] => parseCsvRows(text).map((r) => r.cells)

/** Split on unescaped `|`; `\|` and `\\` are unescaped. */
function splitOptions(s: string): string[] {
  const out = ['']
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\' && (s[i + 1] === '|' || s[i + 1] === '\\')) out[out.length - 1] += s[++i]
    else if (s[i] === '|') out.push('')
    else out[out.length - 1] += s[i]
  }
  return out
}

const quote = (f: string) => (/[",\r\n]/.test(f) ? `"${f.replace(/"/g, '""')}"` : f)

export function toCsv(rows: string[][]): string {
  return rows.map((r) => r.map(quote).join(',')).join('\r\n') + '\r\n'
}

export type CsvErrorCode = 'empty-file' | 'header' | 'no-category' | 'bad-value' | 'bad-type' | 'no-question' | 'bad-options' | 'bad-correct' | 'no-rows'
/** `line` is the physical line (none for the whole file); `value` is the offending cell, `count` the number of options. */
export type CsvError = { code: CsvErrorCode; line?: number; value?: string; count?: number }

export function csvToRound(text: string, name = 'Imported'): { round: Round | null; errors: CsvError[] } {
  const rows = parseCsvRows(text.replace(/^﻿/, ''))
  if (!rows.length) return { round: null, errors: [{ code: 'empty-file' }] }
  const head = rows[0]!.cells.map((h) => h.trim().toLowerCase())
  if (CSV_HEADER.some((h, i) => head[i] !== h))
    return { round: null, errors: [{ code: 'header', line: 1 }] }

  const cats = new Map<string, Clue[]>()
  const errors: CsvError[] = []
  rows.slice(1).forEach(({ cells: r, line }) => {
    const fail = (code: CsvErrorCode, extra: Partial<CsvError> = {}) => void errors.push({ code, line, ...extra })
    const [category = '', value = '', type = '', question = '', answer = '', options = '', correct = ''] = r.map((f) => f.trim())
    if (!question && !answer) return // a blank template tile
    if (!category) return fail('no-category')
    const v = Number(value)
    if (value === '' || !Number.isInteger(v) || v < 0) return fail('bad-value', { value })
    if (type !== 'open' && type !== 'choice') return fail('bad-type')
    if (!question) return fail('no-question')
    const clue: Clue = { id: newId(), value: v, kind: type, question: { text: question }, answer: { text: answer } }
    if (type === 'choice') {
      const texts = splitOptions(options).map((o) => o.trim().replace(/^[A-F][).:]\s+/, ''))
      if (texts.length < 2 || texts.length > 6 || texts.some((t) => !t)) return fail('bad-options')
      const ci = correct.length === 1 ? LETTERS.indexOf(correct.toUpperCase()) : -1
      if (ci < 0 || ci >= texts.length) return fail('bad-correct', { value: correct, count: texts.length })
      clue.options = texts.map((t, k) => ({ id: LETTERS[k]!.toLowerCase(), text: t }))
      clue.correctOptionId = clue.options[ci]!.id
    }
    const list = cats.get(category) ?? []
    list.push(clue)
    cats.set(category, list)
  })
  if (errors.length) return { round: null, errors }
  if (!cats.size) return { round: null, errors: [{ code: 'no-rows' }] }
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
        x.options?.map((o, k) => `${LETTERS[k]}) ${o.text.replace(/[\\|]/g, '\\$&')}`).join('|') ?? '',
        ci >= 0 ? LETTERS[ci]! : '',
      ])
    }
  return toCsv(rows)
}
