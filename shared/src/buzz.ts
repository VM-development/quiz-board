import type { Id } from './types'

/** A press or pick claiming to be older than this (relative to when it arrived) is rejected. */
export const STALE_MS = 2000

export type PressVerdict =
  | { kind: 'ok'; at: number; reactionMs: number }
  | { kind: 'early'; at: number; lockUntil: number }
  | { kind: 'stale' }

/**
 * Judge a buzz (spec §5.4). Times are server milliseconds. A press can't have happened after it arrived,
 * so it is clamped to `recv`; one claiming to be over 2 s old is implausible; one before `openAt`
 * (or while buzzers are closed, `openAt === null`) is early and earns a lockout.
 */
export function judgePress(pressAt: number, recv: number, openAt: number | null, earlyLockoutMs: number): PressVerdict {
  const at = Math.min(pressAt, recv)
  if (at < recv - STALE_MS) return { kind: 'stale' }
  if (openAt === null || at < openAt) return { kind: 'early', at, lockUntil: at + earlyLockoutMs }
  return { kind: 'ok', at, reactionMs: at - openAt }
}

/** Milliseconds from options shown to a pick (spec §6.1), with the same clamp and staleness rules; null if not measurable. */
export function judgePick(pressAt: number, recv: number, optionsShownAt: number | null): number | null {
  const at = Math.min(pressAt, recv)
  if (optionsShownAt === null || at < recv - STALE_MS) return null
  return Math.max(0, at - optionsShownAt)
}

/** Lead before buzzers open: 1.2 × the worst recent RTT, clamped to 150–400 ms (spec §5.2). */
export function autoLeadMs(rtts: number[]): number {
  const worst = rtts.length ? Math.max(...rtts) : 0
  return Math.round(Math.min(400, Math.max(150, 1.2 * worst)))
}

export interface Timed {
  reactionMs: number
  uncertaintyMs: number
}

/** Two presses closer together than their combined clock uncertainty can't be told apart. */
export function isNearTie(a: Timed, b: Timed): boolean {
  return Math.abs(a.reactionMs - b.reactionMs) < a.uncertaintyMs + b.uncertaintyMs
}

/** A press that arrives after the current answerer was locked but would have beaten them (spec §5.4 step 5). */
export function isLatePress(locked: boolean, answerer: Timed | undefined, reactionMs: number): boolean {
  return locked && answerer !== undefined && reactionMs < answerer.reactionMs
}

/** "0.412 s" for #1, "+0.084 s" for the others (margin behind #1), with a near-tie flag against the entry above. */
export function buzzLines<T extends Timed & { playerId: Id }>(entries: T[]): { playerId: Id; text: string; tie: boolean }[] {
  const first = entries[0]
  return entries.map((e, i) => {
    if (i === 0) return { playerId: e.playerId, text: `${(e.reactionMs / 1000).toFixed(3)} s`, tie: false }
    const d = e.reactionMs - first!.reactionMs
    return { playerId: e.playerId, text: `${d < 0 ? '-' : '+'}${(Math.abs(d) / 1000).toFixed(3)} s`, tie: isNearTie(entries[i - 1]!, e) }
  })
}
