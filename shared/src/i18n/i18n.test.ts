import { describe, expect, it } from 'vitest'
import { board } from './board'
import { common } from './common'
import { errors } from './errors'
import { editor } from './editor'
import { host } from './host'
import { library } from './library'
import { phone } from './phone'
import { hasKey, messages, t, tp, type Entry } from './index'

const AREAS = { common, errors, phone, board, host, library, editor }
const forms = (e: Entry): string[] => (typeof e === 'string' ? [e] : Object.values(e).filter((s): s is string => s !== undefined))
// {count} is supplied by tp, so a language may spell one form out ("one player") and use {count} in another
const holes = (s: string) => [...new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!))].filter((h) => h !== 'count').sort()

describe('dictionary', () => {
  for (const [area, d] of Object.entries(AREAS)) {
    const prefix = area === 'errors' ? 'error' : area
    it(`${area}: same keys in uk and en, all namespaced ${prefix}.*`, () => {
      expect(Object.keys(d.uk).sort()).toEqual(Object.keys(d.en).sort())
      for (const k of Object.keys(d.en)) expect(k.startsWith(prefix + '.'), k).toBe(true)
    })
    it(`${area}: same {placeholders} per key, in every plural form`, () => {
      for (const k of Object.keys(d.en) as (keyof typeof d.en)[]) {
        const all = [...forms(d.uk[k]), ...forms(d.en[k])]
        for (const s of all) expect(holes(s), `${k}: ${s}`).toEqual(holes(all[0]!))
        for (const s of all) expect(s.trim(), k).not.toBe('')
      }
    })
  }

  it('a plural en entry has a plural uk entry', () => {
    for (const [area, d] of Object.entries(AREAS))
      for (const k of Object.keys(d.en) as (keyof typeof d.en)[])
        if (typeof d.en[k] !== 'string') expect(typeof d.uk[k], `${area}: ${k}`).not.toBe('string')
  })

  it('no key is defined in two areas', () => {
    const keys = Object.values(AREAS).flatMap((d) => Object.keys(d.en))
    expect(keys.length).toBe(new Set(keys).size)
  })

  it('messages() rejects a key missing in one language (compile time)', () => {
    // @ts-expect-error 'x.b' is missing in en
    const m = messages({ uk: { 'x.a': 'a', 'x.b': 'b' }, en: { 'x.a': 'a' } })
    expect(Object.keys(m.uk)).toEqual(['x.a', 'x.b'])
  })
})

describe('t', () => {
  it('interpolates {placeholders} and leaves unknown ones', () => {
    expect(t('uk', 'phone.answering', { name: 'Анна' })).toBe('Анна відповідає')
    expect(t('en', 'phone.answering', { name: 'Anna' })).toBe('Anna is answering')
    expect(t('en', 'phone.answering')).toBe('{name} is answering')
    expect(t('uk', 'phone.watch')).toBe('Дивіться на табло')
    expect(t('en', 'phone.timeUp')).toBe("Time's up")
  })
  it('a plural entry gives its "other" form', () => {
    expect(t('uk', 'common.players', { count: 1.5 })).toBe('1.5 гравця')
    expect(t('en', 'board.answered', { done: 1, total: 3 })).toBe('1/3 answered')
  })
})

describe('tp', () => {
  const uk = (n: number) => tp('uk', 'common.players', n)
  it('Ukrainian one / few / many', () => {
    expect(uk(1)).toBe('1 гравець')
    expect(uk(21)).toBe('21 гравець')
    expect(uk(2)).toBe('2 гравці')
    expect(uk(22)).toBe('22 гравці')
    expect(uk(5)).toBe('5 гравців')
    expect(uk(11)).toBe('11 гравців')
    expect(tp('en', 'common.players', 1)).toBe('1 player')
    expect(tp('en', 'common.players', 2)).toBe('2 players')
  })
  it('English, and a plain string entry', () => {
    expect(tp('en', 'board.answered', 1, { done: 0, total: 1 })).toBe('0/1 answered')
    expect(tp('en', 'board.answered', 7, { done: 5, total: 7 })).toBe('5/7 answered')
    expect(tp('uk', 'board.lockedIn', 4, { done: 3, total: 4 })).toBe('3/4 готові')
  })
})

describe('hasKey', () => {
  it('knows the dictionary keys only', () => {
    expect(hasKey('error.unknown')).toBe(true)
    expect(hasKey('error.locked-language')).toBe(true)
    expect(hasKey('error.nope')).toBe(false)
    expect(hasKey('toString')).toBe(false)
  })
})

describe('Ukrainian plurals', () => {
  it('every Ukrainian plural entry has one, few, many and other', async () => {
    const { DICT } = await import('./index')
    for (const [key, e] of Object.entries(DICT.uk))
      if (typeof e !== 'string') for (const f of ['one', 'few', 'many', 'other'] as const) expect(e[f], `${key}.${f}`).toBeTruthy()
  })
})
