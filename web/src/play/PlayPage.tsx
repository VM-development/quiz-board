import { useEffect, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import type { PublicView, Runtime } from '@quiz/shared'
import { useServer, type ServerClock } from '../net/useServer'
import { PLAYER_COLORS } from '../ui/colors'
import { errorText } from '../ui/errors'
import { BuzzButton } from './BuzzButton'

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

/** What the buzzer area shows: the buzzer test, the live clue's buzzer, or nothing between clues. */
function BuzzPanel(props: {
  view: PublicView
  rt: Runtime
  meId: string
  color: string
  clock: ServerClock
  error: object | null
  onPress: (pressAt: number) => void
}): ReactNode {
  const { view, rt, meId, color, clock, error, onPress } = props
  const me = view.players.find((p) => p.id === meId)
  if (!me) return null
  if (rt.buzzTest) {
    const pos = rt.buzzTest.presses.findIndex((p) => p.playerId === meId)
    const label = pos >= 0 ? `#${pos + 1}` : rt.buzzTest.openAt === null ? 'Buzzer test' : undefined
    return (
      <BuzzButton
        color={color}
        openAt={rt.buzzTest.openAt}
        lockedUntil={null}
        pressed={pos >= 0}
        label={label}
        error={error}
        clock={clock}
        onPress={onPress}
      />
    )
  }
  const cur = view.current
  if (view.phase !== 'clue' || !cur) return null
  if (cur.ddPlayerId) return <p className="buzz-msg">Daily Double</p>
  if (cur.kind === 'choice' && cur.choiceMode === 'all') return <p className="buzz-msg">Look at the TV</p>
  const verdict = cur.judgments[me.scorerId]
  if (verdict === true) return <p className="buzz-msg">Correct!</p>
  if (verdict === false)
    return <BuzzButton color={color} openAt={null} lockedUntil={null} pressed label="Not this time" disabled clock={clock} onPress={onPress} />
  const pos = cur.queue.findIndex((q) => q.scorerId === me.scorerId)
  const answering = cur.queue.find((q) => !(q.scorerId in cur.judgments))
  // #1 is only fixed at the lock; until then the order is provisional
  const label = pos < 0 ? undefined : cur.buzzLocked && answering?.scorerId === me.scorerId ? "You're answering" : `#${pos + 1}`
  return (
    <BuzzButton
      color={color}
      openAt={cur.buzzOpen ? rt.buzz.openAt : null}
      lockedUntil={rt.lockedUntil}
      pressed={pos >= 0}
      label={label}
      error={error}
      clock={clock}
      onPress={onPress}
    />
  )
}

export function PlayPage() {
  const room = (new URLSearchParams(location.search).get('room') ?? '').toUpperCase()
  const s = useServer('player', { room })
  const [declined, setDeclined] = useState(false)
  const [hiddenError, setHiddenError] = useState<typeof s.error>(null)
  useEffect(() => {
    if (!s.error) return
    const t = window.setTimeout(() => setHiddenError(s.error), 4000) // each error is a new object, so a repeat shows again
    return () => window.clearTimeout(t)
  }, [s.error])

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
  const press = (pressAt: number) =>
    s.sendPress({ type: 'buzz', pressAt, uncertaintyMs: s.clock.uncertainty(), seq: Math.floor(performance.timeOrigin + performance.now()) })
  const panel = s.runtime
    ? BuzzPanel({ view: s.view, rt: s.runtime, meId: me.id, color: me.color, clock: s.clock, error: s.error, onPress: press })
    : null
  const score = s.view.scores[me.scorerId] ?? 0
  if (panel)
    return (
      <main className="phone joined buzzing" style={{ '--c': me.color } as CSSProperties}>
        <header className="me">
          <span>{me.name}</span>
          <b>{score}</b>
        </header>
        {panel}
        {s.status !== 'open' ? (
          <p className="warn">Reconnecting…</p>
        ) : s.error && s.error !== hiddenError ? (
          <p className="warn">{errorText(s.error.code)}</p>
        ) : (
          <span />
        )}
      </main>
    )
  return (
    <main className="phone joined" style={{ '--c': me.color } as CSSProperties}>
      <p className="muted">You're in</p>
      <h1>{me.name}</h1>
      <p className="score">{score}</p>
      <p className="muted">Keep this page open, and turn off auto-lock so your screen stays on.</p>
      {s.status !== 'open' && <p className="warn">Reconnecting…</p>}
    </main>
  )
}
