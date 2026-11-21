import type { ClientMsg, HostView, Runtime } from '@quiz/shared'
import { Glass } from '../glass/Glass'
import type { ServerClock } from '../net/useServer'
import { Act, CluePanel } from './CluePanel'
import { FinalPanel } from './FinalPanel'
import { HostGrid } from './HostGrid'
import { PicksPanel } from './PicksPanel'
import { QueuePanel } from './QueuePanel'
import { useHostKeys } from './useHostKeys'
import './host.css'

/** Host controls docked over the board on `/board?host=1` (single screen): the board's own grid isn't clickable, so the mini grid comes along. */
export function HostDock({ view, runtime, send, clock }: { view: HostView; runtime: Runtime; send: (m: ClientMsg) => void; clock: ServerClock }) {
  useHostKeys(view, send)
  const { state } = view
  const p = { view, runtime, send, clock }
  return (
    <details className="h-dock">
      <summary>
        <Glass variant="pill" as="span">
          Host
        </Glass>
      </summary>
      <div className="h-dock-body">
        {state.phase === 'lobby' ? (
          <Act view={view} send={send} cmd={{ type: 'gameStart' }} testId="host-action-start">
            Start game
          </Act>
        ) : state.phase === 'final' ? (
          <FinalPanel {...p} hideSecrets />
        ) : state.current ? (
          <>
            <CluePanel {...p} hideSecrets />
            <QueuePanel view={view} send={send} testIds={false} />
            <details className="h-secrets">
              <summary>Show answer</summary>
              <PicksPanel view={view} send={send} />
            </details>
          </>
        ) : (
          <HostGrid view={view} send={send} testIds={false} />
        )}
      </div>
    </details>
  )
}
