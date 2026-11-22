import { useEffect, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import { optionMarks, phoneScreen, type PublicPlayer, type PublicView, type Runtime } from '@quiz/shared'
import { Glass } from '../glass/Glass'
import { GlassShell } from '../glass/GlassProvider'
import { useAt } from '../net/useAt'
import { useServer, type ServerClock } from '../net/useServer'
import { PLAYER_COLORS } from '../ui/colors'
import { Countdown } from '../ui/Countdown'
import { errorText } from '../ui/errors'
import { LangProvider, pickLang, useT } from '../i18n'
import { BuzzButton } from './BuzzButton'
import { FinalAnswerForm } from './FinalAnswerForm'
import { OptionsPanel } from './OptionsPanel'
import { StatusCard } from './StatusCard'
import { WagerForm } from './WagerForm'
import './play.css'

function Center({ text }: { text: string }) {
  return (
    <main className="phone center">
      <Glass variant="card">
        <p>{text}</p>
      </Glass>
    </main>
  )
}

function JoinForm({ error, onJoin }: { error?: string; onJoin: (name: string, color: string) => void }) {
  const [name, setName] = useState('')
  const { lang } = useT()
  const [color, setColor] = useState<string>(PLAYER_COLORS[0])
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (name.trim()) onJoin(name.trim(), color)
  }
  return (
    <main className="phone">
      <Glass variant="panel" as="form" className="join" onSubmit={submit}>
        <h1>Join the quiz</h1>
        <label>
          Your name
          <input value={name} maxLength={16} onChange={(e) => setName(e.target.value)} autoComplete="off" enterKeyHint="go" />
        </label>
        <fieldset className="swatches">
          <legend>Pick a colour</legend>
          {PLAYER_COLORS.map((c) => (
            <Glass
              variant="button"
              as="button"
              type="button"
              key={c}
              tint={c}
              pressable
              aria-label={`Colour ${c}`}
              aria-pressed={c === color}
              className="swatch"
              onClick={() => setColor(c)}
            />
          ))}
        </fieldset>
        {error && <p className="warn">{errorText(error, lang)}</p>}
        <Glass variant="button" as="button" type="submit" hero pressable className="big" disabled={!name.trim()}>
          Join
        </Glass>
      </Glass>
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
  if (cur.ddPlayerId) return <Glass variant="card" as="p" className="buzz-msg">Daily Double</Glass>
  if (cur.kind === 'choice' && cur.choiceMode === 'all') return <Glass variant="card" as="p" className="buzz-msg">Look at the TV</Glass>
  const verdict = cur.judgments[me.scorerId]
  if (verdict === true) return <Glass variant="card" as="p" className="buzz-msg">Correct!</Glass>
  if (verdict === false)
    return (
      <Glass variant="card" as="p" className="buzz-msg">
        Not this time
      </Glass>
    )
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
    document.documentElement.dataset.still = '' // static mesh on phones (battery); play.css stops the blobs
    return () => {
      delete document.documentElement.dataset.still
    }
  }, [])
  useEffect(() => {
    if (!s.error) return
    const t = window.setTimeout(() => setHiddenError(s.error), 4000) // each error is a new object, so a repeat shows again
    return () => window.clearTimeout(t)
  }, [s.error])

  const shell = (node: ReactNode) => (
    <GlassShell settings={s.runtime?.glass} maxTier={2}>
      <LangProvider lang={s.runtime?.lang}>{node}</LangProvider>
    </GlassShell>
  )
  if (!room) return shell(<Center text="Scan the QR code on the TV to join." />)
  if (s.status === 'kicked') return shell(<Center text="You were removed from this game." />)
  if (s.status === 'refused') return shell(<Center text={errorText(s.error?.code, pickLang(s.runtime?.lang))} />)
  if (s.view?.role !== 'player') return shell(<Center text="Connecting…" />)

  const offer = s.resumeOffer
  if (!s.playerId && offer && !declined)
    return shell(
      <main className="phone center">
        <Glass variant="card" hero>
          <h1>Continue as {offer.name}?</h1>
          <Glass variant="button" as="button" hero pressable className="big" onClick={() => s.send({ type: 'resume', playerId: offer.playerId })}>
            Yes, that's me
          </Glass>
          <button className="link" onClick={() => setDeclined(true)}>
            No, join as someone new
          </button>
        </Glass>
      </main>,
    )
  if (!s.playerId) return shell(<JoinForm error={s.error?.code} onJoin={(name, color) => s.send({ type: 'join', name, color })} />)

  const me = s.view.players.find((p) => p.id === s.playerId)
  if (!me) return shell(<Center text="Connecting…" />)
  const shownError = s.error && s.error !== hiddenError ? s.error : null
  return shell(<Joined s={s} view={s.view} me={me} shownError={shownError} />)
}

