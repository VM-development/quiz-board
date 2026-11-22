import { STATE_COLORS, type Option } from '@quiz/shared'
import { useT } from '../i18n'
import { Glass } from '../glass/Glass'
import { imageUrl } from '../board/ImageZoom'

export type OptionMark = 'idle' | 'mine' | 'greyed' | 'correct' | 'wrong'

export function OptionGrid(p: {
  options: Option[]
  marks: Record<string, OptionMark>
  onPick?: (id: string) => void
  disabled?: boolean
  distribution?: Record<string, { count: number; colors: string[] }>
  size: 'board' | 'phone' | 'host'
  /** Game id for option images (`images/x.svg` lives under `/games/<id>/`). */
  gameId?: string
}) {
  const { t } = useT()
  const max = Math.max(1, ...Object.values(p.distribution ?? {}).map((d) => d.count))
  const live = !!p.onPick && !p.disabled
  return (
    <div className={`g-options g-options--${p.size}`}>
      {p.options.map((o, i) => {
        const mark = p.marks[o.id] ?? 'idle'
        const dist = p.distribution?.[o.id]
        const src = imageUrl(p.gameId, o.image)
        const struck = mark === 'greyed' || mark === 'wrong'
        return (
          <div key={o.id} className={`g-option g-option--${mark}`}>
            <Glass
              variant={live ? 'button' : 'tile'}
              as={live ? 'button' : 'div'}
              hero
              pressable={live}
              tint={mark === 'correct' ? STATE_COLORS.good : undefined}
              data-testid={`option-${o.id}`}
              data-mark={mark}
              onClick={live ? () => p.onPick!(o.id) : undefined}
              className="g-option-face"
            >
              <b className="g-letter">{String.fromCharCode(65 + i)}</b>
              {src && <img className="g-option-img" src={src} alt="" />}
              <span className="g-option-text">{o.text}</span>
              {struck && (
                <span className="g-icon" aria-label={t(mark === 'wrong' ? 'common.wrong' : 'common.eliminated')}>
                  ✗
                </span>
              )}
              {dist && (
                <span className="g-dist">
                  {dist.count > 0 && <i className="g-bar" style={{ width: `${(dist.count / max) * 100}%` }} />}
                  {dist.count > 0 && <b className="g-count">{dist.count}</b>}
                  <span className="g-dots">
                    {dist.colors.map((c, j) => (
                      <i key={j} style={{ background: c }} />
                    ))}
                  </span>
                </span>
              )}
            </Glass>
          </div>
        )
      })}
    </div>
  )
}
