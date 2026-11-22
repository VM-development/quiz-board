import { useState, type CSSProperties } from 'react'
import { guard, type EventPayload, type HostView } from '@quiz/shared'
import { Glass } from '../glass/Glass'
import { useT } from '../i18n'
import { Act, type Send } from './CluePanel'

/** Mini grid of the active round (click to open; a Daily Double first asks who plays it), round switcher, final, podium, undo. */
export function HostGrid({ view, send, testIds = true }: { view: HostView; send: Send; testIds?: boolean }) {
  const { t } = useT()
  const { game, state } = view
  const [ask, setAsk] = useState<string | null>(null) // Daily Double tile waiting for a player
  const round = game.rounds[state.roundIndex]
  const cmd = (c: EventPayload) => send({ type: 'cmd', cmd: c })
  const open = (clueId: string) => {
    const err = guard(game, state, { type: 'open', clueId }, 'host')
    if (err === 'dd-player') setAsk(clueId)
    else if (!err) cmd({ type: 'open', clueId })
  }
  const rows = Math.max(0, ...(round?.categories.map((c) => c.clues.length) ?? []))
  const askClue = ask ? round?.categories.flatMap((c) => c.clues.map((x) => ({ cat: c.name, ...x }))).find((x) => x.id === ask) : undefined

  return (
    <Glass variant="panel" as="section" className="h-grid-panel" aria-label={t('host.board')}>
      {game.rounds.length > 1 && (
        <div className="h-rounds" role="group" aria-label={t('host.round')}>
          {game.rounds.map((r, i) => (
            <Glass
              key={r.id}
              variant="button"
              as="button"
              pressable
              aria-pressed={i === state.roundIndex}
              className="h-round"
              onClick={() => cmd({ type: 'roundSet', index: i })}
            >
              {r.name}
            </Glass>
          ))}
        </div>
      )}
      {round && (
        <div className="h-grid" style={{ '--cols': round.categories.length, '--rows': rows } as CSSProperties}>
          {round.categories.map((c) => (
            <Glass key={c.id} variant="tile" className="h-cat">
              {c.name}
            </Glass>
          ))}
          {Array.from({ length: rows }, (_, r) =>
            round.categories.map((c) => {
              const x = c.clues[r]
              if (!x) return <span key={`${c.id}-${r}`} />
              const played = state.played.includes(x.id)
              const err = guard(game, state, { type: 'open', clueId: x.id }, 'host')
              const disabled = !!err && err !== 'dd-player' // a Daily Double only lacks its player here
              return (
                <div key={x.id} data-testid={testIds ? `tile-${x.id}` : undefined} className="h-tile-wrap">
                  <Glass
                    variant="tile"
                    as="button"
                    pressable
                    className="h-tile"
                    data-played={played ? '' : undefined}
                    data-current={state.current?.clueId === x.id ? '' : undefined}
                    data-testid={`host-open-${x.id}`}
                    aria-label={`${c.name} ${x.value}${x.dailyDouble ? `, ${t('host.dd')}` : ''}${played ? `, ${t('host.played')}` : ''}`}
                    disabled={disabled}
                    onClick={() => open(x.id)}
                  >
                    {played ? null : (
                      <>
                        {x.value}
                        {x.dailyDouble && <small className="h-dd-mark">{t('host.ddMark')}</small>}
                      </>
                    )}
                  </Glass>
                </div>
              )
            }),
          )}
        </div>
      )}
      {askClue && state.phase === 'board' && (
        <div className="h-ask">
          <p>
            {t('host.ddWho', { category: askClue.cat, value: askClue.value })}
          </p>
          <div className="h-row-acts">
            {state.players.map((p) => (
              <Glass
                key={p.id}
                variant="button"
                as="button"
                pressable
                tint={p.color}
                data-testid={`dd-player-${p.id}`}
                onClick={() => {
                  cmd({ type: 'open', clueId: askClue.id, ddPlayerId: p.id })
                  setAsk(null)
                }}
              >
                {p.name}
              </Glass>
            ))}
            <Glass variant="button" as="button" pressable onClick={() => setAsk(null)}>
              {t('host.cancel')}
            </Glass>
          </div>
        </div>
      )}
      <div className="h-actions">
        {game.final && (
          <Act view={view} send={send} cmd={{ type: 'finalStart' }} testId="host-action-final-start">
            {t('host.finalRound')}
          </Act>
        )}
        {state.phase === 'board' && (
          <Act view={view} send={send} cmd={{ type: 'showPodium' }} testId="host-action-podium">
            {t('host.podium')}
          </Act>
        )}
        {!state.current && (
          <Act view={view} send={send} cmd={{ type: 'undo', targetSeq: 1 }} testId="host-action-undo">
            {t('host.undo')} <kbd>Z</kbd>
          </Act>
        )}
      </div>
    </Glass>
  )
}
