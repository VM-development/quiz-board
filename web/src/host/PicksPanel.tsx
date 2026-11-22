import { choiceModeOf, findClue, orderOptions, speedRanking, viewFor, type HostView, type PublicView } from '@quiz/shared'
import { Glass } from '../glass/Glass'
import { sec, secText, useT } from '../i18n'
import { Act, type Send } from './CluePanel'

/** Every pick on a choice clue with its automatic judgement and an override (spec §6.1). */
export function PicksPanel({ view, send }: { view: HostView; send: Send }) {
  const { t, lang } = useT()
  const { game, state } = view
  const run = state.current
  const clue = run ? findClue(game, run.clueId)?.clue : undefined
  if (!run || clue?.kind !== 'choice') return null
  const letters = new Map(orderOptions(clue.options ?? [], run.optionOrder).map((o, i) => [o.id, String.fromCharCode(65 + i)]))
  const name = (id: string) => state.players.find((p) => p.id === id)?.name ?? '?'
  const pub = viewFor(game, state, 'board') as PublicView
  const ranking = pub.current ? speedRanking(pub.current) : []
  const all = choiceModeOf(game, clue) === 'all'
  return (
    <Glass variant="panel" as="section" className="h-picks" aria-label={t('host.picks')}>
      <h2>
        {t('host.picks')} <small className="muted">{run.picks.length}{all && !run.answersClosed ? ` · ${t('host.answersOpen')}` : ''}</small>
      </h2>
      {run.picks.length === 0 && <p className="muted">{t('host.noPicks')}</p>}
      <table className="h-table">
        <tbody>
          {run.picks.map((p) => {
            const ok = run.judgments[p.scorerId]
            return (
              <tr key={p.playerId}>
                <td className="name">{name(p.playerId)}</td>
                <td>
                  <b>{letters.get(p.optionId) ?? '?'}</b>
                </td>
                <td className="num">{sec(t, lang, (p.elapsedMs / 1000).toFixed(3))}</td>
                <td>{ok === undefined ? <span className="muted">{t('host.pending')}</span> : t(ok ? 'host.isCorrect' : 'host.isWrong')}</td>
                <td>
                  {ok !== undefined && (
                    <Act view={view} send={send} cmd={{ type: 'judgeOverride', scorerId: p.scorerId, correct: !ok }} testId={`override-${p.scorerId}`}>
                      {t(ok ? 'host.markWrong' : 'host.markCorrect')}
                    </Act>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {ranking.length > 0 && (
        <ol className="h-ranking">
          {ranking.map((r) => (
            <li key={r.playerId}>
              {name(r.playerId)} {secText(t, lang, r.text)}
              {r.tie ? ' ≈' : ''}
            </li>
          ))}
        </ol>
      )}
    </Glass>
  )
}
