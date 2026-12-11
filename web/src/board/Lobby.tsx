import type { HostView, PublicView, Runtime } from '@quiz/shared'
import { Glass } from '../glass/Glass'
import { useT } from '../i18n'
import { Qr } from '../ui/Qr'

export function Lobby({ view, runtime }: { view: PublicView | HostView; runtime: Runtime }) {
  const { t } = useT()
  const wifi = runtime.wifi
  const players: { id: string; name: string; color: string }[] = view.role === 'host' ? view.state.players : view.players
  return (
    <main className="lobby">
      <Glass variant="pill" hero as="header" className="lobby-title">
        {t('board.title')}
      </Glass>
      {wifi && ( // the tip is about joining the Wi-Fi: nothing to say without that step (online)
        <Glass variant="pill" as="p" className="tip">
          {t('board.tip')}
        </Glass>
      )}
      <div className="qrs">
        {wifi && (
          <Glass variant="card" hero className="qr-card lobby-wifi" data-testid="lobby-wifi">
            <p className="lobby-step">1 · {t('board.joinWifi')}</p>
            <p className="lobby-wifi-line">
              {t('board.wifi')}: <b>{wifi.ssid}</b>
            </p>
            {wifi.password && (
              <p className="lobby-wifi-line">
                {t('board.password')}: <b>{wifi.password}</b>
              </p>
            )}
          </Glass>
        )}
        <Glass variant="card" hero as="figure" className="qr-card">
          <figcaption className="lobby-step">
            {wifi && '2 · '}
            {t('board.scan')}
          </figcaption>
          <Qr text={runtime.joinUrl} />
        </Glass>
      </div>
      <Glass variant="pill" className="url">
        {runtime.joinUrl} · {t('board.room')} <b>{runtime.roomCode}</b>
      </Glass>
      <ul className="players">
        {players.map((p) => (
          <Glass key={p.id} variant="pill" as="li" tint={p.color} className={runtime.connected.includes(p.id) ? 'on' : 'off'}>
            {p.name}
            {!runtime.connected.includes(p.id) && <span className="sr-only"> {t('board.offline')}</span>}
          </Glass>
        ))}
      </ul>
    </main>
  )
}
