import { useCallback, useEffect, useRef, useState } from 'react'
import type { GameSummary, HostView } from '@quiz/shared'
import { api, ApiError } from '../../net/api'
import { Glass } from '../../glass/Glass'
import './library.css'

const API_TEXT: Record<string, string> = {
  locked: 'The game has started. Reset board and scores to edit it.',
  phase: 'Only possible in the lobby or on the podium.',
  active: 'The active game cannot be deleted.',
  invalid: 'That file or game is not valid.',
  'not-found': 'That game no longer exists.',
  'too-large': 'That file is too large.',
  type: 'That file type is not supported.',
  origin: 'Request refused: open the host page from the quiz Mac or its own address.',
  'bad-pin': 'Wrong host PIN.',
  'pin-required': 'Enter the host PIN.',
}
const msg = (e: unknown) =>
  e instanceof ApiError
    ? (API_TEXT[e.error] ?? 'Something went wrong. Please try again.') + (e.issues.length ? ' ' + e.issues.join('; ') : '')
    : 'Something went wrong. Please try again.'

export function Library({ view }: { view: HostView }) {
  const [games, setGames] = useState<GameSummary[]>([])
  const [error, setError] = useState('')
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const renameBtn = useRef<Record<string, HTMLElement | null>>({})
  const fileRef = useRef<HTMLInputElement>(null)
  const canOpen = view.state.phase === 'lobby' || view.state.phase === 'podium'

  const refresh = useCallback(() => api.games().then((r) => setGames(r.games), (e) => setError(msg(e))), [])
  useEffect(() => void refresh(), [refresh, view.game.id])

  // Runs an action, shows its error inline, refreshes the list afterwards.
  const run = async (fn: () => Promise<unknown>) => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await fn()
    } catch (e) {
      setError(msg(e))
    }
    await refresh()
    setBusy(false)
  }

  const download = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    a.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const create = () =>
    run(async () => {
      const title = window.prompt('Title for the new game?', 'New game')
      if (title === null) return
      const { id } = await api.create({ title: title.trim() || undefined })
      if (canOpen && window.confirm('Open the new game now?')) await api.open(id)
    })

  const stopRename = (id: string) => {
    setRenaming(null)
    window.setTimeout(() => renameBtn.current[id]?.focus(), 0)
  }
  const rename = (id: string, title: string) =>
    run(async () => {
      stopRename(id)
      if (!title.trim()) return
      await api.save({ ...(await api.game(id)), title: title.trim() })
    })

  return (
    <Glass variant="panel" as="section" className="lib">
      <h2>Library</h2>
      <div className="lib-actions">
        <Glass variant="button" as="button" pressable disabled={busy} data-testid="lib-new" onClick={create}>
          New game
        </Glass>
        <Glass variant="button" as="button" pressable disabled={busy} onClick={() => fileRef.current?.click()}>
          Import .quizboard.zip
        </Glass>
        <input
          ref={fileRef}
          type="file"
          accept=".zip"
          hidden
          data-testid="lib-import"
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) void run(() => api.importZip(f))
          }}
        />
        <Glass
          variant="button"
          as="button"
          pressable
          disabled={busy}
          data-testid="lib-reset"
          onClick={() =>
            window.confirm('Scores go back to 0, players stay joined, the old log is archived. Reset board and scores?') &&
            void run(api.reset)
          }
        >
          Reset board and scores
        </Glass>
      </div>
      {error && (
        <p className="warn" role="alert">
          {error}
        </p>
      )}
      <ul className="lib-list">
        {games.map((g) => {
          const why = g.active ? 'Already the active game' : !canOpen ? 'Only possible in the lobby or on the podium' : ''
          return (
            <li key={g.id} data-testid={`lib-row-${g.id}`}>
              <Glass variant="card" className="lib-row">
                {renaming?.id === g.id ? (
                  <form
                    className="lib-rename"
                    onSubmit={(e) => {
                      e.preventDefault()
                      void rename(g.id, renaming.title)
                    }}
                    onKeyDown={(e) => e.key === 'Escape' && stopRename(g.id)}
                  >
                    <input autoFocus value={renaming.title} onChange={(e) => setRenaming({ id: g.id, title: e.target.value })} aria-label="Game title" />
                    <Glass variant="button" as="button" type="submit" pressable className="lib-btn" disabled={busy}>
                      Save
                    </Glass>
                    <Glass variant="button" as="button" pressable className="lib-btn" onClick={() => stopRename(g.id)}>
                      Cancel
                    </Glass>
                  </form>
                ) : (
                  <strong>{g.title}</strong>
                )}
                <span className="lib-meta">
                  {g.rounds} {g.rounds === 1 ? 'round' : 'rounds'} · {g.clues} {g.clues === 1 ? 'clue' : 'clues'}
                  {g.problems > 0 && <b className="lib-badge"> {g.problems} problems</b>}
                  {g.active && <b className="lib-badge"> Active</b>}
                </span>
                <span className="lib-btns">
                  <Glass
                    variant="button"
                    as="button"
                    pressable
                    className="lib-btn"
                    data-testid={`lib-open-${g.id}`}
                    disabled={busy || !!why}
                    aria-describedby={why ? `why-open-${g.id}` : undefined}
                    onClick={() => window.confirm(`Open "${g.title}"? Players stay joined.`) && void run(() => api.open(g.id))}
                  >
                    Open
                  </Glass>
                  <Glass variant="button" as="button" pressable className="lib-btn" disabled={busy} data-testid={`lib-duplicate-${g.id}`} onClick={() => void run(() => api.create({ from: g.id }))}>
                    Duplicate
                  </Glass>
                  <Glass
                    variant="button"
                    as="button"
                    pressable
                    className="lib-btn"
                    disabled={busy}
                    ref={(el) => void (renameBtn.current[g.id] = el)}
                    onClick={() => setRenaming({ id: g.id, title: g.title })}
                  >
                    Rename
                  </Glass>
                  <Glass
                    variant="button"
                    as="button"
                    pressable
                    className="lib-btn"
                    disabled={busy}
                    data-testid={`lib-export-${g.id}`}
                    onClick={() =>
                      void run(async () => {
                        const { blob, filename } = await api.exportZip(g.id)
                        download(blob, filename)
                      })
                    }
                  >
                    Export
                  </Glass>
                  <Glass
                    variant="button"
                    as="button"
                    pressable
                    className="lib-btn"
                    data-testid={`lib-delete-${g.id}`}
                    disabled={busy || g.active}
                    aria-describedby={g.active ? `why-delete-${g.id}` : undefined}
                    onClick={() => window.confirm(`Move "${g.title}" to trash?`) && void run(() => api.remove(g.id))}
                  >
                    Delete
                  </Glass>
                </span>
                {(why || g.active) && (
                  <small className="lib-why">
                    {why && <span id={`why-open-${g.id}`}>Open: {why}. </span>}
                    {g.active && <span id={`why-delete-${g.id}`}>Delete: the active game cannot be deleted.</span>}
                  </small>
                )}
              </Glass>
            </li>
          )
        })}
      </ul>
    </Glass>
  )
}
