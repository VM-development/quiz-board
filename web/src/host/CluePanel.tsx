import type { ReactNode } from 'react'
import {
  choiceModeOf,
  ddMaxWager,
  distribution,
  findClue,
  guard,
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
} from '@quiz/shared'
import { Glass } from '../glass/Glass'
import type { ServerClock } from '../net/useServer'
import { Countdown } from '../ui/Countdown'
import { OptionGrid, type OptionMark } from '../ui/OptionGrid'

export type Send = (m: ClientMsg) => void

/** A host control: sends `cmd`, disabled whenever `guard` would refuse it. */
export function Act(p: { view: HostView; send: Send; cmd: EventPayload; testId: string; off?: boolean; label?: string; children: ReactNode }) {
  const err = guard(p.view.game, p.view.state, p.cmd, 'host')
  return (
    <Glass
      variant="button"
      as="button"
      pressable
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
  const t = state.timer
  const cmd: EventPayload = t.status === 'running' ? { type: 'timerStop' } : { type: 'timerStart', durationMs: t.remainingMs || game.settings.timerSec * 1000 }
  return (
    <span className="h-timer">
      <Act view={view} send={send} cmd={cmd} testId="host-action-timer">
        {t.status === 'running' ? 'Stop timer' : 'Timer'} <kbd>T</kbd>
      </Act>
      <Countdown timer={t} endsAt={runtime.timer.endsAt} clock={clock} size="host" />
    </span>
  )
}

export function SideView({ game, side, label }: { game: Game; side: Side; label: string }) {
  return (
    <div className="h-side">
      <small className="muted">{label}</small>
      <p>{side.text}</p>
      {side.image && <img src={`/games/${game.id}/${side.image}`} alt="" />}
    </div>
  )
}

const MODE = { open: 'Open', buzz: 'Buzz & choose', all: 'Everyone answers' } as const

/** The open clue: everything the host needs to see, and its controls (spec §5.5, §6.1, §7). */
export function CluePanel({ view, runtime, send, clock, hideSecrets }: { view: HostView; runtime: Runtime; send: Send; clock: ServerClock; hideSecrets?: boolean }) {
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
  const answer = <SideView game={game} side={clue.answer} label="Answer" />
  const note = clue.hostNote && (
    <p className="h-note">
      <small className="muted">Note</small> {clue.hostNote}
    </p>
  )

  const ddLine = dd && (
    <p className="h-dd">
      Daily Double: <b>{ddName}</b> · wager{' '}
      <b>{run.ddWager ?? '…'}</b> (max {ddScorer ? ddMaxWager(game, state, ddScorer, run.clueId) : 0}){run.ddConfirmed ? ' · confirmed' : ''}
    </p>
  )
  return (
    <Glass variant="panel" as="section" className="h-clue" aria-label="Clue">
      <header className="h-clue-head">
        <b>
          {cat?.name} · {clue.value}
        </b>
        <span className="muted">
          {MODE[mode]}
          {clue.dailyDouble ? ' · Daily Double' : ''}
          {run.revealed ? ' · revealed' : ''}
        </span>
      </header>
      {ddLine && !(hideSecrets && !run.ddConfirmed) && ddLine}
      <SideView game={game} side={clue.question} label="Question" />
      {!hideSecrets && answer}
      {!hideSecrets && note}
      {options.length > 0 && (
        <>
          {!run.optionsShown && <small className="muted">Options (not shown yet)</small>}
          <OptionGrid options={options} marks={marks} size="host" gameId={game.id} {...(dist ? { distribution: dist } : {})} />
        </>
      )}
      {hideSecrets && (
        <details className="h-secrets">
          <summary>Show answer</summary>
          {!run.ddConfirmed && ddLine}
          {answer}
          {note}
          {clue.correctOptionId && (
            <p>
              <small className="muted">Correct option</small> {options.findIndex((o) => o.id === clue.correctOptionId) + 1 > 0 ? String.fromCharCode(65 + options.findIndex((o) => o.id === clue.correctOptionId)) : '?'}
            </p>
          )}
        </details>
      )}
      <div className="h-actions">
        {dd && (
          <Act {...a} cmd={{ type: 'ddConfirm' }} testId="host-action-dd-confirm">
            Confirm wager {run.ddWager ?? ''}
          </Act>
        )}
        {clue.kind === 'choice' && (
          <Act {...a} cmd={{ type: 'optionsShow' }} testId="host-action-options">
            Show options <kbd>O</kbd>
          </Act>
        )}
        {mode !== 'all' && !dd && (
          <Act {...a} cmd={{ type: 'buzzOpen', leadMs: 0 }} testId="host-action-buzz">
            Open buzzers <kbd>B</kbd>
          </Act>
        )}
        {mode === 'all' && !dd && (
          <Act {...a} cmd={{ type: 'answersClose', reason: 'host' }} testId="host-action-close-answers">
            Close answers <kbd>A</kbd>
          </Act>
        )}
        <TimerControl view={view} send={send} runtime={runtime} clock={clock} />
        <Act {...a} cmd={{ type: 'reveal' }} off={run.revealed} testId="host-action-reveal">
          Reveal <kbd>Space</kbd>
        </Act>
        <Act {...a} cmd={{ type: 'close' }} testId="host-action-close">
          Close <kbd>Esc</kbd>
        </Act>
        <Act {...a} cmd={{ type: 'putBack' }} testId="host-action-put-back" label="Back to the board without marking the tile played">
          Put back
        </Act>
        <Act {...a} cmd={{ type: 'undo', targetSeq: 1 }} testId="host-action-undo">
          Undo <kbd>Z</kbd>
        </Act>
      </div>
    </Glass>
  )
}
