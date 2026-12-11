import type { CSSProperties } from 'react'
import { standings, type PublicView } from '@quiz/shared'
import { Glass } from '../glass/Glass'
import { useT } from '../i18n'

/** Name and colour of a scorer: a team in team mode, else the player. */
export function scorerOf(view: PublicView, scorerId: string): { name: string; color: string } {
  const team = view.teams.find((t) => t.id === scorerId)
  if (team) return team
  const p = view.players.find((x) => x.scorerId === scorerId)
  return { name: p?.name ?? '?', color: p?.color ?? '#888888' }
}

/** Final standings (spec §7): every scorer in one table sorted by score, the winner on top. */
export function Podium({ view }: { view: PublicView }) {
  const rows = standings(view.scores)
  const { t } = useT()
  return (
    <section className="b-podium" data-testid="podium">
      <Glass variant="pill" hero as="header" className="b-round">
        {t('board.standings')}
      </Glass>
      <ol className="b-table" style={{ '--rows': rows.length } as CSSProperties}>
        {rows.map((e) => {
          const s = scorerOf(view, e.scorerId)
          const winner = e.place === 1
          return (
            <Glass key={e.scorerId} variant="tile" hero={winner} as="li" tint={s.color} className="b-row" data-winner={winner ? '' : undefined}>
              <span className="b-place">{e.place}</span>
              <span className="b-podium-name">{s.name}</span>
              <b className="b-podium-score" data-testid={`score-${e.scorerId}`}>
                {e.score}
              </b>
            </Glass>
          )
        })}
      </ol>
    </section>
  )
}
