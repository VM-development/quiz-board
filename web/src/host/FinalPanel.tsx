import { finalSteps, type HostView, type Runtime, type StepId } from '@quiz/shared'
import { Glass } from '../glass/Glass'
import { useT } from '../i18n'
import type { ServerClock } from '../net/useServer'
import { OptionGrid } from '../ui/OptionGrid'
import { StepList, type StepDef } from './StepList'
import { Act, SideView, TimerControl, type Send } from './CluePanel'
import { scorerInfo } from './ScoresPanel'

/** Final round (spec §7): stages, then per scorer reveal answer → reveal wager → mark. The host sees everything first. */
export function FinalPanel({ view, runtime, send, clock, hideSecrets }: { view: HostView; runtime: Runtime; send: Send; clock: ServerClock; hideSecrets?: boolean }) {
  const { t } = useT()
  const { game, state, scores } = view
  const fin = game.final
  const f = state.final
  if (!fin || !f) return null
  const a = { view, send }
  const options = fin.options ?? []
  const letter = (id?: string) => {
    const i = options.findIndex((o) => o.id === id)
    return i < 0 ? '?' : `${String.fromCharCode(65 + i)}. ${options[i]!.text}`
  }
  const others = Object.keys(scores).filter((id) => !f.eligible.includes(id))
  const defs: Partial<Record<StepId, StepDef>> = {
    finalQuestion: { label: t('host.showQuestion'), hint: t('host.hint.finalQuestion'), cmd: { type: 'finalShowQuestion' }, testId: 'host-action-final-question' },
    closeAnswers: { label: <>{t('host.closeAnswers')} <kbd>A</kbd></>, hint: t('host.hint.closeAnswers'), cmd: { type: 'answersClose', reason: 'host' }, testId: 'host-action-close-answers' },
    finalJudge: { label: t('host.step.finalJudge'), hint: t('host.hint.finalJudge') },
    podium: { label: t('host.podium'), hint: t('host.hint.podium'), cmd: { type: 'showPodium' }, testId: 'host-action-podium' },
  }
  return (
    <Glass variant="panel" as="section" className="h-clue h-final" aria-label={t('host.final')}>
      <header className="h-clue-head">
        <b>{t('host.finalHead', { category: fin.category })}</b>
        <span className="muted">
          {t(`host.stage.${f.stage}`)}
          {f.closed && f.stage !== 'reveal' ? ` · ${t('host.answersClosed')}` : ''}
        </span>
      </header>
      <SideView game={game} side={fin.question} label={t('host.question')} />
      {!hideSecrets && <SideView game={game} side={fin.answer} label={t('host.answer')} />}
      {options.length > 0 && (
        <OptionGrid options={options} marks={Object.fromEntries(options.map((o) => [o.id, o.id === fin.correctOptionId && !hideSecrets ? 'correct' : 'idle']))} size="host" gameId={game.id} />
      )}
      {hideSecrets && (
        <details className="h-secrets">
          <summary>{t('host.peek')}</summary>
          <SideView game={game} side={fin.answer} label={t('host.answer')} />
          {fin.correctOptionId && <p><small className="muted">{t('host.correctOption')}</small> {letter(fin.correctOptionId)}</p>}
          <ul>
            {f.eligible.map((id) => {
              const ans = f.answers[id]
              return (
                <li key={id}>
                  {scorerInfo(state, id).name}: {t('host.wager')} {id in f.wagers ? f.wagers[id] : '…'} · {ans ? (ans.text ?? letter(ans.optionId)) : '…'}
                </li>
              )
            })}
          </ul>
        </details>
      )}
      <StepList view={view} send={send} steps={finalSteps(state)} defs={defs} other={<TimerControl view={view} send={send} runtime={runtime} clock={clock} />} />
      <table className="h-table h-final-table">
        <thead>
          <tr>
            <th>{t('host.player')}</th>
            <th>{t('host.wagerCol')}</th>
            <th>{t('host.answerCol')}</th>
            <th>{t('host.revealCol')}</th>
            <th>{t('host.markCol')}</th>
          </tr>
        </thead>
        <tbody>
          {f.eligible.map((id) => {
            const s = scorerInfo(state, id)
            const ans = f.answers[id]
            const rev = f.revealed[id]
            const mark = f.marks[id]
            return (
              <tr key={id}>
                <td className="name">
                  {s.name} <small className="muted">({scores[id] ?? 0})</small>
                </td>
                <td className="num">{id in f.wagers ? (hideSecrets ? t('host.in') : f.wagers[id]) : <span className="muted">{t('host.waiting')}</span>}</td>
                <td>{ans ? (hideSecrets ? t('host.in') : (ans.text ?? letter(ans.optionId))) : <span className="muted">{f.stage === 'category' ? '—' : t('host.waiting')}</span>}</td>
                <td className="h-row-acts">
                  <Act {...a} cmd={{ type: 'finalReveal', scorerId: id, step: 'answer' }} off={rev?.answer} testId={`final-reveal-answer-${id}`}>
                    {t(rev?.answer ? 'host.answerShown' : 'host.showAnswer')}
                  </Act>
                  <Act {...a} cmd={{ type: 'finalReveal', scorerId: id, step: 'wager' }} off={rev?.wager} testId={`final-reveal-wager-${id}`}>
                    {t(rev?.wager ? 'host.wagerShown' : 'host.showWager')}
                  </Act>
                </td>
                <td className="h-row-acts">
                  {mark !== undefined && <b>{t(mark ? 'host.markedCorrect' : 'host.markedWrong')}</b>}
                  <Act {...a} cmd={{ type: 'finalMark', scorerId: id, correct: true }} off={mark === true} testId={`final-mark-${id}-correct`} label={t('host.correct')}>
                    ✓
                  </Act>
                  <Act {...a} cmd={{ type: 'finalMark', scorerId: id, correct: false }} off={mark === false} testId={`final-mark-${id}-wrong`} label={t('host.wrong')}>
                    ✗
                  </Act>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {f.eligible.length === 0 && <p className="muted">{t('host.nobodyFinal')}</p>}
      {others.length > 0 && <p className="muted">{t('host.notPlaying', { names: others.map((id) => scorerInfo(state, id).name).join(', ') })}</p>}
    </Glass>
  )
}
