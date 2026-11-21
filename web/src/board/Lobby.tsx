import type { HostView, PublicView, Runtime } from '@quiz/shared'
import { Glass } from '../glass/Glass'
import { Qr } from '../ui/Qr'

export function Lobby({ view, runtime }: { view: PublicView | HostView; runtime: Runtime }) {
  const players: { id: string; name: string; color: string }[] = view.role === 'host' ? view.state.players : view.players
  return (
    <main className="lobby">
      <Glass variant="pill" hero as="header" className="lobby-title">
        Quiz Board
      </Glass>
      <Glass variant="pill" as="p" className="tip">
        Airplane mode on → Wi-Fi on → scan
      </Glass>
      <div className="qrs">
        {runtime.wifiQr && (
          <Glass variant="card" hero as="figure" className="qr-card">
            <Qr text={runtime.wifiQr} />
            <figcaption>1 · Join the Wi-Fi</figcaption>
          </Glass>
        )}
        <Glass variant="card" hero as="figure" className="qr-card">
          <Qr text={runtime.joinUrl} />
          <figcaption>{runtime.wifiQr ? '2 · ' : ''}Open the game</figcaption>
        </Glass>
      </div>
      <Glass variant="pill" className="url">
        {runtime.joinUrl} · Room <b>{runtime.roomCode}</b>
      </Glass>
      <ul className="players">
        {players.map((p) => (
          <Glass key={p.id} variant="pill" as="li" tint={p.color} className={runtime.connected.includes(p.id) ? 'on' : 'off'}>
            {p.name}
            {!runtime.connected.includes(p.id) && <span className="sr-only"> (offline)</span>}
          </Glass>
        ))}
      </ul>
    </main>
  )
}
