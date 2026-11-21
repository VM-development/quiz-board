import type { HostView, Runtime } from '@quiz/shared'
import { Glass } from '../glass/Glass'
import type { ServerClock } from '../net/useServer'
import { OptionGrid } from '../ui/OptionGrid'
import { Act, SideView, TimerControl, type Send } from './CluePanel'
import { scorerInfo } from './ScoresPanel'

const STAGE = { category: 'Category shown · wagers coming in', question: 'Question shown · answers coming in', reveal: 'Reveal' } as const

/** Final round (spec §7): stages, then per scorer reveal answer → reveal wager → mark. The host sees everything first. */
export function FinalPanel({ view, runtime, send, clock, hideSecrets }: { view: HostView; runtime: Runtime; send: Send; clock: ServerClock; hideSecrets?: boolean }) {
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
  return (
    <Glass variant="panel" as="section" className="h-clue h-final" aria-label="Final round">
      <header className="h-clue-head">
        <b>Final · {fin.category}</b>
        <span className="muted">
          {STAGE[f.stage]}
          {f.closed && f.stage !== 'reveal' ? ' · answers closed' : ''}
        </span>
      </header>
      <SideView game={game} side={fin.question} label="Question" />
      {!hideSecrets && <SideView game={game} side={fin.answer} label="Answer" />}
      {options.length > 0 && (
        <OptionGrid options={options} marks={Object.fromEntries(options.map((o) => [o.id, o.id === fin.correctOptionId && !hideSecrets ? 'correct' : 'idle']))} size="host" gameId={game.id} />
      )}
      {hideSecrets && (
        <details className="h-secrets">
          <summary>Show answer</summary>
          <SideView game={game} side={fin.answer} label="Answer" />
          {fin.correctOptionId && <p><small className="muted">Correct option</small> {letter(fin.correctOptionId)}</p>}
          <ul>
            {f.eligible.map((id) => {
              const ans = f.answers[id]
              return (
                <li key={id}>
                  {scorerInfo(state, id).name}: wager {id in f.wagers ? f.wagers[id] : '…'} · {ans ? (ans.text ?? letter(ans.optionId)) : '…'}
                </li>
              )
            })}
          </ul>
        </details>
      )}
      <div className="h-actions">
        <Act {...a} cmd={{ type: 'finalShowQuestion' }} testId="host-action-final-question">
          Show question
        </Act>
        <TimerControl view={view} send={send} runtime={runtime} clock={clock} />
        <Act {...a} cmd={{ type: 'answersClose', reason: 'host' }} testId="host-action-close-answers">
          Close answers <kbd>A</kbd>
        </Act>
        <Act {...a} cmd={{ type: 'showPodium' }} testId="host-action-podium">
          Podium
        </Act>
      </div>
      <table className="h-table h-final-table">
        <thead>
          <tr>
            <th>Player</th>
            <th>Wager</th>
            <th>Answer</th>
            <th>Reveal</th>
            <th>Mark</th>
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
                <td className="num">{id in f.wagers ? (hideSecrets ? 'in' : f.wagers[id]) : <span className="muted">waiting</span>}</td>
                <td>{ans ? (hideSecrets ? 'in' : (ans.text ?? letter(ans.optionId))) : <span className="muted">{f.stage === 'category' ? '—' : 'waiting'}</span>}</td>
                <td className="h-row-acts">
                  <Act {...a} cmd={{ type: 'finalReveal', scorerId: id, step: 'answer' }} off={rev?.answer} testId={`final-reveal-answer-${id}`}>
                    {rev?.answer ? 'Answer shown' : 'Show answer'}
                  </Act>
                  <Act {...a} cmd={{ type: 'finalReveal', scorerId: id, step: 'wager' }} off={rev?.wager} testId={`final-reveal-wager-${id}`}>
                    {rev?.wager ? 'Wager shown' : 'Show wager'}
                  </Act>
                </td>
                <td className="h-row-acts">
                  {mark !== undefined && <b>{mark ? 'correct' : 'wrong'}</b>}
                  <Act {...a} cmd={{ type: 'finalMark', scorerId: id, correct: true }} off={mark === true} testId={`final-mark-${id}-correct`} label="Correct">
                    ✓
                  </Act>
                  <Act {...a} cmd={{ type: 'finalMark', scorerId: id, correct: false }} off={mark === false} testId={`final-mark-${id}-wrong`} label="Wrong">
                    ✗
                  </Act>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {f.eligible.length === 0 && <p className="muted">Nobody has more than 0 points, so nobody plays the final.</p>}
      {others.length > 0 && <p className="muted">Not playing (0 points or less): {others.map((id) => scorerInfo(state, id).name).join(', ')}</p>}
    </Glass>
  )
}
