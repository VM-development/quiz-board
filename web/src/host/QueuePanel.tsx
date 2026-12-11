import { choiceModeOf, currentAnswerer, findClue, scorerOf, viewFor, type EventPayload, type HostView, type PublicView } from '@quiz/shared'
import { Glass } from '../glass/Glass'
import { BuzzPills } from '../ui/BuzzPills'
import { useT } from '../i18n'
import { Act, type Send } from './CluePanel'

/** `big`: this player is answering now, so judging them is the host's next action. */
function Judge({ view, send, playerId, big }: { view: HostView; send: Send; playerId: string; big?: boolean }) {
  const { t } = useT()
  const a = { view, send }
  const scorerId = scorerOf(view.game, view.state, playerId)
  const verdict = view.state.current?.judgments[scorerId]
  // an already-judged scorer is flipped with judgeOverride: `wrong` could reopen buzzers and clear the queue
  const cmd = (correct: boolean): EventPayload => (verdict === undefined ? { type: correct ? 'correct' : 'wrong', playerId } : { type: 'judgeOverride', scorerId, correct })
  return (
    <span className={`h-judge${big ? ' h-judge--big' : ''}`}>
      <Act {...a} cmd={cmd(true)} off={verdict === true} testId={`judge-correct-${playerId}`} label={t('host.correct')} {...(big ? { level: 'good' as const, size: 'big' as const } : {})}>
        ✓{big ? ` ${t('host.correct')}` : ''}
      </Act>
      <Act {...a} cmd={cmd(false)} off={verdict === false} testId={`judge-wrong-${playerId}`} label={t('host.wrong')} {...(big ? { level: 'bad' as const, size: 'big' as const } : {})}>
        ✗{big ? ` ${t('host.wrong')}` : ''}
      </Act>
    </span>
  )
}

/** Buzz order with judging (spec §5.4, §5.5); a Daily Double has no queue, so its player is judged here directly. */
export function QueuePanel({ view, send, testIds = true }: { view: HostView; send: Send; testIds?: boolean }) {
  const { t } = useT()
  const { game, state } = view
  const run = state.current
  const clue = run ? findClue(game, run.clueId)?.clue : undefined
  if (!run || !clue) return null
  if (!run.ddPlayerId && clue.kind === 'choice' && choiceModeOf(game, clue) === 'all') return null // no buzzing: PicksPanel instead
  const players = (viewFor(game, state, 'board') as PublicView).players
  if (run.ddPlayerId) {
    const p = players.find((x) => x.id === run.ddPlayerId)
    const verdict = run.judgments[scorerOf(game, state, run.ddPlayerId)]
    return (
      <Glass variant="panel" as="section" className="h-queue" aria-label={t('host.dd')}>
        <h2>{t('host.dd')}</h2>
        <Glass variant="pill" tint={p?.color} className="g-pill" data-testid={testIds ? `buzz-pill-${run.ddPlayerId}` : undefined}>
          <span>{p?.name ?? '?'}</span>
          {verdict !== undefined && <span className="g-icon">{verdict ? '✓' : '✗'}</span>}
          <Judge view={view} send={send} playerId={run.ddPlayerId} big={verdict === undefined} />
        </Glass>
      </Glass>
    )
  }
  const q = run.queue
  const answering = currentAnswerer(run)?.playerId
  return (
    <Glass variant="panel" as="section" className="h-queue" aria-label={t('host.buzzOrder')}>
      <h2>
        {t('host.buzzOrder')} {run.buzzOpen ? <small className="muted">· {t('host.buzzOpen')}</small> : null}
      </h2>
      {q.length === 0 ? (
        <p className="muted">{t(run.buzzOpen ? 'host.waitingBuzzes' : 'host.buzzersClosed')}</p>
      ) : (
        <BuzzPills queue={q} players={players} judgments={run.judgments} showTies testIds={testIds}>
          {(e) => {
            const i = q.indexOf(e)
            const prev = q[i - 1]
            const canSwap = prev && !(prev.scorerId in run.judgments) && !(e.scorerId in run.judgments)
            return (
              <>
                <small className="h-unc">±{t('host.ms', { n: Math.round(e.uncertaintyMs) })}</small>
                {e.late && <small className="h-badge">{t('host.late')}</small>}
                <Judge view={view} send={send} playerId={e.playerId} big={e.playerId === answering} />
                {canSwap && (
                  <Act
                    view={view}
                    send={send}
                    cmd={{ type: 'buzzSwap', a: prev.playerId, b: e.playerId }}
                    testId={`swap-${e.playerId}`}
                    label={t('host.swapWith', { name: players.find((x) => x.id === prev.playerId)?.name ?? t('host.swapAbove') })}
                  >
                    ⇅
                  </Act>
                )}
              </>
            )
          }}
        </BuzzPills>
      )}
    </Glass>
  )
}
