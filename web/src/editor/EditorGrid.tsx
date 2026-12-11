import type { CSSProperties } from 'react'
import { blankFinal, clueProblems, removeCategory, renameCategory, setFinal, type Game } from '@quiz/shared'
import { Glass } from '../glass/Glass'
import { useT } from '../i18n'
import { problemText } from './text'
import { hasContent } from './StructureBar'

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
  const { t, tp } = useT()
  const round = game.rounds[ri]!
  const rows = Math.max(0, ...round.categories.map((c) => c.clues.length))
  const finalProblems = game.final ? clueProblems(game.final) : []

  const delCategory = (ci: number) => {
    const c = round.categories[ci]!
    if (hasContent(c.clues) && !confirm(t('editor.confirmCategory', { name: c.name }))) return
    onChange(removeCategory(game, ri, ci))
  }
  const delFinal = () => {
    const f = game.final!
    if ((f.category.trim() || f.question.text.trim() || f.answer.text.trim()) && !confirm(t('editor.confirmFinal'))) return
    if (sel === 'final') onSelect(null)
    onChange(setFinal(game, undefined))
  }

  return (
    <Glass variant="panel" as="section" className="ed-board" aria-label={t('editor.board')}>
      <div className="ed-rounds" role="group" aria-label={t('editor.rounds')}>
        {game.rounds.map((r, i) => (
          <Glass key={r.id} variant="button" as="button" pressable aria-pressed={i === ri} className="ed-round" onClick={() => onRound(i)}>
            {r.name || t('editor.roundN', { n: i + 1 })}
          </Glass>
        ))}
      </div>
      <div className="ed-grid" style={{ '--cols': round.categories.length } as CSSProperties}>
        {round.categories.map((c, ci) => (
          <Glass key={c.id} variant="tile" className="ed-cat">
            <input
              aria-label={t('editor.categoryName', { n: ci + 1 })}
              data-testid={`editor-category-${ci}`}
              value={c.name}
              disabled={readOnly}
              onChange={(e) => onChange(renameCategory(game, ri, ci, e.target.value))}
            />
            {!readOnly && round.categories.length > 1 && (
              <Glass variant="button" as="button" pressable className="ed-x" aria-label={t('editor.removeCategoryN', { name: c.name || ci + 1 })} onClick={() => delCategory(ci)}>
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
                aria-label={`${c.name} ${x.value}${x.kind === 'choice' ? `, ${t('editor.tile.mc')}` : ''}${x.dailyDouble ? `, ${t('editor.tile.dd')}` : ''}${problems.length ? `, ${tp('editor.tile.problems', problems.length, { list: problems.map((p) => problemText(t, p)).join('; ') })}` : ''}`}
                onClick={() => onSelect(x.id)}
              >
                {x.value}
                <span className="ed-badges">
                  {x.dailyDouble && <small className="ed-badge" title={t('editor.tile.dd')}>{t('editor.badge.dd')}</small>}
                  {x.kind === 'choice' && <small className="ed-badge" title={t('editor.tile.mc')}>{t('editor.badge.mc')}</small>}
                  {problems.length > 0 && (
                    <small className="ed-badge ed-warn" title={problems.map((p) => problemText(t, p)).join('\n')} data-testid={`editor-warn-${x.id}`}>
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
              aria-label={`${game.final.category ? t('editor.finalCat', { category: game.final.category }) : t('editor.final')}${finalProblems.length ? `, ${tp('editor.tile.problems', finalProblems.length, { list: finalProblems.map((p) => problemText(t, p)).join('; ') })}` : ''}`}
              onClick={() => onSelect('final')}
            >
              {game.final.category ? t('editor.finalCat', { category: game.final.category }) : t('editor.final')}
              <span className="ed-badges">
                {game.final.kind === 'choice' && <small className="ed-badge" title={t('editor.tile.mc')}>{t('editor.badge.mc')}</small>}
                {finalProblems.length > 0 && (
                  <small className="ed-badge ed-warn" title={finalProblems.map((p) => problemText(t, p)).join('\n')} data-testid="editor-warn-final">
                    ! {finalProblems.length}
                  </small>
                )}
              </span>
            </Glass>
            <Glass variant="button" as="button" pressable level="danger" disabled={readOnly} onClick={delFinal}>
              {t('editor.removeFinal')}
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
            {t('editor.addFinal')}
          </Glass>
        )}
      </div>
    </Glass>
  )
}
