import { useState, type FormEvent } from 'react'
import type { Option } from '@quiz/shared'
import { Glass } from '../glass/Glass'
import { errorText } from '../ui/errors'
import { useT } from '../i18n'
import { OptionGrid } from '../ui/OptionGrid'

/** Final answer: a text box, or the options for a choice final. Locks locally once sent. */
export function FinalAnswerForm(p: { options: Option[] | null; gameId?: string; offline?: boolean; error: { code: string } | null; onSend: (a: { text?: string; optionId?: string }) => void }) {
  const [text, setText] = useState('')
  const [sentRaw, setSent] = useState<{ v: string | true; error: object | null } | null>(null)
  const { lang, t } = useT()
  const [stale] = useState(p.error) // an error from before this form opened is not about it
  // a newer error after sending is the server refusing it: unlock so it can be corrected
  if (sentRaw && p.error && p.error !== sentRaw.error) setSent(null) // rejected: reopen for good, not just while the error shows
  const sent: string | boolean = sentRaw ? sentRaw.v : false
  const err = p.error && p.error !== stale ? errorText(p.error.code, lang) : null
  if (p.options)
    return (
      <>
        <OptionGrid
          gameId={p.gameId}
          options={p.options}
          marks={typeof sent === 'string' ? { [sent]: 'mine' } : {}}
          size="phone"
          disabled={sent !== false || p.offline}
          onPick={(optionId) => {
            setSent({ v: optionId, error: p.error })
            p.onSend({ optionId })
          }}
        />
        {err && <p className="warn">{err}</p>}
      </>
    )
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!text.trim() || sent || p.offline) return
    setSent({ v: true, error: p.error })
    p.onSend({ text: text.trim() })
  }
  return (
    <Glass variant="panel" as="form" className="join play-form" onSubmit={submit}>
      <label>
        {t('phone.final.answer')}
        <input data-testid="final-answer-input" value={text} maxLength={200} disabled={!!sent} autoComplete="off" enterKeyHint="send" onChange={(e) => setText(e.target.value)} />
      </label>
      {err && <p className="warn">{err}</p>}
      <Glass variant="button" as="button" type="submit" hero pressable className="big" data-testid="final-answer-submit" disabled={!!sent || !!p.offline || !text.trim()}>
        {t('phone.final.lock')}
      </Glass>
    </Glass>
  )
}
