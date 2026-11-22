import type { PublicPlayer } from '@quiz/shared'
import { Glass } from '../glass/Glass'
import { useT } from '../i18n'

/** Full-screen Daily Double splash: shown until the host confirms the wager, then briefly with the wager. */
export function DailyDouble({ player, wager }: { player: PublicPlayer | undefined; wager: number | null }) {
  const { t } = useT()
  return (
    <div className="b-dd" role="dialog" aria-label={t('board.dailyDouble')}>
      <Glass variant="card" hero className="b-dd-card">
        <h1 className="b-dd-title">{t('board.dailyDouble')}</h1>
        {player && (
          <Glass variant="pill" hero tint={player.color} className="b-dd-name">
            {player.name}
          </Glass>
        )}
        {wager !== null && <p className="b-dd-wager">{t('board.wager', { wager })}</p>}
      </Glass>
    </div>
  )
}
