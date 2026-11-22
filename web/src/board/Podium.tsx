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

const STEPS = [1, 0, 2] // row index of second, first, third from left
const HEIGHT: Record<number, number> = { 1: 60, 2: 45, 3: 35 } // by place, so ties stand level

/** Final standings: the top three on raised glass steps, the rest listed below (spec §7 Final round). */
export function Podium({ view }: { view: PublicView }) {
  const rows = standings(view.scores)
  const { t } = useT()
  const score = (id: string, n: number) => (
    <b className="b-podium-score" data-testid={`score-${id}`}>
      {n}
    </b>
  )
  return (
    <section className="b-podium" data-testid="podium">
      <Glass variant="pill" hero as="header" className="b-round">
        {t('board.standings')}
      </Glass>
      <ol className="b-steps">
        {STEPS.map((idx) => {
          const e = rows[idx]
          if (!e) return null
          const s = scorerOf(view, e.scorerId)
          return (
            <Glass key={e.scorerId} variant="tile" hero as="li" tint={s.color} className="b-step" style={{ height: `${HEIGHT[e.place] ?? 35}vh` }}>
              <span className="b-place">{e.place}</span>
              <span className="b-podium-name">{s.name}</span>
              {score(e.scorerId, e.score)}
            </Glass>
          )
        })}
      </ol>
      {rows.length > 3 && (
        <ol className="b-rest" start={4}>
          {rows.slice(3).map((e) => {
            const s = scorerOf(view, e.scorerId)
            return (
              <Glass key={e.scorerId} variant="pill" as="li" tint={s.color} className="b-rest-row">
                {e.place}. {s.name} {score(e.scorerId, e.score)}
              </Glass>
            )
          })}
        </ol>
      )}
    </section>
  )
}
