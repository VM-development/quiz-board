import { useState, type CSSProperties, type FormEvent } from 'react'
import { scorerIds, type EventPayload, type MsgKey, type HostView, type Runtime, type State } from '@quiz/shared'
import { Glass } from '../glass/Glass'
import { useT } from '../i18n'
import { PLAYER_COLORS } from '../ui/colors'
import type { Send } from './CluePanel'

export function scorerInfo(s: State, id: string): { name: string; color: string } {
  return s.teams.find((t) => t.id === id) ?? s.players.find((p) => p.id === id) ?? { name: '?', color: '#888888' }
}

function health(rt: Runtime, id: string): { cls: string; label: MsgKey; ms?: number } {
  if (!rt.connected.includes(id)) return { cls: 'off', label: 'host.offline' }
  const ms = rt.host?.health[id]?.rttMs
  if (ms === undefined) return { cls: 'on', label: 'host.online' }
  return { cls: ms < 50 ? 'good' : ms < 150 ? 'ok' : 'bad', label: 'host.ms', ms }
}

/** Players: colour, connection, rename, reorder, merge a duplicate join, kick. Used in the lobby and during the game. */
export function PlayersTable({ state, rt, send }: { state: State; rt: Runtime; send: Send }) {
  const { t } = useT()
  const cmd = (c: EventPayload) => send({ type: 'cmd', cmd: c })
  const ids = state.players.map((p) => p.id)
  const move = (i: number, d: number) => {
    const order = [...ids]
    ;[order[i], order[i + d]] = [order[i + d]!, order[i]!]
    cmd({ type: 'playerReorder', order })
  }
  const btn = (label: string, onClick: () => void, extra?: { disabled?: boolean; className?: string; title?: string }) => (
    <Glass variant="button" as="button" pressable onClick={onClick} {...extra}>
      {label}
    </Glass>
  )
  return (
    <>
      <table className="players-table">
        <tbody>
          {state.players.map((p, i) => {
            const h = health(rt, p.id)
            return (
              <tr key={p.id}>
                <td>
                  <select
                    aria-label={t('host.colourFor', { name: p.name })}
                    className="swatch-select"
                    style={{ '--c': p.color } as CSSProperties}
                    value={p.color}
                    onChange={(e) => cmd({ type: 'playerColor', playerId: p.id, color: e.target.value })}
                  >
                    {[...new Set([p.color, ...PLAYER_COLORS])].map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="name">
                  {i + 1}. {p.name}
                </td>
                <td>
                  <span className={`dot ${h.cls}`} /> {t(h.label, { n: h.ms ?? '' })}
                </td>
                <td>
                  {btn('↑', () => move(i, -1), { disabled: i === 0, title: t('host.moveUp') })}
                  {btn('↓', () => move(i, 1), { disabled: i === ids.length - 1, title: t('host.moveDown') })}
                  {btn(t('host.rename'), () => {
                    const name = window.prompt(t('host.renamePrompt', { name: p.name }), p.name)
                    if (name && name.trim() !== p.name) cmd({ type: 'playerRename', playerId: p.id, name: name.trim() })
                  })}
                  <select
                    className="h-merge"
                    aria-label={t('host.mergeLabel', { name: p.name })}
                    value=""
                    disabled={state.players.length < 2}
                    onChange={(e) => {
                      const into = state.players.find((x) => x.id === e.target.value)
                      if (into && window.confirm(t('host.mergeConfirm', { from: p.name, into: into.name })))
                        cmd({ type: 'playerMerge', from: p.id, into: into.id })
                    }}
                  >
                    <option value="">{t('host.mergeInto')}</option>
                    {state.players
                      .filter((x) => x.id !== p.id)
                      .map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name}
                        </option>
                      ))}
                  </select>
                  {btn(
                    t('host.kick'),
                    () => {
                      if (window.confirm(t('host.kickConfirm', { name: p.name }))) cmd({ type: 'playerKick', playerId: p.id })
                    },
                    { className: 'danger' },
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {state.players.length === 0 && <p className="muted">{t('host.nobodyJoined', { url: rt.joinUrl })}</p>}
    </>
  )
}

function Adjust({ scorerId, send, done }: { scorerId: string; send: Send; done: () => void }) {
  const { t } = useT()
  const [delta, setDelta] = useState('')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const n = Number(delta)
    if (Number.isInteger(n) && n !== 0) send({ type: 'cmd', cmd: { type: 'adjust', scorerId, delta: n } })
    done()
  }
  return (
    <form className="h-adjust" onSubmit={submit}>
      <input type="number" step={1} value={delta} onChange={(e) => setDelta(e.target.value)} placeholder={t('host.adjustPlaceholder')} aria-label={t('host.adjustLabel')} autoFocus />
      <Glass variant="button" as="button" type="submit" pressable>
        {t('host.apply')}
      </Glass>
      <Glass variant="button" as="button" pressable onClick={done}>
        {t('host.cancel')}
      </Glass>
    </form>
  )
}

/** Scores per scorer; click one to adjust it. The player controls sit below. */
export function ScoresPanel({ view, runtime, send }: { view: HostView; runtime: Runtime; send: Send }) {
  const { t } = useT()
  const { game, state, scores } = view
  const [editing, setEditing] = useState<string | null>(null)
  return (
    <Glass variant="panel" as="section" className="h-scores" aria-label={t('host.scores')}>
      <h2>{t('host.scores')}</h2>
      <ul className="h-score-list">
        {scorerIds(game, state).map((id) => {
          const s = scorerInfo(state, id)
          return (
            <li key={id}>
              <Glass variant="pill" as="button" pressable tint={s.color} className="h-score" onClick={() => setEditing(editing === id ? null : id)} title={t('host.adjustScore')}>
                <span>{s.name}</span>
                <b data-testid={`score-${id}`}>{scores[id] ?? 0}</b>
              </Glass>
              {editing === id && <Adjust scorerId={id} send={send} done={() => setEditing(null)} />}
            </li>
          )
        })}
      </ul>
      <details className="h-players">
        <summary>{t('host.playersCount', { count: state.players.length })}</summary>
        <PlayersTable state={state} rt={runtime} send={send} />
      </details>
    </Glass>
  )
}
