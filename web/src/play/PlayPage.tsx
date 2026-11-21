import { useState, type CSSProperties, type FormEvent } from 'react'
import { useServer } from '../net/useServer'
import { PLAYER_COLORS } from '../ui/colors'
import { errorText } from '../ui/errors'

function Center({ text }: { text: string }) {
  return (
    <main className="phone center">
      <p>{text}</p>
    </main>
  )
}

function JoinForm({ error, onJoin }: { error?: string; onJoin: (name: string, color: string) => void }) {
  const [name, setName] = useState('')
  const [color, setColor] = useState<string>(PLAYER_COLORS[0])
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (name.trim()) onJoin(name.trim(), color)
  }
  return (
    <main className="phone">
      <form className="join" onSubmit={submit}>
        <h1>Join the quiz</h1>
        <label>
          Your name
          <input value={name} maxLength={16} onChange={(e) => setName(e.target.value)} autoComplete="off" enterKeyHint="go" />
        </label>
        <fieldset className="swatches">
          <legend>Pick a colour</legend>
          {PLAYER_COLORS.map((c) => (
            <button
              type="button"
              key={c}
              aria-label={`Colour ${c}`}
              aria-pressed={c === color}
              className="swatch"
              style={{ '--c': c } as CSSProperties}
              onClick={() => setColor(c)}
            />
          ))}
        </fieldset>
        {error && <p className="warn">{errorText(error)}</p>}
        <button className="big" type="submit" disabled={!name.trim()}>
          Join
        </button>
      </form>
    </main>
  )
}

export function PlayPage() {
  const room = (new URLSearchParams(location.search).get('room') ?? '').toUpperCase()
  const s = useServer('player', { room })
  const [declined, setDeclined] = useState(false)

  if (!room) return <Center text="Scan the QR code on the TV to join." />
  if (s.status === 'kicked') return <Center text="You were removed from this game." />
  if (s.status === 'refused') return <Center text={errorText(s.error?.code)} />
  if (s.view?.role !== 'player') return <Center text="Connecting…" />

  const offer = s.resumeOffer
  if (!s.playerId && offer && !declined)
    return (
      <main className="phone center">
        <h1>Continue as {offer.name}?</h1>
        <button className="big" onClick={() => s.send({ type: 'resume', playerId: offer.playerId })}>
          Yes, that's me
        </button>
        <button className="link" onClick={() => setDeclined(true)}>
          No, join as someone new
        </button>
      </main>
    )
  if (!s.playerId) return <JoinForm error={s.error?.code} onJoin={(name, color) => s.send({ type: 'join', name, color })} />

  const me = s.view.players.find((p) => p.id === s.playerId)
  if (!me) return <Center text="Connecting…" />
  return (
    <main className="phone joined" style={{ '--c': me.color } as CSSProperties}>
      <p className="muted">You're in</p>
      <h1>{me.name}</h1>
      <p className="score">{s.view.scores[me.scorerId] ?? 0}</p>
      <p className="muted">Keep this page open, and turn off auto-lock so your screen stays on.</p>
      {s.status !== 'open' && <p className="warn">Reconnecting…</p>}
    </main>
  )
}
