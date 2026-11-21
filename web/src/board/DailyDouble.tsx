import type { PublicPlayer } from '@quiz/shared'
import { Glass } from '../glass/Glass'

/** Full-screen Daily Double splash: shown until the host confirms the wager, then briefly with the wager. */
export function DailyDouble({ player, wager }: { player: PublicPlayer | undefined; wager: number | null }) {
  return (
    <div className="b-dd" role="dialog" aria-label="Daily Double">
      <Glass variant="card" hero className="b-dd-card">
        <h1 className="b-dd-title">Daily Double</h1>
        {player && (
          <Glass variant="pill" hero tint={player.color} className="b-dd-name">
            {player.name}
          </Glass>
        )}
        {wager !== null && <p className="b-dd-wager">Wager {wager}</p>}
      </Glass>
    </div>
  )
}
