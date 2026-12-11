import type { ReactNode } from 'react'
import {
  choiceModeOf,
  clueSteps,
  ddMaxWager,
  distribution,
  findClue,
  guard,
  hasKey,
  orderOptions,
  scorerOf,
  viewFor,
  type ClientMsg,
  type EventPayload,
  type Game,
  type HostView,
  type PublicView,
  type Runtime,
  type Side,
  type StepId,
} from '@quiz/shared'
import { Glass } from '../glass/Glass'
import { useT } from '../i18n'
import { errorText } from '../ui/errors'
import type { ServerClock } from '../net/useServer'
import { Countdown } from '../ui/Countdown'
import { OptionGrid, type OptionMark } from '../ui/OptionGrid'
import { StepList, type StepDef } from './StepList'
import { imageUrl } from '../net/imageBase'

export type Send = (m: ClientMsg) => void

/** A host control: sends `cmd`, disabled whenever `guard` would refuse it. */
export function Act(p: { view: HostView; send: Send; cmd: EventPayload; testId: string; off?: boolean; label?: string; tint?: string | undefined; level?: 'primary' | 'good' | 'bad'; size?: 'big'; children: ReactNode }) {
  const { lang } = useT()
  const code = guard(p.view.game, p.view.state, p.cmd, 'host')
  const err = code && (hasKey(`error.${code}`) ? errorText(code, lang) : code) // internal guard codes (no-clue, dd-player…) stay as they are
  return (
    <Glass
      variant="button"
      as="button"
      pressable
      {...(p.tint ? { tint: p.tint } : {})}
      {...(p.level ? { level: p.level } : {})}
      {...(p.size ? { size: p.size } : {})}
      className="h-act"
      data-testid={p.testId}
      disabled={!!err || p.off}
      title={p.label ? `${p.label}${err ? ` (${err})` : ''}` : (err ?? undefined)}
      onClick={(e) => {
        if (e.detail > 0) e.currentTarget.blur() // a mouse click leaves no focus behind for Space/Enter (host keys) to re-click
        p.send({ type: 'cmd', cmd: p.cmd })
      }}
    >
      {p.children}
    </Glass>
  )
}

/** T: start (or resume) / stop the countdown, with the ring next to it. */
export function TimerControl({ view, send, runtime, clock }: { view: HostView; send: Send; runtime: Runtime; clock: ServerClock }) {
  const { game, state } = view
  const { t } = useT()
  const tm = state.timer
  const cmd: EventPayload = tm.status === 'running' ? { type: 'timerStop' } : { type: 'timerStart', durationMs: tm.remainingMs || game.settings.timerSec * 1000 }
  return (
    <span className="h-timer">
      <Act view={view} send={send} cmd={cmd} testId="host-action-timer">
        {t(tm.status === 'running' ? 'host.stopTimer' : 'host.timer')} <kbd>T</kbd>
      </Act>
      <Countdown timer={tm} endsAt={runtime.timer.endsAt} clock={clock} size="host" />
    </span>
  )
}

export function SideView({ game, side, label, kind }: { game: Game; side: Side; label: string; kind?: 'q' | 'a' }) {
  return (
    <div className={`h-side${kind ? ` h-side--${kind}` : ''}`}>
      <small className="muted">{label}</small>
      <p>{side.text}</p>
      {side.image && <img src={imageUrl(game.id, side.image) ?? undefined} alt="" />}
    </div>
  )
}

