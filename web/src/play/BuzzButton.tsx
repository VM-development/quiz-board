import { useEffect, useState, type CSSProperties } from 'react'
import type { ServerClock } from '../net/useServer'

interface Props {
  color: string
  /** Server time the buzzers arm; null while closed. Pressing before it still sends (and earns an early-buzz lockout). */
  openAt: number | null
  /** This phone's early-buzz lockout end (server time), if any. */
  lockedUntil: number | null
  /** Already buzzed this round. */
  pressed: boolean
  /** Overrides the text, e.g. "#2" or "You're answering". */
  label?: string
  disabled?: boolean
  clock: ServerClock
  onPress: (pressAt: number) => void
}

/** The phone's buzzer: arms exactly at `openAt` on the synced clock, records the press on pointerdown (spec §5.3). */
export function BuzzButton(p: Props) {
  const [, rerender] = useState(0)
  const now = p.clock.now()

  // wake up exactly when the button arms or a lockout ends; poll briefly until the clock has its first estimate
  useEffect(() => {
    const n = p.clock.now()
    const next = n === null ? [200] : [p.openAt, p.lockedUntil].filter((x): x is number => x !== null && x > n).map((x) => x - n + 5)
    if (!next.length) return
    const t = window.setTimeout(() => rerender((x) => x + 1), Math.min(...next))
    return () => window.clearTimeout(t)
  })

  const armed = now !== null && p.openAt !== null && now >= p.openAt
  const locked = now !== null && p.lockedUntil !== null && now < p.lockedUntil
  const text = p.label ?? (p.pressed ? 'Buzzed!' : locked ? 'Too early, wait' : armed ? 'BUZZ' : 'Get ready')

  const down = () => {
    if (p.disabled || p.pressed) return
    const t = p.clock.now()
    if (t === null) return
    navigator.vibrate?.(30) // Android only; iOS ignores it
    p.onPress(t)
  }

  return (
    <button
      className={`buzz${armed && !p.pressed && !locked ? ' armed' : ''}${locked ? ' locked' : ''}`}
      style={{ '--c': p.color } as CSSProperties}
      disabled={p.disabled}
      onPointerDown={down}
      onContextMenu={(e) => e.preventDefault()}
    >
      {text}
    </button>
  )
}
