import { useState, type FormEvent } from 'react'
import { Glass } from '../glass/Glass'
import { errorText } from '../ui/errors'
import { useT } from '../i18n'

/** Wager entry. Daily Double: can be re-sent until the host confirms. Final: locks once sent. */
export function WagerForm(p: { max: number; current: number | null; lockOnSend: boolean; offline?: boolean; error: { code: string } | null; onSubmit: (amount: number) => void }) {
  const [text, setText] = useState(p.current === null ? '' : String(p.current))
  const [sent, setSent] = useState<{ error: object | null } | null>(null) // the error seen when sent
  const [local, setLocal] = useState<string | null>(null)
  const { lang, t } = useT()
  const [stale] = useState(p.error) // an error from before this form opened is not about it
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const n = Number(text)
    if (text.trim() === '' || !Number.isInteger(n) || n < 0 || n > p.max) {
      setLocal(t('phone.wager.range', { max: p.max }))
      return
    }
    setLocal(null)
    setSent({ error: p.error })
    p.onSubmit(n)
  }
  // a newer error after sending is the server refusing it: unlock so it can be corrected
  // a newer error after sending is the server's answer: forget the send so the form reopens (and stays open once the error fades)
  if (sent && p.error && p.error !== sent.error) setSent(null)
  const isSent = !!sent
  const locked = p.lockOnSend && isSent
  const err = local ?? (p.error && p.error !== stale ? errorText(p.error.code, lang) : null)
  return (
    <Glass variant="panel" as="form" className="join play-form" onSubmit={submit}>
      <label>
        {t('phone.wager.label', { max: p.max })}
        <input
          data-testid="wager-input"
          type="number"
          inputMode="numeric"
          min={0}
          max={p.max}
          step={1}
          value={text}
          disabled={locked}
          onInvalid={(e) => {
            e.preventDefault() // our own inline message instead of the browser bubble
            setLocal(t('phone.wager.range', { max: p.max }))
          }}
          onChange={(e) => {
            setText(e.target.value)
            setSent(null)
          }}
        />
      </label>
      {err && <p className="warn">{err}</p>}
      {isSent && !err && <p className="muted">{p.lockOnSend ? t('phone.wager.sentFinal') : t('phone.wager.sentDd')}</p>}
      <Glass variant="button" as="button" type="submit" hero pressable className="big" data-testid="wager-submit" disabled={locked || p.offline}>
        {p.lockOnSend ? t('phone.wager.lock') : t('phone.wager.send')}
      </Glass>
    </Glass>
  )
}
