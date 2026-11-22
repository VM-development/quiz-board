import type { CSSProperties } from 'react'
import type { PublicView } from '@quiz/shared'
import { Glass } from '../glass/Glass'
import { useT } from '../i18n'
import { imageUrl } from './ImageZoom'

/** The round's categories and value tiles; played tiles are clear glass with the game's played image, if any (spec §7). */
export function Grid({ view }: { view: PublicView }) {
  const round = view.board.rounds[view.roundIndex]
  const { t } = useT()
  if (!round) return null
  const tileImg = imageUrl(view.board.gameId, view.board.playedImage)
  const rows = Math.max(0, ...round.categories.map((c) => c.clues.length))
  return (
    <>
      <Glass variant="pill" hero as="header" className="b-round">
        {round.name}
      </Glass>
      <div className="b-grid" style={{ '--cols': round.categories.length, '--rows': rows } as CSSProperties}>
        {round.categories.map((c, ci) => (
          <Glass key={c.id} variant="tile" className="b-cat" style={{ gridColumn: ci + 1, gridRow: 1 }}>
            {c.name}
          </Glass>
        ))}
        {round.categories.map((c, ci) =>
          c.clues.map((clue, ri) => {
            const played = view.played.includes(clue.id)
            return (
              <Glass
                key={clue.id}
                variant="tile"
                className={`b-tile${played ? ' played' : ''}`}
                data-testid={`tile-${clue.id}`}
                aria-label={played ? t('board.played') : undefined}
                style={{ gridColumn: ci + 1, gridRow: ri + 2 }}
              >
                {played ? tileImg && <img src={tileImg} alt="" /> : clue.value}
              </Glass>
            )
          }),
        )}
      </div>
    </>
  )
}
