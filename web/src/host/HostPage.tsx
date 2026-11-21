import { useEffect, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import { PALETTES, type EventPayload, type Runtime } from '@quiz/shared'
import { useServer } from '../net/useServer'
import { PLAYER_COLORS } from '../ui/colors'
import { errorText } from '../ui/errors'
import { Glass } from '../glass/Glass'
import { GlassShell } from '../glass/GlassProvider'
import { readPin, savePin } from './pin'
import { BuzzerTest } from './BuzzerTest'
import { SettingsForm } from './SettingsForm'

function health(rt: Runtime, id: string): { cls: string; label: string } {
  if (!rt.connected.includes(id)) return { cls: 'off', label: 'offline' }
  const ms = rt.host?.health[id]?.rttMs
  if (ms === undefined) return { cls: 'on', label: 'online' }
  return { cls: ms < 50 ? 'good' : ms < 150 ? 'ok' : 'bad', label: `${ms} ms` }
}

function PinForm({ wrong, onPin }: { wrong: boolean; onPin: (pin: string) => void }) {
  const [pin, setPin] = useState('')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (pin) onPin(pin)
  }
  return (
    <main className="center">
      <Glass variant="panel" as="form" onSubmit={submit} className="pin">
        <h1>Host PIN</h1>
        <input value={pin} inputMode="numeric" onChange={(e) => setPin(e.target.value)} autoFocus />
        {wrong && <p className="warn">{errorText('bad-pin')}</p>}
        <Glass variant="button" as="button" type="submit" pressable>
          Open host screen
        </Glass>
      </Glass>
    </main>
  )
}

export function HostPage() {
  const [pin, setPin] = useState(readPin)
  const s = useServer('host', { pin })
  const err = s.error
  const [hidden, setHidden] = useState<typeof err>(null)
  useEffect(() => {
    if (!err) return
    const t = window.setTimeout(() => setHidden(err), 4000) // each error is a new object, so a repeat shows again
    return () => window.clearTimeout(t)
  }, [err])

  const shell = (node: ReactNode) => (
    <GlassShell settings={s.runtime?.glass} palette={PALETTES[0]}>
      {node}
    </GlassShell>
  )

  if (s.status === 'refused') {
    const code = s.error?.code
    if (code === 'pin-required' || code === 'bad-pin')
      return shell(
        <PinForm
          wrong={code === 'bad-pin'}
          onPin={(p) => {
            savePin(p)
            setPin(p)
          }}
        />,
      )
    return shell(
      <main className="center">
        <Glass variant="card">
          <h1>{errorText(code)}</h1>
        </Glass>
      </main>,
    )
  }
  if (s.view?.role !== 'host' || !s.runtime?.host)
    return shell(
      <main className="center">
        <Glass variant="pill" as="p">
          Connecting…
        </Glass>
      </main>,
    )

  const { state } = s.view
  const rt = s.runtime
  const cmd = (c: EventPayload) => s.send({ type: 'cmd', cmd: c })

  return shell(
    <main className="host">
      <Glass variant="panel" as="header" hero className="host-bar">
        <h1>Quiz Board · host</h1>
        <span>
          Room <b>{rt.roomCode}</b>
        </span>
        <a href="/board" target="_blank" rel="noreferrer">
          Open board
        </a>
        {state.phase === 'lobby' && (
          <Glass variant="button" as="button" pressable hero onClick={() => cmd({ type: 'gameStart' })}>
            Start game
          </Glass>
        )}
      </Glass>
      {err && err !== hidden && (
        <Glass variant="pill" className="warn">
          {errorText(err.code)}
        </Glass>
      )}
      <Glass variant="panel" as="section">
        <h2>Players ({state.players.length})</h2>
        <table className="players-table">
          <tbody>
            {state.players.map((p) => {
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
                  <td className="name">{p.name}</td>
                  <td>
                    <span className={`dot ${h.cls}`} /> {h.label}
                  </td>
                  <td>
                    <Glass
                      variant="button"
                      as="button"
                      pressable
                      onClick={() => {
                        const name = window.prompt(`Rename ${p.name}`, p.name)
                        if (name && name.trim() !== p.name) cmd({ type: 'playerRename', playerId: p.id, name: name.trim() })
                      }}
                    >
                      Rename
                    </Glass>
                    <Glass
                      variant="button"
                      as="button"
                      pressable
                      className="danger"
                      onClick={() => {
                        if (window.confirm(`Remove ${p.name} from the game?`)) cmd({ type: 'playerKick', playerId: p.id })
                      }}
                    >
                      Kick
                    </Glass>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {state.players.length === 0 && <p className="muted">Nobody has joined yet. Phones join at {rt.joinUrl}</p>}
      </Glass>
      {state.phase === 'lobby' && <BuzzerTest state={state} rt={rt} send={s.send} />}
      <SettingsForm host={s.runtime.host} send={s.send} />
    </main>,
  )
}
