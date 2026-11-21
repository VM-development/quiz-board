import { useEffect, useState } from 'react'
import type { ServerClock } from './useServer'

/** Server time, re-rendering every animation frame while `active`; null before the clock syncs. */
export function useServerNow(clock: ServerClock, active: boolean): number | null {
  const [now, setNow] = useState(() => clock.now())
  useEffect(() => {
    if (!active) return
    let raf = 0
    const tick = () => {
      setNow(clock.now())
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [clock, active])
  return now
}

/** True once server time has reached `t` (false while t is null or the clock is unsynced). One timer, no polling. */
export function useAt(t: number | null, clock: ServerClock): boolean {
  const [, bump] = useState(0)
  const now = clock.now()
  const reached = t !== null && now !== null && now >= t
  useEffect(() => {
    if (t === null || reached) return
    const n = clock.now()
    // not synced yet: check again soon; otherwise wake exactly at t
    const id = window.setTimeout(() => bump((x) => x + 1), n === null ? 100 : Math.max(0, t - n))
    return () => window.clearTimeout(id)
  })
  return reached
}
