import { useState, type FormEvent } from 'react'
import { newId, type State } from '@quiz/shared'
import { Glass } from '../glass/Glass'
import { PLAYER_COLORS } from '../ui/colors'
import type { Send } from './CluePanel'

/** Team mode (spec §7): the host creates teams and assigns players; the team holds the score. */
export function TeamsPanel({ state, send }: { state: State; send: Send }) {
  const [name, setName] = useState('')
  const [color, setColor] = useState<string>(PLAYER_COLORS[state.teams.length % PLAYER_COLORS.length]!)
  const create = (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    send({ type: 'cmd', cmd: { type: 'teamCreate', team: { id: newId(), name: name.trim(), color } } })
    setName('')
    setColor(PLAYER_COLORS[(state.teams.length + 1) % PLAYER_COLORS.length]!)
  }
  return (
    <Glass variant="panel" as="section" className="h-teams" aria-label="Teams">
      <h2>Teams</h2>
      <form className="h-team-form" onSubmit={create}>
        <input value={name} maxLength={64} onChange={(e) => setName(e.target.value)} placeholder="Team name" aria-label="Team name" />
        <fieldset className="swatches">
          <legend>Colour</legend>
          {PLAYER_COLORS.map((c) => (
            <Glass key={c} variant="button" as="button" pressable className="swatch" tint={c} aria-pressed={c === color} aria-label={c} onClick={() => setColor(c)} />
          ))}
        </fieldset>
        <Glass variant="button" as="button" type="submit" pressable disabled={!name.trim()}>
          Add team
        </Glass>
      </form>
      {state.teams.length > 0 && (
        <table className="players-table">
          <tbody>
            {state.players.map((p) => (
              <tr key={p.id}>
                <td className="name">{p.name}</td>
                <td>
                  <select
                    aria-label={`Team for ${p.name}`}
                    value={p.teamId ?? ''}
                    onChange={(e) => send({ type: 'cmd', cmd: { type: 'teamAssign', playerId: p.id, teamId: e.target.value || null } })}
                  >
                    <option value="">No team</option>
                    {state.teams.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Glass>
  )
}
