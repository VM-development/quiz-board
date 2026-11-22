import type { PublicView, Runtime } from '@quiz/shared'
import { Glass } from '../glass/Glass'
import { useT } from '../i18n'
import type { ServerClock } from '../net/useServer'
import { Countdown } from '../ui/Countdown'
import { OptionGrid } from '../ui/OptionGrid'
import { boardMarks, Progress, SideView } from './ClueCard'
import { scorerOf } from './Podium'

/** Final round (spec §7): category and wagers, then the question under the timer, then each scorer's reveal. */
export function FinalStage({ view, runtime, clock, gameId }: { view: PublicView; runtime: Runtime; clock: ServerClock; gameId?: string }) {
  const f = view.final!
  const { t } = useT()
  const revealing = f.stage === 'reveal'
  // the answer and correct option stay hidden until every eligible scorer has a mark
  const allMarked = f.eligible.every((id) => id in f.marks)
  const correct = allMarked ? f.correctOptionId : null
  return (
    <section className="b-clue">
      <div className="b-clue-main">
        <Glass variant="card" hero className="b-card">
          <p className="b-card-head">{t('board.finalRound')}{f.question ? ` · ${f.category}` : ''}</p>
          {f.question ? <SideView side={f.question} gameId={gameId} className="b-q" /> : <p className="b-q b-final-cat">{f.category}</p>}
          {f.answer && allMarked && (
            <Glass variant="panel" className="inner b-answer">
              <SideView side={f.answer} gameId={gameId} className="b-a" />
            </Glass>
          )}
        </Glass>
        {f.options && (
          <OptionGrid
            options={f.options}
            marks={boardMarks(f.options, correct ? { [correct]: 'correct' } : {}, revealing && !!correct)}
            size="board"
            gameId={gameId}
          />
        )}
        {revealing && (
          <ul className="b-final-cards">
            {f.eligible.map((id) => {
              const s = scorerOf(view, id)
              const r = f.revealed[id]
              const a = r && 'answer' in r ? r.answer : undefined
              const answer = a === undefined ? '…' : (a?.text ?? f.options?.find((o) => o.id === a?.optionId)?.text ?? t('board.noAnswer'))
              const mark = f.marks[id]
              return (
                <Glass key={id} variant="tile" hero as="li" tint={s.color} className="b-final-card">
                  <b>{s.name}</b>
                  <span>{answer}</span>
                  <span>{t('board.wager', { wager: r?.wager ?? '…' })}</span>
                  {mark !== undefined && (
                    <span className="g-icon">
                      {mark ? `✓ ${t('board.correct')}` : `✗ ${t('board.wrong')}`}
                    </span>
                  )}
                </Glass>
              )
            })}
          </ul>
        )}
      </div>
      <aside className="b-side">
        <Countdown timer={view.timer} endsAt={runtime.timer.endsAt} clock={clock} size="board" beep />
        <Progress view={view} runtime={runtime} answered={f.stage === 'category' ? f.wagered : f.answered} among={f.eligible} />
      </aside>
    </section>
  )
}
