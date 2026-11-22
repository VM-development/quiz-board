import { useRef, type ReactNode } from 'react'
import { buzzLines, type BuzzEntry, type PublicPlayer } from '@quiz/shared'
import { Glass } from '../glass/Glass'
import { secText, useT } from '../i18n'
import { useFlip } from './flip'

export function BuzzPills(p: {
  queue: BuzzEntry[]
  players: PublicPlayer[]
  judgments: Record<string, boolean>
  showTies?: boolean
  testIds?: boolean
  children?: (e: BuzzEntry) => ReactNode
}) {
  const { t, lang } = useT()
  const ref = useRef<HTMLOListElement>(null)
  useFlip(ref)
  const lines = buzzLines(p.queue)
  return (
    <ol className="g-pills" ref={ref}>
      {p.queue.map((e, i) => {
        const line = lines[i]!
        const player = p.players.find((x) => x.id === e.playerId)
        const verdict = p.judgments[e.scorerId]
        return (
          <li key={e.playerId} data-flip={e.playerId} data-testid={p.testIds === false ? undefined : `buzz-pill-${e.playerId}`}>
            <Glass variant="pill" hero tint={player?.color} className="g-pill">
              <span>
                {i + 1}. {player?.name ?? '?'} {line.tie && p.showTies ? '≈' : ''}
                {secText(t, lang, line.text)}
              </span>
              {verdict !== undefined && (
                <span className="g-icon" aria-label={t(verdict ? 'common.correct' : 'common.wrong')}>
                  {verdict ? '✓' : '✗'}
                </span>
              )}
              {p.children?.(e)}
            </Glass>
          </li>
        )
      })}
    </ol>
  )
}
