import { hasKey, t, type Lang } from '@quiz/shared'

/** A server error code as a sentence: 'error.<code>', else 'error.unknown'. */
export const errorText = (code: string | undefined, lang: Lang): string => {
  const key = `error.${code}`
  return t(lang, code && hasKey(key) ? key : 'error.unknown')
}
