import type { HostView, Runtime } from '@quiz/shared'
import { Glass } from '../glass/Glass'
import { useT } from '../i18n'
import type { ServerClock } from '../net/useServer'
import { CluePanel, type Send } from './CluePanel'
import { FinalPanel } from './FinalPanel'
import { HostGrid } from './HostGrid'
import { PicksPanel } from './PicksPanel'
import { QueuePanel } from './QueuePanel'
import { ScoresPanel } from './ScoresPanel'
import { useHostKeys } from './useHostKeys'

/** In-game host screen: grid on the left, the clue (or final) in the middle, queue/picks and scores on the right. */
export function GameControl({ view, runtime, send, clock }: { view: HostView; runtime: Runtime; send: Send; clock: ServerClock }) {
  useHostKeys(view, send)
  const { t } = useT()
  const { state } = view
  const p = { view, runtime, send, clock }
  return (
    <div className="h-game">
      <HostGrid view={view} send={send} />
      <div className="h-center">
        {state.phase === 'final' ? (
          <FinalPanel {...p} />
        ) : state.current ? (
          <CluePanel {...p} />
        ) : (
          <Glass variant="pill" as="p" className="h-idle">
            {t(state.phase === 'podium' ? 'host.idlePodium' : 'host.idlePick')}
          </Glass>
        )}
      </div>
      <div className="h-side-col">
        <QueuePanel view={view} send={send} />
        <PicksPanel view={view} send={send} />
        <ScoresPanel view={view} runtime={runtime} send={send} />
      </div>
    </div>
  )
}
