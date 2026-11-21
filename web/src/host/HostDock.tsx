import type { ClientMsg, HostView, Runtime } from '@quiz/shared'
import type { ServerClock } from '../net/useServer'

/** Stub; Task 6 implements. */
export function HostDock(_p: { view: HostView; runtime: Runtime; send: (m: ClientMsg) => void; clock: ServerClock }): JSX.Element | null {
  return null
}
