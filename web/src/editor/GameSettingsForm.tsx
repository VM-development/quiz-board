import { useEffect, useState, type InputHTMLAttributes } from 'react'
import type { Settings } from '@quiz/shared'
import { Glass } from '../glass/Glass'
import { useT } from '../i18n'
import { ImageField } from './ImageField'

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
export function GameSettingsForm({ gameId, settings: s, readOnly, onChange }: { gameId: string; settings: Settings; readOnly: boolean; onChange: (patch: Partial<Settings>) => void }) {
  const { t } = useT()
  return (
    <Glass variant="panel" as="section" className="ed-settings" aria-label={t('editor.settings')}>
      <h2>{t('editor.settings')}</h2>
      <fieldset disabled={readOnly}>
        <legend>{t('editor.set.scoring')}</legend>
        <label>
          {t('editor.set.timer')}
          <Num value={s.timerSec} min={1} max={600} onChange={(timerSec) => onChange({ timerSec })} />
        </label>
        <label className="check">
          <input type="checkbox" checked={s.wrongSubtracts} onChange={(e) => onChange({ wrongSubtracts: e.target.checked })} /> {t('editor.set.wrongSubtracts')}
        </label>
        <label className="check">
          <input type="checkbox" checked={s.mcWrongSubtracts} onChange={(e) => onChange({ mcWrongSubtracts: e.target.checked })} /> {t('editor.set.mcWrongSubtracts')}
        </label>
        <label className="check">
          <input type="checkbox" checked={s.mcSpeedScoring} onChange={(e) => onChange({ mcSpeedScoring: e.target.checked })} /> {t('editor.set.speed')}
        </label>
        <label className="check">
          <input type="checkbox" checked={s.teamMode} onChange={(e) => onChange({ teamMode: e.target.checked })} /> {t('editor.set.teamMode')}
        </label>
        <div className="ed-set-image">
          <span aria-hidden="true">{t('editor.set.playedImage')}</span>
          <ImageField gameId={gameId} value={s.playedImage} readOnly={readOnly} label={t('editor.set.playedImage')} onChange={(playedImage) => onChange({ playedImage })} />
        </div>
      </fieldset>
      <fieldset disabled={readOnly}>
        <legend>{t('editor.set.newClues')}</legend>
        <label>
          {t('editor.set.defaultKind')}
          <select value={s.defaultKind} onChange={(e) => onChange({ defaultKind: e.target.value as Settings['defaultKind'] })}>
            <option value="open">{t('editor.kind.open')}</option>
            <option value="choice">{t('editor.kind.choice')}</option>
          </select>
        </label>
        <label>
          {t('editor.set.defaultMode')}
          <select value={s.defaultChoiceMode} onChange={(e) => onChange({ defaultChoiceMode: e.target.value as Settings['defaultChoiceMode'] })}>
            <option value="buzz">{t('editor.mode.buzz')}</option>
            <option value="all">{t('editor.mode.all')}</option>
          </select>
        </label>
        <label>
          {t('editor.set.showOptions')}
          <select
            value={s.optionsAutoShowSec === null ? 'manual' : 'auto'}
            onChange={(e) => onChange({ optionsAutoShowSec: e.target.value === 'manual' ? null : 3 })}
          >
            <option value="manual">{t('editor.set.showManual')}</option>
            <option value="auto">{t('editor.set.showAuto')}</option>
          </select>
        </label>
        {s.optionsAutoShowSec !== null && (
          <label>
            {t('editor.set.showAfter')}
            <Num value={s.optionsAutoShowSec} min={0} int={false} onChange={(optionsAutoShowSec) => onChange({ optionsAutoShowSec })} />
          </label>
        )}
      </fieldset>
      <fieldset disabled={readOnly}>
        <legend>{t('editor.set.buzzers')}</legend>
        <label>
          {t('editor.set.openBuzzers')}
          <select
            value={s.buzzOpenMode.kind}
            onChange={(e) => {
              const kind = e.target.value as Settings['buzzOpenMode']['kind']
              onChange({ buzzOpenMode: kind === 'afterSec' ? { kind, sec: s.buzzOpenMode.sec ?? 3 } : { kind } })
            }}
          >
            <option value="manual">{t('editor.set.openManual')}</option>
            <option value="onClue">{t('editor.set.openOnClue')}</option>
            <option value="afterSec">{t('editor.set.openAfter')}</option>
          </select>
        </label>
        {s.buzzOpenMode.kind === 'afterSec' && (
          <label>
            {t('editor.set.openAfterSec')}
            <Num value={s.buzzOpenMode.sec ?? 3} min={0} int={false} onChange={(sec) => onChange({ buzzOpenMode: { kind: 'afterSec', sec } })} />
          </label>
        )}
        <label>
          {t('editor.set.lead')}
          <select value={s.buzzLeadMs === 'auto' ? 'auto' : 'fixed'} onChange={(e) => onChange({ buzzLeadMs: e.target.value === 'auto' ? 'auto' : 300 })}>
            <option value="auto">{t('editor.set.leadAuto')}</option>
            <option value="fixed">{t('editor.set.leadFixed')}</option>
          </select>
        </label>
        {s.buzzLeadMs !== 'auto' && (
          <label>
            {t('editor.set.leadMs')}
            <Num value={s.buzzLeadMs} min={0} max={2000} onChange={(buzzLeadMs) => onChange({ buzzLeadMs })} />
          </label>
        )}
        <label>
          {t('editor.set.grace')}
          <Num value={s.graceMs} min={0} max={5000} onChange={(graceMs) => onChange({ graceMs })} />
        </label>
        <label>
          {t('editor.set.early')}
          <Num value={s.earlyBuzzLockoutMs} min={0} max={5000} onChange={(earlyBuzzLockoutMs) => onChange({ earlyBuzzLockoutMs })} />
        </label>
        <label>
          {t('editor.set.afterWrong')}
          <select value={s.afterWrong} onChange={(e) => onChange({ afterWrong: e.target.value as Settings['afterWrong'] })}>
            <option value="queue">{t('editor.set.queue')}</option>
            <option value="reopen">{t('editor.set.reopen')}</option>
          </select>
        </label>
      </fieldset>
    </Glass>
  )
}
