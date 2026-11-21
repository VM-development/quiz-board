import { vi } from 'vitest'
import { playerById, type EventPayload, type Id, type Settings } from '@quiz/shared'
import { Log, testGame } from '../../shared/src/testing'
import { Buzzer } from './buzzer'
import { Flow } from './flow'

/**
 * A Buzzer and a Flow over an in-memory event log, wired like the hub (guarded append, buzzer then flow after each event),
 * with a manual server clock. Use with vi.useFakeTimers(). `connected` lists the scorer ids with a live socket.
 */
export function rig(settings: Partial<Settings> = {}, pre?: (l: Log) => void, start = true) {
  const l = new Log(testGame(settings)).join('Anna', 'Ben', 'Chris', 'Dan')
  if (start) l.host({ type: 'gameStart' })
  pre?.(l)
  let t = 10_000
  const connected: Id[] = []
  const after = () => {
    const e = l.events.at(-1)!
    b.afterEvent(e)
    flow.afterEvent(e)
  }
  const append = (by: string, p: EventPayload): string | null => {
    try {
      l.add(by, p)
    } catch (e) {
      return (e as Error).message.split(': ').pop() ?? 'error'
    }
    after()
    return null
  }
  const now = () => t
  const b: Buzzer = new Buzzer({ game: () => l.game, state: () => l.state, events: () => l.events, rtts: () => [40, 80], now, append })
  const flow: Flow = new Flow({
    game: () => l.game,
    state: () => l.state,
    events: () => l.events,
    append,
    connectedScorers: () => connected.filter((id) => playerById(l.state, id)), // like the hub: a removed player has no scorer
    optionsShownAt: () => b.optionsShownAt,
    now,
  })
  const undo = () => {
    l.undo()
    after()
  }
  return {
    l,
    b,
    flow,
    connected,
    append,
    host: (p: EventPayload) => append('host', p),
    undo,
    state: () => l.state,
    events: () => l.events,
    /** Move the server clock only (timers do not fire). */
    advance: (ms: number) => (t += ms),
    /** Move the server clock and fire due timers. */
    tick: (ms: number) => {
      t += ms
      vi.advanceTimersByTime(ms)
    },
    now,
  }
}
