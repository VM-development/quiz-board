import { useState, type FormEvent } from 'react'
import { Glass } from '../glass/Glass'
import { errorText } from '../ui/errors'

/** Wager entry. Daily Double: can be re-sent until the host confirms. Final: locks once sent. */
export function WagerForm(p: { max: number; current: number | null; lockOnSend: boolean; error: { code: string } | null; onSubmit: (amount: number) => void }) {
  const [text, setText] = useState(p.current === null ? '' : String(p.current))
  const [sent, setSent] = useState(false)
  const [local, setLocal] = useState<string | null>(null)
  const [stale] = useState(p.error) // an error from before this form opened is not about it
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const n = Number(text)
    if (text.trim() === '' || !Number.isInteger(n) || n < 0 || n > p.max) {
      setLocal(`Enter a whole number from 0 to ${p.max}`)
      return
    }
    setLocal(null)
    setSent(true)
    p.onSubmit(n)
  }
  const locked = p.lockOnSend && sent
  const err = local ?? (p.error && p.error !== stale ? errorText(p.error.code) : null)
  return (
    <Glass variant="panel" as="form" className="join play-form" onSubmit={submit}>
      <label>
        Your wager (max {p.max})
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
            setLocal(`Enter a whole number from 0 to ${p.max}`)
          }}
          onChange={(e) => {
            setText(e.target.value)
            setSent(false)
          }}
        />
      </label>
      {err && <p className="warn">{err}</p>}
      {sent && !err && <p className="muted">{p.lockOnSend ? 'Wager sent' : 'Wager sent. You can change it until the host confirms.'}</p>}
      <Glass variant="button" as="button" type="submit" hero pressable className="big" data-testid="wager-submit" disabled={locked}>
        {p.lockOnSend ? 'Lock in wager' : 'Send wager'}
      </Glass>
    </Glass>
  )
}
