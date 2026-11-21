import type { CSSProperties } from 'react'
import { blankFinal, clueProblems, removeCategory, renameCategory, setFinal, type Game } from '@quiz/shared'
import { Glass } from '../glass/Glass'
import { hasContent } from './StructureBar'

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`

/** The board as an editor (spec §8): round tabs, renamable categories, value tiles with badges, the final round tile. */
export function EditorGrid({ game, ri, sel, readOnly, onChange, onRound, onSelect }: {
  game: Game
  ri: number
  sel: string | null
  readOnly: boolean
  onChange: (g: Game) => void
  onRound: (ri: number) => void
  onSelect: (id: string | null) => void
}) {
  const round = game.rounds[ri]!
  const rows = Math.max(0, ...round.categories.map((c) => c.clues.length))
  const finalProblems = game.final ? clueProblems(game.final) : []

  const delCategory = (ci: number) => {
    const c = round.categories[ci]!
    if (hasContent(c.clues) && !confirm(`Remove the category "${c.name}" and its clues?`)) return
    onChange(removeCategory(game, ri, ci))
  }
  const delFinal = () => {
    const f = game.final!
    if ((f.category.trim() || f.question.text.trim() || f.answer.text.trim()) && !confirm('Remove the final round?')) return
    if (sel === 'final') onSelect(null)
    onChange(setFinal(game, undefined))
  }

  return (
    <Glass variant="panel" as="section" className="ed-board" aria-label="Board">
      <div className="ed-rounds" role="tablist" aria-label="Rounds">
        {game.rounds.map((r, i) => (
          <Glass key={r.id} variant="button" as="button" pressable role="tab" aria-selected={i === ri} className="ed-round" onClick={() => onRound(i)}>
            {r.name || `Round ${i + 1}`}
          </Glass>
        ))}
      </div>
      <div className="ed-grid" role="tabpanel" style={{ '--cols': round.categories.length } as CSSProperties}>
        {round.categories.map((c, ci) => (
          <Glass key={c.id} variant="tile" className="ed-cat">
            <input
              aria-label={`Category ${ci + 1} name`}
              data-testid={`editor-category-${ci}`}
              value={c.name}
              disabled={readOnly}
              onChange={(e) => onChange(renameCategory(game, ri, ci, e.target.value))}
            />
            {!readOnly && round.categories.length > 1 && (
              <Glass variant="button" as="button" pressable className="ed-x" aria-label={`Remove category ${c.name || ci + 1}`} onClick={() => delCategory(ci)}>
                ×
              </Glass>
            )}
          </Glass>
        ))}
        {Array.from({ length: rows }, (_, r) =>
          round.categories.map((c) => {
            const x = c.clues[r]
            if (!x) return <span key={`${c.id}-${r}`} />
            const problems = clueProblems(x)
            return (
              <Glass
                key={x.id}
                variant="tile"
                as="button"
                pressable
                className="ed-tile"
                aria-pressed={sel === x.id}
                data-testid={`editor-tile-${x.id}`}
                aria-label={`${c.name} ${x.value}${x.kind === 'choice' ? ', multiple choice' : ''}${x.dailyDouble ? ', Daily Double' : ''}${problems.length ? `, ${plural(problems.length, 'problem')}: ${problems.join('; ')}` : ''}`}
                onClick={() => onSelect(x.id)}
              >
                {x.value}
                <span className="ed-badges">
                  {x.dailyDouble && <small className="ed-badge">DD</small>}
                  {x.kind === 'choice' && <small className="ed-badge">MC</small>}
                  {problems.length > 0 && (
                    <small className="ed-badge ed-warn" title={problems.join('\n')} data-testid={`editor-warn-${x.id}`}>
                      ! {problems.length}
                    </small>
                  )}
                </span>
              </Glass>
            )
          }),
        )}
      </div>
      <div className="ed-row">
        {game.final ? (
          <>
            <Glass
              variant="tile"
              as="button"
              pressable
              className="ed-final"
              aria-pressed={sel === 'final'}
              data-testid="editor-final"
              aria-label={`Final round${game.final.category ? `: ${game.final.category}` : ''}${finalProblems.length ? `, ${plural(finalProblems.length, 'problem')}: ${finalProblems.join('; ')}` : ''}`}
              onClick={() => onSelect('final')}
            >
              Final round{game.final.category && `: ${game.final.category}`}
              <span className="ed-badges">
                {game.final.kind === 'choice' && <small className="ed-badge">MC</small>}
                {finalProblems.length > 0 && (
                  <small className="ed-badge ed-warn" title={finalProblems.join('\n')} data-testid="editor-warn-final">
                    ! {finalProblems.length}
                  </small>
                )}
              </span>
            </Glass>
            <Glass variant="button" as="button" pressable disabled={readOnly} onClick={delFinal}>
              Remove final round
            </Glass>
          </>
        ) : (
          <Glass
            variant="button"
            as="button"
            pressable
            disabled={readOnly}
            data-testid="editor-add-final"
            onClick={() => {
              onChange(setFinal(game, blankFinal()))
              onSelect('final')
            }}
          >
            Add final round
          </Glass>
        )}
      </div>
    </Glass>
  )
}
