import { useState, type CSSProperties, type FormEvent } from 'react'
import { scorerIds, type EventPayload, type HostView, type Runtime, type State } from '@quiz/shared'
import { Glass } from '../glass/Glass'
import { PLAYER_COLORS } from '../ui/colors'
import type { Send } from './CluePanel'

export function scorerInfo(s: State, id: string): { name: string; color: string } {
  return s.teams.find((t) => t.id === id) ?? s.players.find((p) => p.id === id) ?? { name: '?', color: '#888888' }
}

function health(rt: Runtime, id: string): { cls: string; label: string } {
  if (!rt.connected.includes(id)) return { cls: 'off', label: 'offline' }
  const ms = rt.host?.health[id]?.rttMs
  if (ms === undefined) return { cls: 'on', label: 'online' }
  return { cls: ms < 50 ? 'good' : ms < 150 ? 'ok' : 'bad', label: `${ms} ms` }
}

/** Players: colour, connection, rename, reorder, merge a duplicate join, kick. Used in the lobby and during the game. */
export function PlayersTable({ state, rt, send }: { state: State; rt: Runtime; send: Send }) {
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
                    aria-label={`Colour for ${p.name}`}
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
                  <span className={`dot ${h.cls}`} /> {h.label}
                </td>
                <td>
                  {btn('↑', () => move(i, -1), { disabled: i === 0, title: 'Move up' })}
                  {btn('↓', () => move(i, 1), { disabled: i === ids.length - 1, title: 'Move down' })}
                  {btn('Rename', () => {
                    const name = window.prompt(`Rename ${p.name}`, p.name)
                    if (name && name.trim() !== p.name) cmd({ type: 'playerRename', playerId: p.id, name: name.trim() })
                  })}
                  <select
                    className="h-merge"
                    aria-label={`Merge ${p.name} into another player`}
                    value=""
                    disabled={state.players.length < 2}
                    onChange={(e) => {
                      const into = state.players.find((x) => x.id === e.target.value)
                      if (into && window.confirm(`Merge ${p.name} into ${into.name}? ${p.name}'s points and phone move to ${into.name}.`))
                        cmd({ type: 'playerMerge', from: p.id, into: into.id })
                    }}
                  >
                    <option value="">Merge into…</option>
                    {state.players
                      .filter((x) => x.id !== p.id)
                      .map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name}
                        </option>
                      ))}
                  </select>
                  {btn(
                    'Kick',
                    () => {
                      if (window.confirm(`Remove ${p.name} from the game?`)) cmd({ type: 'playerKick', playerId: p.id })
                    },
                    { className: 'danger' },
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {state.players.length === 0 && <p className="muted">Nobody has joined yet. Phones join at {rt.joinUrl}</p>}
    </>
  )
}

function Adjust({ scorerId, send, done }: { scorerId: string; send: Send; done: () => void }) {
  const [delta, setDelta] = useState('')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const n = Number(delta)
    if (Number.isInteger(n) && n !== 0) send({ type: 'cmd', cmd: { type: 'adjust', scorerId, delta: n } })
    done()
  }
  return (
    <form className="h-adjust" onSubmit={submit}>
      <input type="number" step={1} value={delta} onChange={(e) => setDelta(e.target.value)} placeholder="+100 or -100" aria-label="Points to add" autoFocus />
      <Glass variant="button" as="button" type="submit" pressable>
        Apply
      </Glass>
      <Glass variant="button" as="button" pressable onClick={done}>
        Cancel
      </Glass>
    </form>
  )
}

/** Scores per scorer; click one to adjust it. The player controls sit below. */
export function ScoresPanel({ view, runtime, send }: { view: HostView; runtime: Runtime; send: Send }) {
  const { game, state, scores } = view
  const [editing, setEditing] = useState<string | null>(null)
  return (
    <Glass variant="panel" as="section" className="h-scores" aria-label="Scores">
      <h2>Scores</h2>
      <ul className="h-score-list">
        {scorerIds(game, state).map((id) => {
          const s = scorerInfo(state, id)
          return (
            <li key={id}>
              <Glass variant="pill" as="button" pressable tint={s.color} className="h-score" onClick={() => setEditing(editing === id ? null : id)} title="Adjust score">
                <span>{s.name}</span>
                <b data-testid={`score-${id}`}>{scores[id] ?? 0}</b>
              </Glass>
              {editing === id && <Adjust scorerId={id} send={send} done={() => setEditing(null)} />}
            </li>
          )
        })}
      </ul>
      <details className="h-players">
        <summary>Players ({state.players.length})</summary>
        <PlayersTable state={state} rt={runtime} send={send} />
      </details>
    </Glass>
  )
}
