import { CSV_HEADER, type CsvError, type ProblemCode } from '@quiz/shared'
import type { useT } from '../i18n'

type T = ReturnType<typeof useT>['t']

export const problemText = (t: T, code: ProblemCode): string => t(`editor.problem.${code}`)

/** "line N: message" (translated) for a CSV import error. */
export function csvErrorText(t: T, e: CsvError): string {
  const text = t(`editor.csv.${e.code}`, {
    header: CSV_HEADER.join(','),
    value: e.code === 'bad-correct' && !e.value ? t('editor.csv.emptyValue') : (e.value ?? ''),
    count: e.count ?? 0,
  })
  return e.line === undefined ? text : t('editor.csv.line', { line: e.line, text })
}