type Server = ReturnType<typeof useServer>

/** The in-game phone: header (name, score, countdown) over whatever `phoneScreen` says to show. */
function Joined({ s, view, me, shownError }: { s: Server; view: PublicView; me: PublicPlayer; shownError: Server['error'] }) {
  const rt = s.runtime
  const { clock } = s
  const optionsVisible = useAt(rt?.buzz.optionsShownAt ?? null, clock)
  const score = view.scores[me.scorerId] ?? 0
  const cur = view.current
  const { t, lang } = useT()
  const screen = phoneScreen(view, optionsVisible)
  const testing = !!rt?.buzzTest
  const err = shownError?.code ?? null
  const formErr = err && ['too-high', 'already', 'phase', 'unsupported'].includes(err) ? shownError : null
  const style = { '--c': me.color } as CSSProperties

  if (!testing && screen.kind === 'lobby')
    return (
      <main className="phone joined" style={style}>
        <Glass variant="card" hero tint={me.color} className="me-card">
          <p className="muted">You're in</p>
          <h1>{me.name}</h1>
          <p className="score">{score}</p>
          <p className="muted">Keep this page open, and turn off auto-lock so your screen stays on.</p>
          {s.status !== 'open' && <p className="warn">Reconnecting…</p>}
        </Glass>
      </main>
    )

  const buzz = (pressAt: number) =>
    s.sendPress({
      type: 'buzz',
      pressAt,
      uncertaintyMs: clock.uncertainty(),
      seq: Math.floor(performance.timeOrigin + performance.now()),
      ...(testing || !cur ? {} : { clueId: cur.clueId }),
    })
  const pick = (optionId: string, pressAt: number) => s.sendPress({ type: 'pick', optionId, pressAt, uncertaintyMs: clock.uncertainty(), clueId: cur?.clueId })

  let body: ReactNode = null
  if (testing || screen.kind === 'buzz') {
    body = rt ? BuzzPanel({ view, rt, meId: me.id, color: me.color, clock, error: s.error, onPress: buzz }) : null
  } else if (screen.kind === 'answering') body = <StatusCard text={t('phone.answering', { name: screen.name })} />
  else if (screen.kind === 'lockedIn' || screen.kind === 'wait') body = <StatusCard text={t(screen.key)} />
  else if (screen.kind === 'options') {
    const options = cur?.options ?? null
    body = options && cur && (
      <OptionsPanel key={cur.clueId} options={options} marks={optionMarks(cur)} canPick={screen.canPick} gameId={view.board.gameId} clock={clock} error={s.error} onPick={pick} />
    )
  } else if (screen.kind === 'ddWager')
    body = <WagerForm key={`${cur?.clueId}-${s.status}`} offline={s.status !== 'open'} max={screen.max} current={screen.current} lockOnSend={false} error={formErr} onSubmit={(amount) => s.send({ type: 'wager', amount })} />
  else if (screen.kind === 'finalWager')
    body = <WagerForm key={s.status} offline={s.status !== 'open'} max={screen.max} current={null} lockOnSend error={formErr} onSubmit={(amount) => s.send({ type: 'wager', amount })} />
  else if (screen.kind === 'finalAnswer')
    body = <FinalAnswerForm key={s.status} offline={s.status !== 'open'} gameId={view.board.gameId} options={screen.choice ? (view.final?.options ?? null) : null} error={formErr} onSend={(a) => s.send({ type: 'finalAnswer', ...a })} />
  else if (screen.kind === 'podium')
    body = (
      <Glass variant="card" hero tint={me.color} className="me-card" data-testid="phone-status">
        <p className="muted">{screen.place ? `Place ${screen.place}` : 'Thanks for playing'}</p>
        <p className="score">{score}</p>
      </Glass>
    )

  const inForm = screen.kind === 'ddWager' || screen.kind === 'finalWager' || screen.kind === 'finalAnswer'
  return (
    <main className="phone joined buzzing" style={style}>
      <header className="play-head">
        <Glass variant="pill" tint={me.color} className="me">
          <span>{me.name}</span>
          <b>{score}</b>
        </Glass>
        <Countdown timer={view.timer} endsAt={rt?.timer.endsAt ?? null} clock={clock} size="phone" />
      </header>
      <div className="play-body">{body}</div>
      {s.status !== 'open' ? (
        <Glass variant="pill" as="p" className="warn">
          Reconnecting…
        </Glass>
      ) : shownError && !(inForm && formErr) ? (
        <Glass variant="pill" as="p" className="warn">
          {errorText(shownError.code, lang)}
        </Glass>
      ) : (
        <span />
      )}
    </main>
  )
}
