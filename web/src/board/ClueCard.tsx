import { useEffect, useRef, useState } from 'react'
import { distribution, optionMarks, progressLine, speedRanking, type CurrentView, type PublicView, type Runtime, type Side } from '@quiz/shared'
import { Glass } from '../glass/Glass'
import { secText, useT } from '../i18n'
import { useAt } from '../net/useAt'
import type { ServerClock } from '../net/useServer'
import { BuzzPills } from '../ui/BuzzPills'
import { Countdown } from '../ui/Countdown'
import { OptionGrid, type OptionMark } from '../ui/OptionGrid'
import { DailyDouble } from './DailyDouble'
import { ImageZoom, imageUrl } from './ImageZoom'
import { scorerOf } from './Podium'

/** Question or answer text with its image; clicking the image zooms it to full screen. */
export function SideView({ side, gameId, className }: { side: Side; gameId?: string; className: string }) {
  const [zoom, setZoom] = useState(false)
  const { t } = useT()
  const src = imageUrl(gameId, side.image)
  return (
    <>
      {side.text && <p className={className}>{side.text}</p>}
      {src && (
        <button type="button" className="b-img" aria-label={t('board.zoomImage')} onClick={() => setZoom(true)}>
          <img src={src} alt="" />
        </button>
      )}
      {src && zoom && <ImageZoom src={src} onClose={() => setZoom(false)} />}
    </>
  )
}

/** After the reveal every option that isn't correct is struck through. */
export function boardMarks(options: { id: string }[] | null, marks: Record<string, OptionMark>, revealed: boolean): Record<string, OptionMark> {
  const out: Record<string, OptionMark> = {}
  for (const o of options ?? []) out[o.id] = revealed && marks[o.id] !== 'correct' ? 'wrong' : (marks[o.id] ?? 'idle')
  return out
}

/** "5/7 answered" with one dot per scorer, filled once they answered (never which option). */
export function Progress(p: { view: PublicView; runtime: Runtime; answered: string[]; among?: string[]; testId?: string }) {
  const { view, runtime, answered } = p
  const { tp } = useT()
  const line = progressLine(view, runtime.connected)
  if (!line) return null
  const text = tp(line.key, line.total, { done: line.done, total: line.total })
  const on = view.players.filter((p) => runtime.connected.includes(p.id)).map((p) => p.scorerId)
  const ids = [...new Set([...on, ...answered])].filter((id) => !p.among || p.among.includes(id))
  return (
    <Glass variant="pill" className="b-progress">
      <span data-testid={p.testId}>{text}</span>
      <span className="b-dots" aria-hidden="true">
        {ids.map((id) => {
          const c = scorerOf(view, id).color
          return <i key={id} style={{ borderColor: c, background: answered.includes(id) ? c : 'transparent' }} />
        })}
      </span>
    </Glass>
  )
}

function useDdHold(cur: CurrentView): boolean {
  // keep the splash up for a moment after the host confirms, so the room sees the wager
  const [hold, setHold] = useState(false)
  const sawUnconfirmed = useRef(!cur.ddConfirmed)
  useEffect(() => {
    if (!cur.ddConfirmed) {
      sawUnconfirmed.current = true
      return
    }
    if (!sawUnconfirmed.current) return
    sawUnconfirmed.current = false
    setHold(true)
    const t = window.setTimeout(() => setHold(false), 2500)
    return () => {
      window.clearTimeout(t)
      setHold(false)
    }
  }, [cur.ddConfirmed])
  return hold
}

/** The open clue (spec §6.1, §7): hero card, options, buzz order, answers progress, countdown and the reveal. */
export function ClueCard({ view, runtime, clock, gameId }: { view: PublicView; runtime: Runtime; clock: ServerClock; gameId?: string }) {
  const cur = view.current!
  const optionsAt = useAt(runtime.buzz.optionsShownAt, clock)
  const buzzAt = useAt(runtime.buzz.openAt, clock)
  const ddHold = useDdHold(cur)
  const { t, lang } = useT()
  const category = view.board.rounds.flatMap((r) => r.categories).find((c) => c.clues.some((x) => x.id === cur.clueId))?.name
  const ddPlayer = view.players.find((p) => p.id === cur.ddPlayerId)
  const buzzing = cur.ddPlayerId === null && (cur.kind === 'open' || cur.choiceMode === 'buzz')
  const dist = distribution(cur, view.players)
  const speed = speedRanking(cur)
  const nameOf = (id: string) => view.players.find((p) => p.id === id)
  return (
    <section className="b-clue">
      <div className="b-clue-main">
        <Glass variant="card" hero className="b-card" data-testid="clue-card">
          <p className="b-card-head">
            {category} · {cur.value}
            {cur.dailyDouble && ` · ${t('board.dailyDouble')}${ddPlayer ? ` · ${ddPlayer.name}` : ''}${cur.ddWager !== null ? ` · ${t('board.wager', { wager: cur.ddWager })}` : ''}`}
          </p>
          {cur.question && <SideView side={cur.question} gameId={gameId} className="b-q" />}
          {cur.revealed && cur.answer && (cur.kind === 'open' || !cur.options) && (
            <Glass variant="panel" className="inner b-answer">
              <SideView side={cur.answer} gameId={gameId} className="b-a" />
            </Glass>
          )}
        </Glass>
        {buzzing && cur.queue.length > 0 && (
          <div className="b-pills">
            <BuzzPills queue={cur.queue} players={view.players} judgments={cur.judgments} showTies />
          </div>
        )}
        {cur.options && optionsAt ? (
          <OptionGrid options={cur.options} marks={boardMarks(cur.options, optionMarks(cur), cur.revealed)} distribution={dist ?? undefined} size="board" gameId={gameId} />
        ) : (
          cur.kind === 'choice' &&
          cur.question &&
          !cur.revealed && (
            <Glass variant="pill" hero className="b-ready">
              {t('board.getReady')}
            </Glass>
          )
        )}
        {speed.length > 0 && (
          <ol className="b-speed">
            {speed.map((l, i) => (
              <Glass key={l.playerId} variant="pill" as="li" tint={nameOf(l.playerId)?.color}>
                {i + 1}. {nameOf(l.playerId)?.name ?? '?'} {l.tie ? '≈' : ''}
                {secText(t, lang, l.text)}
              </Glass>
            ))}
          </ol>
        )}
      </div>
      <aside className="b-side">
        <Countdown timer={view.timer} endsAt={runtime.timer.endsAt} clock={clock} size="board" beep />
        {buzzing && cur.buzzOpen && buzzAt && (
          <Glass variant="pill" hero className="b-light" role="status">
            {t('board.buzzersOpen')}
          </Glass>
        )}
        <Progress view={view} runtime={runtime} answered={cur.answered} testId="answered-count" />
      </aside>
      {cur.dailyDouble && (!cur.ddConfirmed || ddHold) && <DailyDouble player={ddPlayer} wager={cur.ddWager} />}
    </section>
  )
}
