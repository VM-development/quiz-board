import type { PublicPlayer, Team } from '@quiz/shared'
import { Glass } from '../glass/Glass'
import { useT } from '../i18n'

export function ScoreStrip(p: {
  players: PublicPlayer[]
  teams: Team[]
  teamMode: boolean
  scores: Record<string, number>
  highlight?: string[]
  /** By scorer: answered right (✓) or wrong (✗); shown once the answer is revealed. */
  marks?: Record<string, boolean>
  onScoreClick?: (scorerId: string) => void
}) {
  const items = p.teamMode
    ? [
        ...p.teams
          .map((t) => ({ id: t.id, name: t.name, color: t.color, sub: p.players.filter((x) => x.teamId === t.id).map((x) => x.name).join(', ') }))
          .filter((t) => t.sub),
        // teamless players score on their own
        ...p.players.filter((x) => !x.teamId).map((x) => ({ id: x.scorerId, name: x.name, color: x.color, sub: '' })),
      ]
    : p.players.map((x) => ({ id: x.scorerId, name: x.name, color: x.color, sub: '' }))
  const { t } = useT()
  const mark = (id: string) => p.marks?.[id]
  return (
    <div className="g-scores">
      {items.map((it) => (
        <Glass
          key={it.id}
          variant="pill"
          tint={it.color}
          className="g-score"
          data-highlight={p.highlight?.includes(it.id) ? '' : undefined}
          as={p.onScoreClick ? 'button' : 'div'}
          pressable={!!p.onScoreClick}
          onClick={p.onScoreClick ? () => p.onScoreClick!(it.id) : undefined}
        >
          <span className="g-score-name">{it.name}</span>
          {mark(it.id) !== undefined && (
            <span className="g-icon g-score-mark" data-testid={`mark-${it.id}`} data-right={mark(it.id) ? '' : undefined} aria-label={t(mark(it.id) ? 'common.correct' : 'common.wrong')}>
              {mark(it.id) ? '✓' : '✗'}
            </span>
          )}
          <b data-testid={`score-${it.id}`} className="g-score-val">
            {p.scores[it.id] ?? 0}
          </b>
          {it.sub && <small className="g-score-sub">{it.sub}</small>}
        </Glass>
      ))}
    </div>
  )
}
