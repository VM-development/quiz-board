import { useState, type FormEvent } from 'react'
import type { ClientMsg, Runtime } from '@quiz/shared'

type HostRuntime = NonNullable<Runtime['host']>
type Security = 'WPA' | 'WEP' | 'nopass'

export function SettingsForm({ host, send }: { host: HostRuntime; send: (m: ClientMsg) => void }) {
  const st = host.settings
  const [ssid, setSsid] = useState(st.wifi?.ssid ?? '')
  const [password, setPassword] = useState(st.wifi?.password ?? '')
  const [security, setSecurity] = useState<Security>(st.wifi?.security ?? 'WPA')
  const [hidden, setHidden] = useState(st.wifi?.hidden ?? false)
  const [lanIp, setLanIp] = useState(host.lanIp)
  const [pin, setPin] = useState(st.hostPin ?? '')
  const [captive, setCaptive] = useState(st.captivePortal.enabled)
  const [online, setOnline] = useState(st.captivePortal.markOnlineAfterJoin)
  const [saved, setSaved] = useState(false)

  const save = (e: FormEvent) => {
    e.preventDefault()
    send({
      type: 'settings',
      patch: {
        lanIp,
        wifi: ssid.trim() ? { ssid: ssid.trim(), password: security === 'nopass' ? '' : password, security, hidden } : null,
        hostPin: pin.trim() || null,
        captivePortal: { enabled: captive, markOnlineAfterJoin: online },
      },
    })
    setSaved(true)
  }
  const changed = () => setSaved(false)

  return (
    <form className="settings" onSubmit={save} onChange={changed}>
      <h2>Settings</h2>
      <fieldset>
        <legend>Wi-Fi for the QR code</legend>
        <label>
          Network name
          <input value={ssid} onChange={(e) => setSsid(e.target.value)} />
        </label>
        <label>
          Password
          <input value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <label>
          Security
          <select value={security} onChange={(e) => setSecurity(e.target.value as Security)}>
            <option value="WPA">WPA/WPA2/WPA3</option>
            <option value="WEP">WEP</option>
            <option value="nopass">None</option>
          </select>
        </label>
        <label className="check">
          <input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} /> Hidden network
        </label>
      </fieldset>
      <fieldset>
        <legend>Network</legend>
        <label>
          Address in the QR code
          <select value={lanIp} onChange={(e) => setLanIp(e.target.value)}>
            {[...new Set([host.lanIp, ...host.lanIps])].map((ip) => (
              <option key={ip}>{ip}</option>
            ))}
          </select>
        </label>
        <label>
          Host PIN (lets other devices open the host screen)
          <input value={pin} inputMode="numeric" minLength={4} maxLength={32} onChange={(e) => setPin(e.target.value)} placeholder="none" />
        </label>
      </fieldset>
      <fieldset>
        <legend>Captive portal (experimental, applies after restarting the server)</legend>
        <label className="check">
          <input type="checkbox" checked={captive} onChange={(e) => setCaptive(e.target.checked)} /> Open the join page after the Wi-Fi scan
        </label>
        <label className="check">
          <input type="checkbox" checked={online} onChange={(e) => setOnline(e.target.checked)} /> Report "online" to phones that joined
        </label>
        <p className="muted">
          DNS: {host.captive.dns} · HTTP: {host.captive.http}
        </p>
      </fieldset>
      <button type="submit">{saved ? 'Saved' : 'Save settings'}</button>
    </form>
  )
}
