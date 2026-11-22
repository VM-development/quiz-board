import { useEffect, useState, type InputHTMLAttributes } from 'react'
import type { Settings } from '@quiz/shared'
import { Glass } from '../glass/Glass'

type NumProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'min' | 'max'> & {
  value: number
  min: number
  max?: number
  /** Whole numbers only (default true). */
  int?: boolean
  onChange: (n: number) => void
}

/** A number input that lets the field be cleared while typing; it reports only valid numbers in range. */
export function Num({ value, min, max = Number.MAX_SAFE_INTEGER, int = true, onChange, ...rest }: NumProps) {
  const [text, setText] = useState(String(value))
  useEffect(() => {
    if (Number(text) !== value) setText(String(value))
    // only an outside change of `value` resets the text
  }, [value])
  return (
    <input
      {...rest}
      type="number"
      inputMode={int ? 'numeric' : 'decimal'}
      min={min}
      max={max}
      step={int ? 1 : 'any'}
      value={text}
      onBlur={() => setText(String(value))}
      onChange={(e) => {
        setText(e.target.value)
        const n = e.target.valueAsNumber
        if (Number.isFinite(n) && n >= min && n <= max && (!int || Number.isInteger(n))) onChange(n)
      }}
    />
  )
}

/** Every field of the game's `Settings` (spec §7). */
export function GameSettingsForm({ settings: s, readOnly, onChange }: { settings: Settings; readOnly: boolean; onChange: (patch: Partial<Settings>) => void }) {
  return (
    <Glass variant="panel" as="section" className="ed-settings" aria-label="Game settings">
      <h2>Game settings</h2>
      <fieldset disabled={readOnly}>
        <legend>Scoring and timer</legend>
        <label>
          Timer (seconds)
          <Num value={s.timerSec} min={1} max={600} onChange={(timerSec) => onChange({ timerSec })} />
        </label>
        <label className="check">
          <input type="checkbox" checked={s.wrongSubtracts} onChange={(e) => onChange({ wrongSubtracts: e.target.checked })} /> A wrong answer
          subtracts the value
        </label>
        <label className="check">
          <input type="checkbox" checked={s.mcWrongSubtracts} onChange={(e) => onChange({ mcWrongSubtracts: e.target.checked })} /> A wrong
          multiple-choice pick subtracts the value
        </label>
        <label className="check">
          <input type="checkbox" checked={s.mcSpeedScoring} onChange={(e) => onChange({ mcSpeedScoring: e.target.checked })} /> Speed scoring
          for "Everyone answers" (faster correct picks earn more)
        </label>
        <label className="check">
          <input type="checkbox" checked={s.teamMode} onChange={(e) => onChange({ teamMode: e.target.checked })} /> Team mode
        </label>
      </fieldset>
      <fieldset disabled={readOnly}>
        <legend>New clues and multiple choice</legend>
        <label>
          Default clue type
          <select value={s.defaultKind} onChange={(e) => onChange({ defaultKind: e.target.value as Settings['defaultKind'] })}>
            <option value="open">Open</option>
            <option value="choice">Multiple choice</option>
          </select>
        </label>
        <label>
          Default multiple-choice mode
          <select value={s.defaultChoiceMode} onChange={(e) => onChange({ defaultChoiceMode: e.target.value as Settings['defaultChoiceMode'] })}>
            <option value="buzz">Buzz &amp; choose</option>
            <option value="all">Everyone answers</option>
          </select>
        </label>
        <label>
          Show the options
          <select
            value={s.optionsAutoShowSec === null ? 'manual' : 'auto'}
            onChange={(e) => onChange({ optionsAutoShowSec: e.target.value === 'manual' ? null : 3 })}
          >
            <option value="manual">When the host presses O</option>
            <option value="auto">Automatically after some seconds</option>
          </select>
        </label>
        {s.optionsAutoShowSec !== null && (
          <label>
            Show the options after (seconds)
            <Num value={s.optionsAutoShowSec} min={0} int={false} onChange={(optionsAutoShowSec) => onChange({ optionsAutoShowSec })} />
          </label>
        )}
      </fieldset>
      <fieldset disabled={readOnly}>
        <legend>Buzzers</legend>
        <label>
          Open the buzzers
          <select
            value={s.buzzOpenMode.kind}
            onChange={(e) => {
              const kind = e.target.value as Settings['buzzOpenMode']['kind']
              onChange({ buzzOpenMode: kind === 'afterSec' ? { kind, sec: s.buzzOpenMode.sec ?? 3 } : { kind } })
            }}
          >
            <option value="manual">When the host presses B</option>
            <option value="onClue">As soon as the clue opens</option>
            <option value="afterSec">Some seconds after the clue opens</option>
          </select>
        </label>
        {s.buzzOpenMode.kind === 'afterSec' && (
          <label>
            Open the buzzers after (seconds)
            <Num value={s.buzzOpenMode.sec ?? 3} min={0} int={false} onChange={(sec) => onChange({ buzzOpenMode: { kind: 'afterSec', sec } })} />
          </label>
        )}
        <label>
          Buzzer lead time
          <select value={s.buzzLeadMs === 'auto' ? 'auto' : 'fixed'} onChange={(e) => onChange({ buzzLeadMs: e.target.value === 'auto' ? 'auto' : 300 })}>
            <option value="auto">Automatic (from the slowest phone)</option>
            <option value="fixed">Fixed</option>
          </select>
        </label>
        {s.buzzLeadMs !== 'auto' && (
          <label>
            Lead time (ms)
            <Num value={s.buzzLeadMs} min={0} max={2000} onChange={(buzzLeadMs) => onChange({ buzzLeadMs })} />
          </label>
        )}
        <label>
          Grace window (ms)
          <Num value={s.graceMs} min={0} max={5000} onChange={(graceMs) => onChange({ graceMs })} />
        </label>
        <label>
          Early-buzz lockout (ms)
          <Num value={s.earlyBuzzLockoutMs} min={0} max={5000} onChange={(earlyBuzzLockoutMs) => onChange({ earlyBuzzLockoutMs })} />
        </label>
        <label>
          After a wrong answer
          <select value={s.afterWrong} onChange={(e) => onChange({ afterWrong: e.target.value as Settings['afterWrong'] })}>
            <option value="queue">Next in the queue answers</option>
            <option value="reopen">Reopen the buzzers</option>
          </select>
        </label>
      </fieldset>
    </Glass>
  )
}
