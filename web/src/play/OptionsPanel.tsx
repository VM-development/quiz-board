import { useState } from 'react'
import type { Option } from '@quiz/shared'
import { OptionGrid, type OptionMark } from '../ui/OptionGrid'
import type { ServerClock } from '../net/useServer'

/**
 * Tappable options. The pick is a timed press: pressAt is read first thing on pointerdown (capture), and the grid
 * locks locally at once and shows the choice as `mine`. A newer server error frees it again (a refused pick).
 */
export function OptionsPanel(p: {
  options: Option[]
  marks: Record<string, OptionMark>
  canPick: boolean
  clock: ServerClock
  error: object | null
  /** `pressAt` is server time; nothing is sent while the clock has not synced. */
  onPick: (optionId: string, pressAt: number) => void
}) {
  const [picked, setPicked] = useState<{ id: string; error: object | null } | null>(null)
  const lockedId = picked && picked.error === p.error ? picked.id : null
  const marks: Record<string, OptionMark> = lockedId ? { ...p.marks, [lockedId]: 'mine' } : p.marks
  const pick = (id: string, t: number | null) => {
    if (lockedId || !p.canPick || t === null) return
    setPicked({ id, error: p.error })
    p.onPick(id, t)
  }
  return (
    <div
      className="play-options"
      onPointerDownCapture={(e) => {
        const t = p.clock.now() // first thing in the handler
        const id = (e.target as HTMLElement).closest<HTMLElement>('[data-testid^="option-"]')?.dataset.testid?.slice(7)
        if (id) pick(id, t)
      }}
    >
      {/* click is only the keyboard / assistive fallback: pointerdown has already locked the grid */}
      <OptionGrid options={p.options} marks={marks} size="phone" disabled={!!lockedId || !p.canPick} onPick={(id) => pick(id, p.clock.now())} />
    </div>
  )
}
