import type { Event } from './types'

/** Events that are never removed as a side effect of undoing something else. */
export const ROSTER_TYPES = new Set<string>([
  'playerJoin',
  'playerToken',
  'playerRename',
  'playerColor',
  'playerKick',
  'playerMerge',
  'playerReorder',
  'teamCreate',
  'teamAssign',
])

// ponytail: O(undos × events); event logs are hundreds of lines
export function undoneSeqs(events: Event[]): Set<number> {
  const undone = new Set<number>()
  for (const u of events) {
    if (u.type !== 'undo') continue
    undone.add(u.targetSeq)
    for (const e of events)
      if (e.seq > u.targetSeq && e.seq < u.seq && e.by !== 'host' && !ROSTER_TYPES.has(e.type)) undone.add(e.seq)
  }
  return undone
}

/** The latest host event that is not an undo and not already undone. */
export function undoTarget(events: Event[]): number | null {
  const undone = undoneSeqs(events)
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i]!
    if (e.by === 'host' && e.type !== 'undo' && !undone.has(e.seq)) return e.seq
  }
  return null
}
