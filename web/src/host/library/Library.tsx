import { useCallback, useEffect, useRef, useState } from 'react'
import type { GameSummary, HostView } from '@quiz/shared'
import { api, ApiError } from '../../net/api'
import { Glass } from '../../glass/Glass'
import './library.css'

const msg = (e: unknown) => (e instanceof ApiError ? `${e.error}${e.issues.length ? ': ' + e.issues.join('; ') : ''}` : String(e))

export function Library({ view }: { view: HostView }) {
  const [games, setGames] = useState<GameSummary[]>([])
  const [error, setError] = useState('')
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const canOpen = view.state.phase === 'lobby' || view.state.phase === 'podium'

  const refresh = useCallback(() => api.games().then((r) => setGames(r.games), (e) => setError(msg(e))), [])
  useEffect(() => void refresh(), [refresh, view.game.id])

  // Runs an action, shows its error inline, refreshes the list afterwards.
  const run = async (fn: () => Promise<unknown>) => {
    setError('')
    try {
      await fn()
    } catch (e) {
      setError(msg(e))
    }
    void refresh()
  }

  const download = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    a.click()
    URL.revokeObjectURL(url)
  }

  const create = () =>
    run(async () => {
      const title = window.prompt('Title for the new game?', 'New game')
      if (title === null) return
      const { id } = await api.create({ title: title.trim() || undefined })
      if (canOpen && window.confirm('Open the new game now?')) await api.open(id)
    })

  const rename = (id: string, title: string) =>
    run(async () => {
      setRenaming(null)
      if (!title.trim()) return
      await api.save({ ...(await api.game(id)), title: title.trim() })
    })

  return (
    <Glass variant="panel" as="section" className="lib">
      <h2>Library</h2>
      <div className="lib-actions">
        <Glass variant="button" as="button" pressable data-testid="lib-new" onClick={create}>
          New game
        </Glass>
        <Glass variant="button" as="button" pressable onClick={() => fileRef.current?.click()}>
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
                    onSubmit={(e) => {
                      e.preventDefault()
                      void rename(g.id, renaming.title)
                    }}
                  >
                    <input autoFocus value={renaming.title} onChange={(e) => setRenaming({ id: g.id, title: e.target.value })} aria-label="Game title" />
                    <button type="submit">Save</button> <button type="button" onClick={() => setRenaming(null)}>Cancel</button>
                  </form>
                ) : (
                  <strong>{g.title}</strong>
                )}
                <span className="lib-meta">
                  {g.rounds} rounds · {g.clues} clues
                  {g.problems > 0 && <b className="lib-badge"> {g.problems} problems</b>}
                  {g.active && <b className="lib-badge"> Active</b>}
                </span>
                <span className="lib-btns">
                  <button
                    data-testid={`lib-open-${g.id}`}
                    disabled={!!why}
                    title={why}
                    onClick={() => window.confirm(`Open "${g.title}"? Players stay joined.`) && void run(() => api.open(g.id))}
                  >
                    Open
                  </button>
                  <button data-testid={`lib-duplicate-${g.id}`} onClick={() => void run(() => api.create({ from: g.id }))}>
                    Duplicate
                  </button>
                  <button onClick={() => setRenaming({ id: g.id, title: g.title })}>Rename</button>
                  <button
                    data-testid={`lib-export-${g.id}`}
                    onClick={() =>
                      void run(async () => {
                        const { blob, filename } = await api.exportZip(g.id)
                        download(blob, filename)
                      })
                    }
                  >
                    Export
                  </button>
                  <button
                    data-testid={`lib-delete-${g.id}`}
                    disabled={g.active}
                    title={g.active ? 'The active game cannot be deleted' : ''}
                    onClick={() => window.confirm(`Move "${g.title}" to trash?`) && void run(() => api.remove(g.id))}
                  >
                    Delete
                  </button>
                </span>
              </Glass>
            </li>
          )
        })}
      </ul>
    </Glass>
  )
}
