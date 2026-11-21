import { readPin } from '../host/pin'
import { useServer } from '../net/useServer'
import { errorText } from '../ui/errors'
import { Lobby } from './Lobby'

export function BoardPage({ host }: { host: boolean }) {
  const s = useServer(host ? 'host' : 'board', { pin: host ? readPin() : undefined })
  if (s.status === 'refused')
    return (
      <main className="center">
        <h1>{errorText(s.error?.code)}</h1>
      </main>
    )
  if (!s.view || !s.runtime)
    return (
      <main className="center">
        <p>Connecting…</p>
      </main>
    )
  const phase = s.view.role === 'host' ? s.view.state.phase : s.view.phase
  if (phase === 'lobby') return <Lobby view={s.view} runtime={s.runtime} />
  return (
    <main className="center">
      <h1>Game in progress</h1>
      <p className="muted">The game board arrives in the next milestone.</p>
    </main>
  )
}
