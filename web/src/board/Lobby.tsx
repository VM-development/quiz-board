import type { CSSProperties } from 'react'
import type { HostView, PublicView, Runtime } from '@quiz/shared'
import { Qr } from '../ui/Qr'

export function Lobby({ view, runtime }: { view: PublicView | HostView; runtime: Runtime }) {
  const players: { id: string; name: string; color: string }[] = view.role === 'host' ? view.state.players : view.players
  return (
    <main className="lobby">
      <h1>Quiz Board</h1>
      <p className="tip">Airplane mode on → Wi-Fi on → scan</p>
      <div className="qrs">
        {runtime.wifiQr && (
          <figure>
            <Qr text={runtime.wifiQr} />
            <figcaption>1 · Join the Wi-Fi</figcaption>
          </figure>
        )}
        <figure>
          <Qr text={runtime.joinUrl} />
          <figcaption>{runtime.wifiQr ? '2 · ' : ''}Open the game</figcaption>
        </figure>
      </div>
      <p className="url">{runtime.joinUrl}</p>
      <p className="room">
        Room <b>{runtime.roomCode}</b>
      </p>
      <ul className="players">
        {players.map((p) => (
          <li key={p.id} className={runtime.connected.includes(p.id) ? 'on' : 'off'} style={{ '--c': p.color } as CSSProperties}>
            {p.name}
          </li>
        ))}
      </ul>
    </main>
  )
}
