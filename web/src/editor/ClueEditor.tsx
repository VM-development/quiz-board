import { useEffect, useRef, useState } from 'react'
import { clueProblems, neighbour, setKind, updateClue, type ChoiceMode, type Clue, type Game } from '@quiz/shared'
import { Glass } from '../glass/Glass'
import { Btn, SideFields } from './ImageField'
import { KindSwitch, OptionsEditor, Problems } from './OptionsEditor'
import { Preview } from './Preview'

export { FinalEditor } from './FinalEditor'

const MODE_NAMES: Record<ChoiceMode, string> = { buzz: 'Buzz & choose', all: 'Everyone answers' }

function find(g: Game, id: string): { clue: Clue; category: string } | null {
  for (const r of g.rounds) for (const c of r.categories) for (const clue of c.clues) if (clue.id === id) return { clue, category: c.name }
  return null
}

/** Value field: a draft while typing, committed whenever it is a whole number ≥ 0. */
function ValueInput({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <label>
      Value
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
export function ClueEditor({ game, clueId, readOnly, onChange, onNavigate }: { game: Game; clueId: string; readOnly: boolean; onChange: (g: Game) => void; onNavigate: (clueId: string | null) => void }) {
  const [preview, setPreview] = useState(false)
  const [revealed, setRevealed] = useState(false)
  const prev = neighbour(game, clueId, -1)
  const next = neighbour(game, clueId, 1)
  const keys = useRef({ prev, next, onNavigate })
  keys.current = { prev, next, onNavigate }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return
      const to = e.key === 'ArrowUp' ? keys.current.prev : keys.current.next
      e.preventDefault()
      if (to) keys.current.onNavigate(to)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const found = find(game, clueId)
  if (!found) return null
  const { clue, category } = found
  const set = (patch: Partial<Omit<Clue, 'id'>>) => onChange(updateClue(game, clueId, patch))
  return (
    <Glass variant="panel" as="section" className="ce-panel" aria-label="Clue" data-paste data-testid="clue-editor">
      <header className="ce-head">
        <h2>
          {category || 'Category'} · {clue.value}
        </h2>
        <Btn onClick={() => onNavigate(null)}>Close</Btn>
      </header>
      <nav className="ce-row" aria-label="Clue navigation">
        <Btn disabled={!prev} title="Alt+Up" onClick={() => prev && onNavigate(prev)} data-testid="clue-prev">
          Previous
        </Btn>
        <Btn disabled={!next} title="Alt+Down" onClick={() => next && onNavigate(next)} data-testid="clue-next">
          Next
        </Btn>
        <label className="check">
          <input type="checkbox" checked={preview} onChange={(e) => setPreview(e.target.checked)} /> Preview as board
        </label>
        {preview && (
          <label className="check">
            <input type="checkbox" checked={revealed} onChange={(e) => setRevealed(e.target.checked)} /> Revealed
          </label>
        )}
      </nav>
      {preview && <Preview game={game} clueId={clueId} revealed={revealed} />}
      <fieldset className="ce-form" disabled={readOnly}>
        <Problems list={clueProblems(clue)} />
        <SideFields gameId={game.id} name="Question" side={clue.question} readOnly={readOnly} onChange={(question) => set({ question })} />
        <SideFields gameId={game.id} name="Answer" side={clue.answer} readOnly={readOnly} onChange={(answer) => set({ answer })} paste />
        <label>
          Host note
          <textarea rows={2} value={clue.hostNote ?? ''} onChange={(e) => set({ hostNote: e.target.value || undefined })} />
        </label>
        <div className="ce-row">
          <ValueInput key={clueId} value={clue.value} onChange={(value) => set({ value })} />
          <label className="check">
            <input type="checkbox" checked={!!clue.dailyDouble} onChange={(e) => set({ dailyDouble: e.target.checked || undefined })} /> Daily Double
          </label>
        </div>
        <KindSwitch kind={clue.kind} onChange={(k) => onChange(setKind(game, clueId, k))} />
        {clue.kind === 'choice' && (
          <>
            <OptionsEditor item={clue} gameId={game.id} readOnly={readOnly} onChange={set} />
            <div className="ce-row">
              <label>
                Mode
                <select value={clue.choiceMode ?? ''} onChange={(e) => set({ choiceMode: (e.target.value || undefined) as ChoiceMode | undefined })}>
                  <option value="">Inherit ({MODE_NAMES[game.settings.defaultChoiceMode]})</option>
                  <option value="buzz">{MODE_NAMES.buzz}</option>
                  <option value="all">{MODE_NAMES.all}</option>
                </select>
              </label>
              <label className="check">
                <input type="checkbox" checked={!!clue.shuffle} onChange={(e) => set({ shuffle: e.target.checked || undefined })} /> Shuffle options
              </label>
            </div>
          </>
        )}
      </fieldset>
    </Glass>
  )
}
