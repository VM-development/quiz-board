import { useEffect, useRef, useState } from 'react'
import { clueProblems, neighbour, setKind, updateClue, type ChoiceMode, type Clue, type Game } from '@quiz/shared'
import { Glass } from '../glass/Glass'
import { Btn, SideFields, withImage } from './ImageField'
import { KindSwitch, OptionsEditor, Problems } from './OptionsEditor'
import { Preview } from './Preview'
import { useT } from '../i18n'

export { FinalEditor } from './FinalEditor'

/** The editors' onChange: a new game, or an updater applied to the latest game (late async results such as uploads). */
export type GameChange = (g: Game | ((latest: Game) => Game)) => void

function find(g: Game, id: string): { clue: Clue; category: string } | null {
  for (const r of g.rounds) for (const c of r.categories) for (const clue of c.clues) if (clue.id === id) return { clue, category: c.name }
  return null
}

/** Value field: a draft while typing, committed whenever it is a whole number ≥ 0. */
function ValueInput({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const { t } = useT()
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <label>
      {t('editor.value')}
      <input
        type="number"
        min={0}
        step={1}
        inputMode="numeric"
        value={draft ?? value}
        onChange={(e) => {
          setDraft(e.target.value)
          const n = Number(e.target.value)
          if (e.target.value !== '' && Number.isInteger(n) && n >= 0) onChange(n)
        }}
        onBlur={() => setDraft(null)}
      />
    </label>
  )
}

/** The clue side panel (spec §8). Alt+ArrowUp/Down move to the previous/next clue. */
export function ClueEditor({ game, clueId, readOnly, onChange, onNavigate }: { game: Game; clueId: string; readOnly: boolean; onChange: GameChange; onNavigate: (clueId: string | null) => void }) {
  const { t } = useT()
  const [preview, setPreview] = useState(false)
  const [revealed, setRevealed] = useState(false)
  const prev = neighbour(game, clueId, -1)
  const next = neighbour(game, clueId, 1)
  const keys = useRef({ prev, next, onNavigate })
  keys.current = { prev, next, onNavigate }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'TEXTAREA' || tag === 'SELECT') return // their own Alt+arrow behaviour
      const to = e.key === 'ArrowUp' ? keys.current.prev : keys.current.next
      if (!to) return
      e.preventDefault()
      keys.current.onNavigate(to)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const found = find(game, clueId)
  if (!found) return null
  const { clue, category } = found
  const set = (patch: Partial<Omit<Clue, 'id'>>) => onChange(updateClue(game, clueId, patch))
  // async results (image uploads): patch the latest game; this render's clueId is the one the upload started on
  const setLatest = (f: (c: Clue) => Partial<Omit<Clue, 'id'>> | null) =>
    onChange((latest) => {
      if (latest.id !== game.id) return latest // another game is open now: its clue ids may be the same (duplicates)
      const c = find(latest, clueId)?.clue
      const patch = c && f(c)
      return patch ? updateClue(latest, clueId, patch) : latest
    })
  return (
    <Glass variant="panel" as="section" className="ce-panel" aria-label={t('editor.clue')} data-paste data-testid="clue-editor">
      <header className="ce-head">
        <h2>
          {category || t('editor.noCategory')} · {clue.value}
        </h2>
        <Btn onClick={() => onNavigate(null)}>{t('editor.close')}</Btn>
      </header>
      <nav className="ce-row ce-nav" aria-label={t('editor.clueNav')}>
        <Btn disabled={!prev} title="Alt+Up" onClick={() => prev && onNavigate(prev)} data-testid="clue-prev">
          {t('editor.prev')}
        </Btn>
        <Btn disabled={!next} title="Alt+Down" onClick={() => next && onNavigate(next)} data-testid="clue-next">
          {t('editor.next')}
        </Btn>
        <label className="check">
          <input type="checkbox" checked={preview} onChange={(e) => setPreview(e.target.checked)} /> {t('editor.preview')}
        </label>
        {preview && (
          <label className="check">
            <input type="checkbox" checked={revealed} onChange={(e) => setRevealed(e.target.checked)} /> {t('editor.revealed')}
          </label>
        )}
      </nav>
      {preview && <Preview game={game} clueId={clueId} revealed={revealed} />}
      <fieldset key={clueId} className="ce-form" disabled={readOnly}>
        <Problems list={clueProblems(clue)} />
        <SideFields
          gameId={game.id}
          kind="question"
          side={clue.question}
          readOnly={readOnly}
          onText={(text) => set({ question: { ...clue.question, text } })}
          onImage={(img) => setLatest((c) => ({ question: withImage(c.question, img) }))}
        />
        <SideFields
          gameId={game.id}
          kind="answer"
          side={clue.answer}
          readOnly={readOnly}
          onText={(text) => set({ answer: { ...clue.answer, text } })}
          onImage={(img) => setLatest((c) => ({ answer: withImage(c.answer, img) }))}
          paste
        />
        <label>
          {t('editor.hostNote')}
          <textarea rows={2} value={clue.hostNote ?? ''} onChange={(e) => set({ hostNote: e.target.value || undefined })} />
        </label>
        <div className="ce-row">
          <ValueInput key={clueId} value={clue.value} onChange={(value) => set({ value })} />
          <label className="check">
            <input type="checkbox" checked={!!clue.dailyDouble} onChange={(e) => set({ dailyDouble: e.target.checked || undefined })} /> {t('editor.dailyDouble')}
          </label>
        </div>
        <KindSwitch kind={clue.kind} onChange={(k) => onChange(setKind(game, clueId, k))} />
        {clue.kind === 'choice' && (
          <>
            <OptionsEditor item={clue} gameId={game.id} readOnly={readOnly} onChange={set} onLatest={(f) => setLatest((c) => f(c))} />
            <div className="ce-row">
              <label>
                {t('editor.mode')}
                <select value={clue.choiceMode ?? ''} onChange={(e) => set({ choiceMode: (e.target.value || undefined) as ChoiceMode | undefined })}>
                  <option value="">{t('editor.mode.inherit', { mode: t(`editor.mode.${game.settings.defaultChoiceMode}`) })}</option>
                  <option value="buzz">{t('editor.mode.buzz')}</option>
                  <option value="all">{t('editor.mode.all')}</option>
                </select>
              </label>
              <label className="check">
                <input type="checkbox" checked={!!clue.shuffle} onChange={(e) => set({ shuffle: e.target.checked || undefined })} /> {t('editor.shuffle')}
              </label>
            </div>
          </>
        )}
      </fieldset>
    </Glass>
  )
}
