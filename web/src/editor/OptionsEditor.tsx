import { useId } from 'react'
import { addOption, moveOption, removeOption, type ProblemCode, type Clue, type Final, type Kind, type Option } from '@quiz/shared'
import { Btn, ImageField, withImage } from './ImageField'
import { useT } from '../i18n'
import { problemText } from './text'

export type OptionsPatch = Pick<Clue, 'options' | 'correctOptionId'>

/** MC options (spec §6.1, §8): add, remove, reorder, correct radio, per-option image. Shared by clues and the final. */
export function OptionsEditor(p: {
  item: Clue | Final
  gameId: string
  readOnly: boolean
  onChange: (p: OptionsPatch) => void
  /** Patch built from the latest clue/final (async image uploads); null leaves the game unchanged. */
  onLatest: (f: (latest: Clue | Final) => OptionsPatch | null) => void
}) {
  const { item, gameId, readOnly, onChange } = p
  const { t } = useT()
  const name = useId()
  const opts = item.options ?? []
  const apply = (next: Clue | Final) => {
    if (next !== item) onChange({ options: next.options, correctOptionId: next.correctOptionId })
  }
  const setOpt = (i: number, o: Option) => onChange({ options: opts.map((x, j) => (j === i ? o : x)), correctOptionId: item.correctOptionId })
  const setImage = (optionId: string, img: string | undefined) =>
    p.onLatest((l) =>
      l.options?.some((x) => x.id === optionId)
        ? { options: l.options.map((x) => (x.id === optionId ? withImage(x, img) : x)), correctOptionId: l.correctOptionId }
        : null,
    )
  return (
    <fieldset className="ce-options">
      <legend>{t('editor.options')}</legend>
      <ol>
        {opts.map((o, i) => {
          const letter = String.fromCharCode(65 + i)
          return (
            <li key={o.id} className="ce-option" data-paste>
              <label className="ce-correct" title={t('editor.correctTitle')}>
                <input
                  type="radio"
                  name={name}
                  checked={item.correctOptionId === o.id}
                  onChange={() => onChange({ options: opts, correctOptionId: o.id })}
                />
                <b>{letter}</b>
                <span className="sr-only">{t('editor.isCorrect')}</span>
              </label>
              <input aria-label={t('editor.option', { letter })} value={o.text} placeholder={t('editor.option', { letter })} onChange={(e) => setOpt(i, { ...o, text: e.target.value })} />
              <span className="ce-row">
                <Btn aria-label={t('editor.moveUp', { letter })} disabled={i === 0} onClick={() => apply(moveOption(item, o.id, -1))}>
                  {t('editor.up')}
                </Btn>
                <Btn aria-label={t('editor.moveDown', { letter })} disabled={i === opts.length - 1} onClick={() => apply(moveOption(item, o.id, 1))}>
                  {t('editor.down')}
                </Btn>
                <Btn level="danger" aria-label={t('editor.removeOption', { letter })} disabled={opts.length <= 2} onClick={() => apply(removeOption(item, o.id))}>
                  {t('editor.remove')}
                </Btn>
              </span>
              <ImageField gameId={gameId} value={o.image} readOnly={readOnly} label={t('editor.image.option', { letter })} onChange={(img) => setImage(o.id, img)} />
            </li>
          )
        })}
      </ol>
      <Btn disabled={opts.length >= 6} onClick={() => apply(addOption(item))}>
        {t('editor.addOption')}
      </Btn>
    </fieldset>
  )
}

/** Open / Multiple choice switch. */
export function KindSwitch({ kind, onChange }: { kind: Kind; onChange: (k: Kind) => void }) {
  const { t } = useT()
  const name = useId()
  return (
    <fieldset className="ce-kind">
      <legend>{t('editor.kind')}</legend>
      <label>
        <input type="radio" name={name} checked={kind === 'open'} onChange={() => onChange('open')} /> {t('editor.kind.open')}
      </label>
      <label>
        <input type="radio" name={name} checked={kind === 'choice'} onChange={() => onChange('choice')} /> {t('editor.kind.choice')}
      </label>
    </fieldset>
  )
}

/** clueProblems at the top of a panel. */
export function Problems({ list }: { list: ProblemCode[] }) {
  const { t } = useT()
  if (!list.length) return null
  return (
    <ul className="ce-problems" role="status" data-testid="clue-problems">
      {list.map((x) => (
        <li key={x}>{problemText(t, x)}</li>
      ))}
    </ul>
  )
}
