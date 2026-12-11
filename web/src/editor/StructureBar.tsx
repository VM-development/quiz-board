import { useRef, useState } from 'react'
import { addCategory, addCsvRound, addRound, addRow, applyLadder, csvToRound, type CsvError, removeRound, removeRow, renameRound, roundToCsv, type Clue, type Game } from '@quiz/shared'
import { Glass } from '../glass/Glass'
import { useT } from '../i18n'
import { Num } from './GameSettingsForm'
import { csvErrorText } from './text'

/** True when any of these clues has something typed in: removing them then asks first. */
export const hasContent = (clues: Clue[]) => clues.some((c) => c.question.text.trim() || c.answer.text.trim() || c.question.image || c.answer.image)

/** Round name, add/remove round and row, add category, value ladder, CSV round import/export (spec §8, §11.4). */
export function StructureBar({ game, ri, readOnly, onChange, onRound }: { game: Game; ri: number; readOnly: boolean; onChange: (f: (g: Game) => Game) => void; onRound: (ri: number) => void }) {
  const { t } = useT()
  const round = game.rounds[ri]!
  const first = round.categories[0]?.clues ?? []
  const [start, setStart] = useState(first[0]?.value ?? 100)
  const [step, setStep] = useState(first.length > 1 ? first[1]!.value - first[0]!.value : 100)
  const [csvErrors, setCsvErrors] = useState<CsvError[]>([])
  const file = useRef<HTMLInputElement>(null)

  const delRound = () => {
    if (hasContent(round.categories.flatMap((c) => c.clues)) && !confirm(t('editor.confirmRound', { name: round.name }))) return
    onChange((g) => removeRound(g, ri))
    onRound(Math.max(0, ri - 1))
  }
  const delRow = () => {
    if (hasContent(round.categories.map((c) => c.clues.at(-1)!).filter(Boolean)) && !confirm(t('editor.confirmRow'))) return
    onChange((g) => removeRow(g, ri))
  }
  const importCsv = async (f: File) => {
    const text = await f.text()
    const { round: r, errors } = csvToRound(text, f.name.replace(/\.csv$/i, ''))
    setCsvErrors(errors)
    if (!r) return
    onChange((g) => addCsvRound(g, r)) // the newest draft, not the one from before the await
    onRound(game.rounds.length)
  }
  const exportCsv = () => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([roundToCsv(round)], { type: 'text/csv' }))
    a.download = `${game.title}-${round.name}.csv`
    a.click()
    window.setTimeout(() => URL.revokeObjectURL(a.href), 1000) // the download must start first
  }

  return (
    <Glass variant="panel" as="section" className="ed-structure" aria-label={t('editor.structure')}>
      <fieldset disabled={readOnly} className="ed-row">
        <label className="ed-field ed-grow">
          {t('editor.roundName')}
          <input value={round.name} onChange={(e) => {
              const name = e.target.value
              onChange((g) => renameRound(g, ri, name))
            }} data-testid="editor-round-name" />
        </label>
        <Glass variant="button" as="button" pressable disabled={readOnly} data-testid="editor-add-round" onClick={() => {
          onChange(addRound)
          onRound(game.rounds.length)
        }}>
          {t('editor.addRound')}
        </Glass>
        <Glass variant="button" as="button" pressable level="danger" disabled={readOnly || game.rounds.length < 2} onClick={delRound}>
          {t('editor.removeRound')}
        </Glass>
        <Glass variant="button" as="button" pressable disabled={readOnly} data-testid="editor-add-category" onClick={() => onChange((g) => addCategory(g, ri))}>
          {t('editor.addCategory')}
        </Glass>
        <Glass variant="button" as="button" pressable disabled={readOnly} data-testid="editor-add-row" onClick={() => onChange((g) => addRow(g, ri))}>
          {t('editor.addRow')}
        </Glass>
        <Glass variant="button" as="button" pressable level="danger" disabled={readOnly || first.length < 2} onClick={delRow}>
          {t('editor.removeRow')}
        </Glass>
      </fieldset>
      <div className="ed-row">
        <form
          aria-label={t('editor.ladder')}
          onSubmit={(e) => {
            e.preventDefault()
            onChange((g) => applyLadder(g, ri, start, step))
          }}
        >
          <fieldset disabled={readOnly} className="ed-row">
            <label className="ed-field ed-num">
              {t('editor.ladderStart')}
              <Num value={start} min={0} onChange={setStart} data-testid="editor-ladder-start" />
            </label>
            <label className="ed-field ed-num">
              {t('editor.ladderStep')}
              <Num value={step} min={0} onChange={setStep} data-testid="editor-ladder-step" />
            </label>
            <Glass variant="button" as="button" type="submit" pressable data-testid="editor-ladder-apply">
              {t('editor.ladderApply')}
            </Glass>
          </fieldset>
        </form>
        <span className="ed-spacer" />
        <input
          ref={file}
          type="file"
          accept=".csv,text/csv"
          hidden
          data-testid="editor-csv-input"
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = '' // the same file can be picked again after fixing it
            if (f) void importCsv(f)
          }}
        />
        <Glass variant="button" as="button" pressable disabled={readOnly} onClick={() => file.current?.click()}>
          {t('editor.importCsv')}
        </Glass>
        <Glass variant="button" as="button" pressable onClick={exportCsv}>
          {t('editor.exportCsv')}
        </Glass>
      </div>
      {csvErrors.length > 0 && (
        <div className="ed-csv-errors" role="alert" data-testid="editor-csv-errors">
          <p>{t('editor.csv.failed')}</p>
          <ul>
            {csvErrors.map((e, i) => (
              <li key={i}>{csvErrorText(t, e)}</li>
            ))}
          </ul>
        </div>
      )}
    </Glass>
  )
}
