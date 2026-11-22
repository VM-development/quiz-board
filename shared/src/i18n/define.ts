export type Lang = 'uk' | 'en'
export const LANGS: Lang[] = ['uk', 'en']

/** Plural forms per Intl.PluralRules category (uk: one/few/many/other, en: one/other). */
export type Plural = { one: string; few?: string; many?: string; other: string }
export type Entry = string | Plural

/** Both languages with the same keys; a missing or extra key is a type error. */
export function messages<K extends string>(m: { uk: Record<K, Entry>; en: Record<K, Entry> }): { uk: Record<K, Entry>; en: Record<K, Entry> } {
  return m
}
