import { useRef, useState } from 'react'
import type { Option } from '@quiz/shared'
import { OptionGrid, type OptionMark } from '../ui/OptionGrid'
import type { ServerClock } from '../net/useServer'

/**
 * Tappable options. The pick is a timed press: pressAt is read first thing on pointerdown (capture), and the grid
 * locks locally at once and shows the choice as `mine`. A newer server error caused by the pick frees it again.
 */
// codes the server/guard can refuse a pick with (BuzzerHub.pick + guard choicePick)
const PICK_ERRORS = new Set(['not-shown', 'stale', 'no-clue', 'no-option', 'greyed', 'not-yours', 'locked-out', 'done', 'closed', 'already', 'not-locked', 'phase'])

export function OptionsPanel(p: {
  options: Option[]
  marks: Record<string, OptionMark>
  canPick: boolean
  gameId?: string
  clock: ServerClock
  error: { code: string } | null
  /** `pressAt` is server time; nothing is sent while the clock has not synced. */
  onPick: (optionId: string, pressAt: number) => void
}) {
  const [picked, setPicked] = useState<{ id: string; error: object | null } | null>(null)
  const sending = useRef(false) // same-tick guard: state alone lags behind a second pointerdown
  if (picked && p.error && p.error !== picked.error && PICK_ERRORS.has(p.error.code)) {
    sending.current = false
    setPicked(null) // a refusal of this pick: free the grid, and never show it as chosen (even once answers have closed)
  }
  const lockedId = picked?.id ?? null
  const marks: Record<string, OptionMark> = lockedId ? { ...p.marks, [lockedId]: 'mine' } : p.marks
  const pick = (id: string, t: number | null) => {
    if (sending.current || lockedId || !p.canPick || t === null || p.marks[id] === 'greyed') return
    sending.current = true
    setPicked({ id, error: p.error })
    p.onPick(id, t)
  }
  return (
    <div
      className="play-options"
      onPointerDownCapture={(e) => {
        const t = p.clock.now() // first thing in the handler
        if (e.button > 0) return
        const id = (e.target as HTMLElement).closest<HTMLElement>('[data-testid^="option-"]')?.dataset.testid?.slice(7)
        if (id) pick(id, t)
      }}
    >
      {/* click is only the keyboard / assistive fallback: pointerdown has already locked the grid */}
      <OptionGrid options={p.options} marks={marks} size="phone" gameId={p.gameId} disabled={!!lockedId || !p.canPick} onPick={(id) => pick(id, p.clock.now())} />
    </div>
  )
}
