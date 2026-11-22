import { createContext, useContext, useEffect, useMemo, type ReactNode } from 'react'
import { LANGS, t, tp, type Lang, type MsgKey, type Values } from '@quiz/shared'

const KEY = 'quiz:lang'

/** The server's language, else the last one seen here (for screens before the first server message), else Ukrainian. */
export function pickLang(lang: Lang | undefined): Lang {
  if (lang) return lang
  try {
    const v = localStorage.getItem(KEY) as Lang | null
    if (v && LANGS.includes(v)) return v
  } catch {
    /* storage blocked */
  }
  return 'uk'
}

const Ctx = createContext<Lang>('uk')

export function LangProvider(p: { lang: Lang | undefined; children: ReactNode }): JSX.Element {
  const lang = pickLang(p.lang)
  useEffect(() => {
    document.documentElement.lang = lang
    if (!p.lang) return
    try {
      localStorage.setItem(KEY, p.lang)
    } catch {
      /* storage blocked */
    }
  }, [lang, p.lang])
  return <Ctx.Provider value={lang}>{p.children}</Ctx.Provider>
}

export function useT(): { lang: Lang; t: (key: MsgKey, values?: Values) => string; tp: (key: MsgKey, count: number, values?: Values) => string } {
  const lang = useContext(Ctx)
  return useMemo(() => ({ lang, t: (key, values) => t(lang, key, values), tp: (key, count, values) => tp(lang, key, count, values) }), [lang])
}

/** Swaps the unit of shared buzzLines/speedRanking text ("0.412 s", "+0.084 s") into the current language. */
export const secText = (t: (key: 'common.sec', values: { n: string }) => string, s: string): string => s.replace(/^([+-]?[\d.]+) s$/, (_, n: string) => t('common.sec', { n }))
