import { useState, type FormEvent } from 'react'
import { Glass } from '../glass/Glass'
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
  const [glassTier, setGlassTier] = useState<'auto' | 1 | 2 | 3>(st.glass.tier)
  const [highContrast, setHighContrast] = useState(st.glass.highContrast)
  const [theme, setTheme] = useState<'dark' | 'light'>(st.glass.theme)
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
        glass: { tier: glassTier, highContrast, theme },
      },
    })
    setSaved(true)
  }
  const changed = () => setSaved(false)

  return (
    <Glass variant="panel" as="form" className="settings" onSubmit={save} onChange={changed}>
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
      <fieldset>
        <legend>Look</legend>
        <label>
          Glass effect
          <select value={String(glassTier)} onChange={(e) => setGlassTier(e.target.value === 'auto' ? 'auto' : (Number(e.target.value) as 1 | 2 | 3))}>
            <option value="auto">Automatic (best this browser can do)</option>
            <option value="3">Refraction (Chrome)</option>
            <option value="2">Frosted</option>
            <option value="1">Solid (fastest)</option>
          </select>
        </label>
        <label className="check">
          <input type="checkbox" checked={highContrast} onChange={(e) => setHighContrast(e.target.checked)} /> High contrast (more opaque glass)
        </label>
        <label>
          Theme
          <select value={theme} onChange={(e) => setTheme(e.target.value as 'dark' | 'light')}>
            <option value="dark">Dark</option>
            <option value="light">Light</option>
          </select>
        </label>
      </fieldset>
      <Glass variant="button" as="button" type="submit" pressable hero>
        {saved ? 'Saved' : 'Save settings'}
      </Glass>
    </Glass>
  )
}
