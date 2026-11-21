import { useEffect, useState } from 'react'
import { gameProblems, updateSettings, type Game, type HostView } from '@quiz/shared'
import { api, ApiError } from '../net/api'
import { Glass } from '../glass/Glass'
import { ClueEditor, FinalEditor } from './ClueEditor'
import { EditorGrid } from './EditorGrid'
import { GameSettingsForm } from './GameSettingsForm'
import { StructureBar } from './StructureBar'
import { useAutosave, type SaveStatus } from './useAutosave'
import './editor.css'

const statusText = (s: SaveStatus) =>
  s.state === 'error' ? `Couldn't save: ${s.error instanceof Error ? s.error.message : String(s.error)}` : s.state === 'saving' ? 'Saving…' : 'Saved'

const roundOf = (g: Game, clueId: string) => g.rounds.findIndex((r) => r.categories.some((c) => c.clues.some((x) => x.id === clueId)))

/** The board-shaped editor of the active game (spec §8). Edits a local draft that autosaves; read-only once the game has started. */
export function Editor({ view }: { view: HostView }) {
  const [draft, setDraft] = useState(view.game)
  const [ri, setRi] = useState(0)
  const [sel, setSel] = useState<string | null>(null) // a clue id or 'final'
  const [locked, setLocked] = useState(false) // the server refused a save: the game has started
  const phase = view.state.phase
  const readOnly = phase !== 'lobby' || locked

  const auto = useAutosave(
    draft,
    async (g: Game) => {
      try {
        await api.save(g)
      } catch (e) {
        if (e instanceof ApiError && e.status === 409 && e.error === 'locked') setLocked(true)
        throw e
      }
    },
    500,
  )

  useEffect(() => setLocked(false), [phase])
  // take the server's copy on mount, on a game switch, whenever read-only, and otherwise only with no unsaved edits
  useEffect(() => {
    if (view.game === draft) return
    if (readOnly || view.game.id !== draft.id || !auto.dirty()) {
      auto.adopt(view.game)
      setDraft(view.game)
      if (view.game.id !== draft.id) setSel(null)
    }
  }, [view.game, readOnly])

  const r = Math.min(ri, draft.rounds.length - 1)
  const edit = (g: Game) => {
    if (!readOnly && g !== draft) setDraft(g)
  }
  const navigate = (id: string | null) => {
    setSel(id)
    const i = id ? roundOf(draft, id) : -1
    if (i >= 0) setRi(i)
  }
  const problems = gameProblems(draft).reduce((n, p) => n + p.problems.length, 0)
  const clueOpen = sel !== null && sel !== 'final' && roundOf(draft, sel) >= 0
  const finalOpen = sel === 'final' && !!draft.final

  return (
    <div className="editor">
      <Glass variant="panel" as="header" className="ed-head">
        <label className="ed-title">
          <span className="sr-only">Game title</span>
          <input value={draft.title} disabled={readOnly} data-testid="editor-title" onChange={(e) => edit({ ...draft, title: e.target.value })} />
        </label>
        <Glass variant="pill" as="span" className={problems ? 'ed-warn-pill' : undefined} data-testid="editor-problems">
          {problems ? `${problems} problem${problems === 1 ? '' : 's'} to fix` : 'No problems'}
        </Glass>
        <Glass variant="pill" as="span" role="status" className={auto.status.state === 'error' ? 'ed-warn-pill' : undefined} data-testid="editor-save-status">
          {readOnly && auto.status.state !== 'error' ? 'Read-only' : statusText(auto.status)}
        </Glass>
      </Glass>
      {readOnly && (
        <Glass variant="pill" as="p" className="warn ed-banner" role="note" data-testid="editor-readonly">
          The game has started. Reset the board and scores to edit.
        </Glass>
      )}
      <StructureBar key={draft.rounds[r]!.id} game={draft} ri={r} readOnly={readOnly} onChange={edit} onRound={setRi} />
      <div className={clueOpen || finalOpen ? 'ed-main ed-main--panel' : 'ed-main'}>
        <EditorGrid game={draft} ri={r} sel={sel} readOnly={readOnly} onChange={edit} onRound={setRi} onSelect={navigate} />
        {clueOpen && sel && <ClueEditor game={draft} clueId={sel} readOnly={readOnly} onChange={edit} onNavigate={navigate} />}
        {finalOpen && <FinalEditor game={draft} readOnly={readOnly} onChange={edit} onClose={() => setSel(null)} />}
      </div>
      <GameSettingsForm settings={draft.settings} readOnly={readOnly} onChange={(p) => edit(updateSettings(draft, p))} />
    </div>
  )
}
