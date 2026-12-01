import { useEffect, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import { optionMarks, phoneScreen, type MsgKey, type PublicPlayer, type PublicView, type Runtime } from '@quiz/shared'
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

function Center({ k, text }: { k?: MsgKey; text?: string }) {
  const { t } = useT()
  return (
    <main className="phone center">
      <Glass variant="card">
        <p>{text ?? (k ? t(k) : '')}</p>
      </Glass>
    </main>
  )
}

function ResumeOffer({ name, onYes, onNo }: { name: string; onYes: () => void; onNo: () => void }) {
  const { t } = useT()
  return (
    <main className="phone center">
      <Glass variant="card" hero>
        <h1>{t('phone.resume.title', { name })}</h1>
        <Glass variant="button" as="button" hero pressable className="big" onClick={onYes}>
          {t('phone.resume.yes')}
        </Glass>
        <button className="link" onClick={onNo}>
          {t('phone.resume.no')}
        </button>
      </Glass>
    </main>
  )
}

function JoinForm({ error, onJoin }: { error?: string; onJoin: (name: string, color: string) => void }) {
  const [name, setName] = useState('')
  const { lang, t } = useT()
  const [color, setColor] = useState<string>(PLAYER_COLORS[0])
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (name.trim()) onJoin(name.trim(), color)
  }
  return (
    <main className="phone">
      <Glass variant="panel" as="form" className="join" onSubmit={submit}>
        <h1>{t('phone.join.title')}</h1>
        <label>
          {t('phone.join.name')}
          <input value={name} maxLength={16} onChange={(e) => setName(e.target.value)} autoComplete="off" enterKeyHint="go" />
        </label>
        <fieldset className="swatches">
          <legend>{t('phone.join.colour')}</legend>
          {PLAYER_COLORS.map((c) => (
            <Glass
              variant="button"
              as="button"
              type="button"
              key={c}
              tint={c}
              pressable
              aria-label={t('phone.join.colourAria', { colour: c })}
              aria-pressed={c === color}
              className="swatch"
              onClick={() => setColor(c)}
            />
          ))}
        </fieldset>
        {error && <p className="warn">{errorText(error, lang)}</p>}
        <Glass variant="button" as="button" type="submit" hero pressable className="big" disabled={!name.trim()}>
          {t('phone.join.submit')}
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
  t: (key: MsgKey) => string
}): ReactNode {
  const { view, rt, meId, color, clock, error, onPress, t } = props
  const me = view.players.find((p) => p.id === meId)
  if (!me) return null
  if (rt.buzzTest) {
    const pos = rt.buzzTest.presses.findIndex((p) => p.playerId === meId)
    const label = pos >= 0 ? `#${pos + 1}` : rt.buzzTest.openAt === null ? t('phone.buzz.test') : undefined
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
  if (cur.ddPlayerId) return <Glass variant="card" as="p" className="buzz-msg">{t('phone.buzz.dd')}</Glass>
  if (cur.kind === 'choice' && cur.choiceMode === 'all') return <Glass variant="card" as="p" className="buzz-msg">{t('phone.buzz.lookTv')}</Glass>
  const verdict = cur.judgments[me.scorerId]
  if (verdict === true) return <Glass variant="card" as="p" className="buzz-msg">{t('phone.buzz.correct')}</Glass>
  if (verdict === false)
    return (
      <Glass variant="card" as="p" className="buzz-msg">
        {t('phone.buzz.notThisTime')}
      </Glass>
    )
  const pos = cur.queue.findIndex((q) => q.scorerId === me.scorerId)
  const answering = cur.queue.find((q) => !(q.scorerId in cur.judgments))
  // #1 is only fixed at the lock; until then the order is provisional
  const label = pos < 0 ? undefined : cur.buzzLocked && answering?.scorerId === me.scorerId ? t('phone.youAnswer') : `#${pos + 1}`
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
  if (!room) return shell(<Center k="phone.scan" />)
  if (s.status === 'kicked') return shell(<Center k="phone.kicked" />)
  if (s.status === 'refused') return shell(<Center text={errorText(s.error?.code, pickLang(s.runtime?.lang))} />)
  if (s.view?.role !== 'player') return shell(<Center k="phone.connecting" />)

  const offer = s.resumeOffer
  if (!s.playerId && offer && !declined)
    return shell(
      <ResumeOffer name={offer.name} onYes={() => s.send({ type: 'resume', playerId: offer.playerId })} onNo={() => setDeclined(true)} />,
    )
  if (!s.playerId) return shell(<JoinForm error={s.error?.code} onJoin={(name, color) => s.send({ type: 'join', name, color })} />)

  const me = s.view.players.find((p) => p.id === s.playerId)
  if (!me) return shell(<Center k="phone.connecting" />)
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
          <p className="muted">{t('phone.lobby.in')}</p>
          <h1>{me.name}</h1>
          <p className="score">{score}</p>
          <p className="muted">{t('phone.lobby.tip')}</p>
          {s.status !== 'open' && <p className="warn">{t('phone.reconnecting')}</p>}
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
    body = rt ? BuzzPanel({ view, rt, meId: me.id, color: me.color, clock, error: s.error, onPress: buzz, t }) : null
  } else if (screen.kind === 'answering') body = <StatusCard text={t('phone.answering', { name: screen.name })} />
  else if (screen.kind === 'lockedIn' || screen.kind === 'wait') body = <StatusCard text={t(screen.key)} />
  else if (screen.kind === 'options') {
    const options = cur?.options ?? null
    // keyed by the link too: a pick sent into a dead socket never arrives, so a reconnect frees the grid (a pick that did arrive shows as locked in)
    body = options && cur && (
      <OptionsPanel key={`${cur.clueId}-${s.status === 'open'}`} options={options} marks={optionMarks(cur)} canPick={screen.canPick} gameId={view.board.gameId} clock={clock} error={s.error} onPick={pick} />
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
        <p className="muted">{screen.place ? t('phone.podium.place', { place: screen.place }) : t('phone.podium.thanks')}</p>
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
          {t('phone.reconnecting')}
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
