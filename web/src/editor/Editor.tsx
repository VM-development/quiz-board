import { useEffect, useRef, useState } from 'react'
import { gameProblems, updateSettings, type Game } from '@quiz/shared'
import { api, ApiError, apiErrorText } from '../net/api'
import { useT } from '../i18n'
import { Glass } from '../glass/Glass'
import { ClueEditor, FinalEditor } from './ClueEditor'
import { EditorGrid } from './EditorGrid'
import { GameSettingsForm } from './GameSettingsForm'
import { StructureBar } from './StructureBar'
import { useAutosave } from './useAutosave'
import './editor.css'

const roundOf = (g: Game, clueId: string) => g.rounds.findIndex((r) => r.categories.some((c) => c.clues.some((x) => x.id === clueId)))

/**
 * The board-shaped editor (spec §8). Edits a local draft of `game` that autosaves; read-only once that game has started.
 * `game` is the server's copy: for the game on the board it changes with the hub's view, for a library game it never does.
 */
export function Editor({ game, rev, started }: { game: Game; rev?: string; started: boolean }) {
  const { lang, t, tp } = useT()
  const [draft, setDraft] = useState(game)
  const [ri, setRi] = useState(0)
  const [sel, setSel] = useState<string | null>(null) // a clue id or 'final'
  const [locked, setLocked] = useState(false) // the server refused a save: the game has started and those edits are lost
  const [stale, setStale] = useState(false) // the server refused a save made from an older copy: that edit is lost
  const base = useRef(rev) // revision of the server's copy this draft started from
  const readOnly = started || locked

  const auto = useAutosave(
    draft,
    async (g: Game) => {
      try {
        base.current = await api.save(g, base.current)
        setStale(false)
      } catch (e) {
        if (e instanceof ApiError && e.status === 409 && e.error === 'locked') setLocked(true)
        if (e instanceof ApiError && e.status === 409 && e.error === 'stale') {
          // over HTTP, not from the view: a page whose live connection is dead has an old view too
          const f = await api.fresh(g.id)
          base.current = f.rev
          auto.adopt(f.game)
          setDraft(f.game)
          setStale(true)
        }
        throw e
      }
    },
    500,
  )

  useEffect(() => {
    if (!started) setLocked(false) // after "Reset board and scores"
  }, [started])
  // take the server's copy on a game switch, whenever read-only, and otherwise only with no unsaved or in-flight edits
  useEffect(() => {
    if (game === draft) return
    if (readOnly || game.id !== draft.id || !auto.dirty()) {
      if (auto.dirty()) auto.retryNow() // adopt drops the pending save: send it first (a switch saves to the old game; a start gets 409 and shows the locked banner)
      auto.adopt(game)
      setDraft(game)
      base.current = rev
      if (game.id !== draft.id) setSel(null)
    }
  }, [game, readOnly])

  const r = Math.min(ri, draft.rounds.length - 1)
  const ro = useRef(readOnly)
  ro.current = readOnly
  /** Applies `f` to the newest draft (safe after an await, e.g. a late image upload); ignored while read-only. Returning the same object is no change. */
  const update = (f: (latest: Game) => Game) => setDraft((d) => (ro.current ? d : f(d)))
  /** A whole new game, or an updater of the latest draft (the ClueEditor/FinalEditor contract). */
  const edit = (x: Game | ((latest: Game) => Game)) => update(typeof x === 'function' ? x : () => x)
  const navigate = (id: string | null) => {
    setSel(id)
    const i = id ? roundOf(draft, id) : -1
    if (i >= 0) setRi(i)
  }
  const problems = gameProblems(draft).length
  const clueOpen = sel !== null && sel !== 'final' && roundOf(draft, sel) >= 0
  const finalOpen = sel === 'final' && !!draft.final

  return (
    <div className="editor" onBlur={auto.retryNow}>
      <Glass variant="panel" as="header" className="ed-head">
        <label className="ed-title">
          <span className="sr-only">{t('editor.gameTitle')}</span>
          <input value={draft.title} disabled={readOnly} data-testid="editor-title" onChange={(e) => {
              const title = e.target.value
              update((g) => ({ ...g, title }))
            }} />
        </label>
        <Glass variant="pill" as="span" data-testid="editor-problems">
          {problems ? (
            <>
              <small className="ed-badge ed-warn">!</small> {tp('editor.problems', problems)}
            </>
          ) : (
            t('editor.noProblems')
          )}
        </Glass>
        {auto.status.state === 'error' ? (
          <span role="alert">
            <Glass variant="pill" as="button" pressable data-testid="editor-save-status" title={t('editor.saveRetryTitle')} onClick={auto.retryNow}>
              <small className="ed-badge ed-warn">!</small> {t('editor.saveError', { error: apiErrorText(auto.status.error, lang) })}
            </Glass>
          </span>
        ) : (
          <Glass variant="pill" as="span" data-testid="editor-save-status">
            {readOnly ? t('editor.readOnly') : auto.status.state === 'saving' ? t('editor.saving') : t('editor.saved')}
          </Glass>
        )}
      </Glass>
      {readOnly && (
        <Glass variant="pill" as="p" className="warn ed-banner" role="note" data-testid="editor-readonly">
          {locked ? t('editor.banner.locked') : t('editor.banner.started')}
        </Glass>
      )}
      {stale && !readOnly && (
        <Glass variant="pill" as="p" className="warn ed-banner" role="note" data-testid="editor-stale">
          {t('editor.banner.stale')}
        </Glass>
      )}
      <StructureBar key={draft.rounds[r]!.id} game={draft} ri={r} readOnly={readOnly} onChange={update} onRound={setRi} />
      <div className={clueOpen || finalOpen ? 'ed-main ed-main--panel' : 'ed-main'}>
        <EditorGrid game={draft} ri={r} sel={sel} readOnly={readOnly} onChange={edit} onRound={setRi} onSelect={navigate} />
        {clueOpen && sel && <ClueEditor game={draft} clueId={sel} readOnly={readOnly} onChange={edit} onNavigate={navigate} />}
        {finalOpen && <FinalEditor game={draft} readOnly={readOnly} onChange={edit} onClose={() => setSel(null)} />}
      </div>
      <GameSettingsForm gameId={draft.id} settings={draft.settings} readOnly={readOnly} onChange={(p) => update((g) => updateSettings(g, p))} />
    </div>
  )
}
