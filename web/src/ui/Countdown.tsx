import { useEffect, useRef } from 'react'
import type { TimerState } from '@quiz/shared'
import { useServerNow } from '../net/useAt'
import type { ServerClock } from '../net/useServer'
import { Glass } from '../glass/Glass'
import { beep } from './beep'

const R = 45
const C = 2 * Math.PI * R

export function Countdown(p: { timer: TimerState; endsAt: number | null; clock: ServerClock; beep?: boolean; size?: 'board' | 'phone' | 'host' }) {
  const { timer, endsAt, clock } = p
  const running = timer.status === 'running'
  const now = useServerNow(clock, running)
  // reads remainingMs without needing it in the shared type yet (Task 1 adds it)
  const remainingMs = (timer as TimerState & { remainingMs?: number | null }).remainingMs ?? null
  const msLeft =
    timer.status === 'stopped' ? (remainingMs ?? 0) : timer.status === 'ended' ? 0 : endsAt !== null && now !== null ? Math.max(0, endsAt - now) : timer.durationMs
  const secs = Math.ceil(msLeft / 1000)
  const beeped = useRef(false)
  const prevMs = useRef<number | null>(null) // null until first render: an already-expired timer must not beep on mount
  useEffect(() => {
    const prev = prevMs.current
    prevMs.current = msLeft
    if (msLeft > 0) beeped.current = false
    else if (running && p.beep && prev !== null && prev > 0 && !beeped.current) {
      beeped.current = true
      beep()
    }
  })
  if (timer.status === 'idle') return null
  const frac = timer.durationMs > 0 ? Math.min(1, msLeft / timer.durationMs) : 0
  return (
    <Glass variant="pill" className={`g-countdown g-countdown--${p.size ?? 'board'}`} data-status={timer.status} role="timer" aria-label={`${secs} seconds left`}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle className="g-ring-track" cx="50" cy="50" r={R} />
        <circle className="g-ring" cx="50" cy="50" r={R} strokeDasharray={C} strokeDashoffset={C * (1 - frac)} />
      </svg>
      <span className="g-countdown-num">{secs}</span>
    </Glass>
  )
}
