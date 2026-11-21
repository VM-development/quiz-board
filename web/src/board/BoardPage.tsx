import type { ReactNode } from 'react'
import { paletteForRound } from '@quiz/shared'
import { Glass } from '../glass/Glass'
import { GlassShell } from '../glass/GlassProvider'
import { readPin } from '../host/pin'
import { useServer } from '../net/useServer'
import { errorText } from '../ui/errors'
import { Lobby } from './Lobby'

export function BoardPage({ host }: { host: boolean }) {
  const s = useServer(host ? 'host' : 'board', { pin: host ? readPin() : undefined })
  const roundIndex = s.view ? (s.view.role === 'host' ? s.view.state.roundIndex : s.view.roundIndex) : 0
  const shell = (node: ReactNode) => (
    <GlassShell settings={s.runtime?.glass} palette={paletteForRound(roundIndex)}>
      {node}
    </GlassShell>
  )
  if (s.status === 'refused')
    return shell(
      <main className="center">
        <Glass variant="card">
          <h1>{errorText(s.error?.code)}</h1>
        </Glass>
      </main>,
    )
  if (!s.view || !s.runtime)
    return shell(
      <main className="center">
        <Glass variant="pill" as="p">
          Connecting…
        </Glass>
      </main>,
    )
  const phase = s.view.role === 'host' ? s.view.state.phase : s.view.phase
  if (phase === 'lobby') return shell(<Lobby view={s.view} runtime={s.runtime} />)
  return shell(
    <main className="center">
      <Glass variant="card" hero>
        <h1>Game in progress</h1>
        <p className="muted">The game board arrives in the next milestone.</p>
      </Glass>
    </main>,
  )
}
