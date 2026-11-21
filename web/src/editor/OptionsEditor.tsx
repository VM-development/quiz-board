import { useId } from 'react'
import { addOption, moveOption, removeOption, type Clue, type Final, type Kind, type Option } from '@quiz/shared'
import { Btn, ImageField, withImage } from './ImageField'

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
      <legend>Options</legend>
      <ol>
        {opts.map((o, i) => {
          const letter = String.fromCharCode(65 + i)
          return (
            <li key={o.id} className="ce-option" data-paste>
              <label className="ce-correct" title="Correct option">
                <input
                  type="radio"
                  name={name}
                  checked={item.correctOptionId === o.id}
                  onChange={() => onChange({ options: opts, correctOptionId: o.id })}
                />
                <b>{letter}</b>
                <span className="sr-only">is correct</span>
              </label>
              <input aria-label={`Option ${letter}`} value={o.text} placeholder={`Option ${letter}`} onChange={(e) => setOpt(i, { ...o, text: e.target.value })} />
              <span className="ce-row">
                <Btn aria-label={`Move option ${letter} up`} disabled={i === 0} onClick={() => apply(moveOption(item, o.id, -1))}>
                  Up
                </Btn>
                <Btn aria-label={`Move option ${letter} down`} disabled={i === opts.length - 1} onClick={() => apply(moveOption(item, o.id, 1))}>
                  Down
                </Btn>
                <Btn aria-label={`Remove option ${letter}`} disabled={opts.length <= 2} onClick={() => apply(removeOption(item, o.id))}>
                  Remove
                </Btn>
              </span>
              <ImageField gameId={gameId} value={o.image} readOnly={readOnly} label={`Option ${letter} image`} onChange={(img) => setImage(o.id, img)} />
            </li>
          )
        })}
      </ol>
      <Btn disabled={opts.length >= 6} onClick={() => apply(addOption(item))}>
        Add option
      </Btn>
    </fieldset>
  )
}

/** Open / Multiple choice switch. */
export function KindSwitch({ kind, onChange }: { kind: Kind; onChange: (k: Kind) => void }) {
  const name = useId()
  return (
    <fieldset className="ce-kind">
      <legend>Type</legend>
      <label>
        <input type="radio" name={name} checked={kind === 'open'} onChange={() => onChange('open')} /> Open
      </label>
      <label>
        <input type="radio" name={name} checked={kind === 'choice'} onChange={() => onChange('choice')} /> Multiple choice
      </label>
    </fieldset>
  )
}

/** clueProblems at the top of a panel. */
export function Problems({ list }: { list: string[] }) {
  if (!list.length) return null
  return (
    <ul className="ce-problems" role="status" data-testid="clue-problems">
      {list.map((x) => (
        <li key={x}>{x}</li>
      ))}
    </ul>
  )
}