/** The open clue: everything the host needs to see, and its controls (spec §5.5, §6.1, §7). */
export function CluePanel({ view, runtime, send, clock, hideSecrets }: { view: HostView; runtime: Runtime; send: Send; clock: ServerClock; hideSecrets?: boolean }) {
  const { t } = useT()
  const { game, state } = view
  const run = state.current
  const hit = run ? findClue(game, run.clueId) : null
  if (!run || !hit) return null
  const clue = hit.clue
  const cat = game.rounds[hit.roundIndex]?.categories[hit.categoryIndex]
  const mode = clue.kind === 'choice' ? choiceModeOf(game, clue) : 'open'
  const dd = run.ddPlayerId
  const ddScorer = dd ? scorerOf(game, state, dd) : null
  const ddName = state.players.find((p) => p.id === dd)?.name
  const options = clue.options ? orderOptions(clue.options, run.optionOrder) : []
  const marks: Record<string, OptionMark> = Object.fromEntries(
    options.map((o) => [o.id, o.id === clue.correctOptionId && !hideSecrets ? 'correct' : run.greyed.includes(o.id) ? 'greyed' : 'idle']),
  )
  const pub = run.revealed ? (viewFor(game, state, 'board') as PublicView) : null
  const dist = pub?.current ? distribution(pub.current, pub.players) : null
  const a = { view, send }
  const answer = <SideView game={game} side={clue.answer} label={t('host.answerPrivate')} kind="a" />
  const note = clue.hostNote && (
    <p className="h-note">
      <small className="muted">{t('host.note')}</small> {clue.hostNote}
    </p>
  )

  const ddLine = dd && (
    <p className="h-dd">
      {t('host.dd')}: <b>{ddName}</b> · {t('host.wager')} <b>{run.ddWager ?? '…'}</b> ({t('host.wagerMax', { max: ddScorer ? ddMaxWager(game, state, ddScorer, run.clueId) : 0 })})
      {run.ddConfirmed ? ` · ${t('host.confirmed')}` : ''}
    </p>
  )
  const defs: Partial<Record<StepId, StepDef>> = {
    ddConfirm: { label: t('host.confirmWager', { wager: run.ddWager ?? '' }), hint: t('host.hint.ddConfirm'), cmd: { type: 'ddConfirm' }, testId: 'host-action-dd-confirm' },
    options: { label: <>{t('host.showOptions')} <kbd>O</kbd></>, hint: t('host.hint.options'), cmd: { type: 'optionsShow' }, testId: 'host-action-options' },
    buzz: { label: <>{t('host.openBuzzers')} <kbd>B</kbd></>, hint: t('host.hint.buzz'), cmd: { type: 'buzzOpen', leadMs: 0 }, testId: 'host-action-buzz' },
    closeAnswers: { label: <>{t('host.closeAnswers')} <kbd>A</kbd></>, hint: t('host.hint.closeAnswers'), cmd: { type: 'answersClose', reason: 'host' }, testId: 'host-action-close-answers' },
    judge: { label: t('host.step.judge'), hint: t(dd ? 'host.hint.judgeDd' : 'host.hint.judge') },
    reveal: { label: <>{t('host.reveal')} <kbd>Space</kbd></>, hint: t('host.hint.reveal'), cmd: { type: 'reveal' }, testId: 'host-action-reveal', off: run.revealed },
    close: { label: <>{t('host.close')} <kbd>Esc</kbd></>, hint: t('host.hint.close'), cmd: { type: 'close' }, testId: 'host-action-close' },
  }
  const other = (
    <>
      <TimerControl view={view} send={send} runtime={runtime} clock={clock} />
      <Act {...a} cmd={{ type: 'putBack' }} testId="host-action-put-back" label={t('host.putBackHint')}>
        {t('host.putBack')}
      </Act>
      <Act {...a} cmd={{ type: 'undo', targetSeq: 1 }} testId="host-action-undo">
        {t('host.undo')} <kbd>Z</kbd>
      </Act>
    </>
  )
  return (
    <Glass variant="panel" as="section" className="h-clue" aria-label={t('host.clue')}>
      <header className="h-clue-head">
        <b>
          {cat?.name} · {clue.value}
        </b>
        <span className="muted">
          {t(`host.mode.${mode}`)}
          {clue.dailyDouble ? ` · ${t('host.dd')}` : ''}
          {run.revealed ? ` · ${t('host.revealed')}` : ''}
        </span>
      </header>
      {ddLine && !(hideSecrets && !run.ddConfirmed) && ddLine}
      <SideView game={game} side={clue.question} label={t('host.question')} kind="q" />
      {!hideSecrets && answer}
      {!hideSecrets && note}
      {options.length > 0 && (
        <>
          {!run.optionsShown && <small className="muted">{t('host.optionsHidden')}</small>}
          <OptionGrid options={options} marks={marks} size="host" gameId={game.id} {...(dist ? { distribution: dist } : {})} />
        </>
      )}
      {hideSecrets && (
        <details className="h-secrets">
          <summary>{t('host.peek')}</summary>
          {!run.ddConfirmed && ddLine}
          {answer}
          {note}
          {clue.correctOptionId && (
            <p>
              <small className="muted">{t('host.correctOption')}</small> {options.findIndex((o) => o.id === clue.correctOptionId) + 1 > 0 ? String.fromCharCode(65 + options.findIndex((o) => o.id === clue.correctOptionId)) : '?'}
            </p>
          )}
        </details>
      )}
      <StepList view={view} send={send} steps={clueSteps(game, state)} defs={defs} other={other} />
    </Glass>
  )
}
