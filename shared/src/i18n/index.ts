import { board } from './board'
import { common } from './common'
import type { Entry, Lang } from './define'
import { editor } from './editor'
import { errors } from './errors'
import { host } from './host'
import { library } from './library'
import { phone } from './phone'

export * from './define'

const AREAS = [common, errors, phone, board, host, library, editor]
export type MsgKey =
  | keyof typeof common.en
  | keyof typeof errors.en
  | keyof typeof phone.en
  | keyof typeof board.en
  | keyof typeof host.en
  | keyof typeof library.en
  | keyof typeof editor.en
export type Values = Record<string, string | number>

export const DICT = {
  uk: Object.assign({}, ...AREAS.map((a) => a.uk)) as Record<MsgKey, Entry>,
  en: Object.assign({}, ...AREAS.map((a) => a.en)) as Record<MsgKey, Entry>,
}

const fill = (s: string, values: Values = {}) => s.replace(/\{(\w+)\}/g, (m, k: string) => (Object.hasOwn(values, k) ? String(values[k]) : m))

/** The text for `key` with `{name}` placeholders filled; a plural entry gives its `other` form. */
export function t(lang: Lang, key: MsgKey, values?: Values): string {
  const e = DICT[lang][key]
  return fill(typeof e === 'string' ? e : e.other, values)
}

/** The plural form for `count` (Intl.PluralRules), with `{count}` and `values` filled. A plain string entry works too. */
const RULES = { uk: new Intl.PluralRules('uk'), en: new Intl.PluralRules('en') }

export function tp(lang: Lang, key: MsgKey, count: number, values?: Values): string {
  const e = DICT[lang][key]
  const s = typeof e === 'string' ? e : (e[RULES[lang].select(count) as keyof typeof e] ?? e.other)
  return fill(s, { count, ...values })
}

export function hasKey(k: string): k is MsgKey {
  return Object.hasOwn(DICT.en, k)
}
