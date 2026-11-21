import { Glass } from '../glass/Glass'
import { buzzLines, type ClientMsg, type Runtime, type State } from '@quiz/shared'

/** Lobby tool: everyone presses; the host sees each phone's timing quality and the press order (spec §5.6). Nothing is scored. */
export function BuzzerTest({ state, rt, send }: { state: State; rt: Runtime; send: (m: ClientMsg) => void }) {
  const test = rt.buzzTest
  const health = rt.host?.health ?? {}
  const name = (id: string) => state.players.find((p) => p.id === id)?.name ?? 'Unknown'
  const action = (a: 'on' | 'off' | 'arm') => send({ type: 'buzzTest', action: a })
  return (
    <Glass variant="panel" as="section" className="buzzer-test">
      <h2>Buzzer test</h2>
      <p className="muted">Everyone presses their buzzer. Check each phone's timing before the game.</p>
      <div className="row">
        {!test ? (
          <Glass variant="button" as="button" pressable onClick={() => action('on')}>
            Start buzzer test
          </Glass>
        ) : (
          <>
            <Glass variant="button" as="button" pressable onClick={() => action('arm')}>
              {test.openAt === null ? 'Open buzzers' : 'New round'}
            </Glass>
            <Glass variant="button" as="button" pressable onClick={() => action('off')}>
              End test
            </Glass>
          </>
        )}
      </div>
      <table className="health-table">
        <thead>
          <tr>
            <th>Player</th>
            <th>Round trip</th>
            <th>Jitter</th>
            <th>Uncertainty</th>
            <th>Clock drift (30 s)</th>
          </tr>
        </thead>
        <tbody>
          {state.players.map((p) => {
            const h = health[p.id]
            return (
              <tr key={p.id}>
                <td>{p.name}</td>
                {h ? (
                  <>
                    <td>{h.rttMs} ms</td>
                    <td>{h.jitterMs} ms</td>
                    <td>±{h.uncertaintyMs} ms</td>
                    <td>{h.offsetSpreadMs} ms</td>
                  </>
                ) : (
                  <td colSpan={4} className="muted">
                    no data yet
                  </td>
                )}
              </tr>
            )
          })}
        </tbody>
      </table>
      {test && test.presses.length > 0 && (
        <ol className="order">
          {buzzLines(test.presses).map((l) => (
            <li key={l.playerId}>
              <b>{name(l.playerId)}</b> {l.text}
              {l.tie ? ' ≈' : ''}
            </li>
          ))}
        </ol>
      )}
    </Glass>
  )
}
