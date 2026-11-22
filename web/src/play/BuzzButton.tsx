import { useEffect, useState } from 'react'
import { Glass } from '../glass/Glass'
import { useT } from '../i18n'
import { PRESS_MAX_AGE_MS, type ServerClock } from '../net/useServer'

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
  /** The latest server error (a new object each time): a refused press frees the button again. */
  error?: object | null
  disabled?: boolean
  clock: ServerClock
  onPress: (pressAt: number) => void
}

/** The phone's buzzer: arms exactly at `openAt` on the synced clock, records the press on pointerdown (spec §5.3). */
export function BuzzButton(p: Props) {
  const [, rerender] = useState(0)
  const { t } = useT()
  // the window this phone sent a press for: shows "Buzzed!" before the server confirms, and ignores double taps.
  // A new window, a new lockout (the server said early) or a new error (refused) makes it stale on its own,
  // and so does age: after PRESS_MAX_AGE_MS the phone no longer resends the press, so only the server's p.pressed counts.
  const [sent, setSent] = useState<{ openAt: number | null; lockedUntil: number | null; error: object | null; at: number } | null>(null)
  const now = p.clock.now()

  // wake up exactly when the button arms or a lockout ends; poll briefly until the clock has its first estimate
  useEffect(() => {
    const n = p.clock.now()
    const next = n === null ? [200] : [p.openAt, p.lockedUntil].filter((x): x is number => x !== null && x > n).map((x) => x - n + 5)
    if (sent && performance.now() - sent.at < PRESS_MAX_AGE_MS) next.push(sent.at + PRESS_MAX_AGE_MS - performance.now() + 5)
    if (!next.length) return
    const t = window.setTimeout(() => rerender((x) => x + 1), Math.min(...next))
    return () => window.clearTimeout(t)
  })

  const armed = now !== null && p.openAt !== null && now >= p.openAt
  const locked = now !== null && p.lockedUntil !== null && now < p.lockedUntil
  const error = p.error ?? null
  const pressed = p.pressed || (sent !== null && sent.openAt === p.openAt && sent.lockedUntil === p.lockedUntil && sent.error === error && performance.now() - sent.at < PRESS_MAX_AGE_MS)
  const text = p.label ?? (pressed ? t('phone.buzz.pressed') : locked ? t('phone.buzz.early') : armed ? t('phone.buzz.go') : t('phone.getReady'))

  const down = () => {
    const t = p.clock.now() // first thing: the press time
    if (p.disabled || pressed) return
    if (t === null) return
    navigator.vibrate?.(30) // Android only; iOS ignores it
    if (armed) setSent({ openAt: p.openAt, lockedUntil: p.lockedUntil, error, at: performance.now() })
    p.onPress(t)
  }

  return (
    <Glass
      variant="button"
      as="button"
      hero
      pressable
      data-testid="buzz-button"
      tint={p.color}
      className={`buzz${armed && !pressed && !locked ? ' armed' : ''}${locked ? ' locked' : ''}`}
      disabled={p.disabled}
      onPointerDown={down}
      onContextMenu={(e) => e.preventDefault()}
    >
      {text}
    </Glass>
  )
}
