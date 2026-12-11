import { useCallback, useEffect, useRef, useState } from 'react'
import type { GameSummary, HostView } from '@quiz/shared'
import { api, apiErrorText } from '../../net/api'
import { Glass } from '../../glass/Glass'
import { useT } from '../../i18n'
import './library.css'

export function Library({ view, onEdit }: { view: HostView; onEdit: (id: string) => void }) {
  const { lang, t, tp } = useT()
  const [games, setGames] = useState<GameSummary[]>([])
  const [error, setError] = useState('')
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const renameBtn = useRef<Record<string, HTMLElement | null>>({})
  const fileRef = useRef<HTMLInputElement>(null)
  const canOpen = view.state.phase === 'lobby' || view.state.phase === 'podium'

  const refresh = useCallback(() => api.games().then((r) => setGames(r.games), (e) => setError(apiErrorText(e, lang))), [lang])
  useEffect(() => void refresh(), [refresh, view.game.id])

  // Runs an action, shows its error inline, refreshes the list afterwards.
  const run = async (fn: () => Promise<unknown>) => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await fn()
    } catch (e) {
      setError(apiErrorText(e, lang))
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
      const title = window.prompt(t('library.newPrompt'), t('library.newDefault'))
      if (title === null) return
      const { id } = await api.create({ title: title.trim() || undefined })
      if (canOpen && window.confirm(t('library.openNewConfirm'))) await api.open(id)
    })

  const stopRename = (id: string) => {
    setRenaming(null)
    window.setTimeout(() => renameBtn.current[id]?.focus(), 0)
  }
  const rename = (id: string, title: string) =>
    run(async () => {
      stopRename(id)
      if (!title.trim()) return
      const f = await api.fresh(id)
      await api.save({ ...f.game, title: title.trim() }, f.rev)
    })

  return (
    <Glass variant="panel" as="section" className="lib">
      <h2>{t('library.title')}</h2>
      <div className="lib-actions">
        <Glass variant="button" as="button" pressable disabled={busy} data-testid="lib-new" onClick={create}>
          {t('library.new')}
        </Glass>
        <Glass variant="button" as="button" pressable disabled={busy} onClick={() => fileRef.current?.click()}>
          {t('library.import')}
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
            window.confirm(t('library.resetConfirm')) &&
            void run(api.reset)
          }
        >
          {t('library.reset')}
        </Glass>
      </div>
      {error && (
        <p className="warn" role="alert">
          {error}
        </p>
      )}
      <ul className="lib-list">
        {games.map((g) => {
          const why = g.active ? t('library.whyActive') : !canOpen ? t('library.whyPhase') : ''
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
                    <input autoFocus value={renaming.title} onChange={(e) => setRenaming({ id: g.id, title: e.target.value })} aria-label={t('library.gameTitle')} />
                    <Glass variant="button" as="button" type="submit" pressable className="lib-btn" disabled={busy}>
                      {t('library.save')}
                    </Glass>
                    <Glass variant="button" as="button" pressable className="lib-btn" onClick={() => stopRename(g.id)}>
                      {t('library.cancel')}
                    </Glass>
                  </form>
                ) : (
                  <strong>{g.title}</strong>
                )}
                <span className="lib-meta">
                  {tp('library.rounds', g.rounds)} · {tp('library.clues', g.clues)}
                  {g.problems > 0 && <b className="lib-badge"> {tp('library.problems', g.problems)}</b>}
                  {g.active && <b className="lib-badge"> {t('library.active')}</b>}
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
                    onClick={() => window.confirm(t('library.openConfirm', { title: g.title })) && void run(() => api.open(g.id))}
                  >
                    {t('library.open')}
                  </Glass>
                  <Glass variant="button" as="button" pressable className="lib-btn" disabled={busy} data-testid={`lib-edit-${g.id}`} onClick={() => onEdit(g.id)}>
                    {t('library.edit')}
                  </Glass>
                  <Glass variant="button" as="button" pressable className="lib-btn" disabled={busy} data-testid={`lib-duplicate-${g.id}`} onClick={() => void run(() => api.create({ from: g.id, title: t('library.copyTitle', { title: g.title }) }))}>
                    {t('library.duplicate')}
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
                    {t('library.rename')}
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
                    {t('library.export')}
                  </Glass>
                  <Glass
                    variant="button"
                    as="button"
                    pressable
                    className="lib-btn"
                    data-testid={`lib-delete-${g.id}`}
                    disabled={busy || g.active}
                    aria-describedby={g.active ? `why-delete-${g.id}` : undefined}
                    onClick={() => window.confirm(t('library.deleteConfirm', { title: g.title })) && void run(() => api.remove(g.id))}
                  >
                    {t('library.delete')}
                  </Glass>
                </span>
                {(why || g.active) && (
                  <small className="lib-why">
                    {why && <span id={`why-open-${g.id}`}>{t('library.whyOpen', { why })} </span>}
                    {g.active && <span id={`why-delete-${g.id}`}>{t('library.whyDelete')}</span>}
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
