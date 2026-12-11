import { useState, type FormEvent } from 'react'
import { Glass } from '../glass/Glass'
import { LANGS, type ClientMsg, type Lang, type Phase, type Runtime } from '@quiz/shared'
import { useT } from '../i18n'

type HostRuntime = NonNullable<Runtime['host']>

/** `ownServer` false = accounts on: Wi-Fi, network, host PIN and captive portal are the server's, so they are not shown. */
export function SettingsForm({ host, phase, send, ownServer }: { host: HostRuntime; phase: Phase; send: (m: ClientMsg) => void; ownServer: boolean }) {
  const { lang, t } = useT()
  const st = host.settings
  const [ssid, setSsid] = useState(st.wifi?.ssid ?? '')
  const [password, setPassword] = useState(st.wifi?.password ?? '')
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
      patch: ownServer
        ? {
            lanIp,
            wifi: ssid.trim() ? { ssid: ssid.trim(), password } : null,
            hostPin: pin.trim() || null,
            captivePortal: { enabled: captive, markOnlineAfterJoin: online },
            glass: { tier: glassTier, highContrast, theme },
          }
        : { glass: { tier: glassTier, highContrast, theme } },
    })
    setSaved(true)
  }
  const changed = () => setSaved(false)

  return (
    <Glass variant="panel" as="form" className="settings" onSubmit={save} onChange={changed}>
      <h2>{t('host.settings')}</h2>
      <label>
        {t('host.languageLabel')}
        {/* applies at once (all screens switch); the server refuses it outside the lobby with `locked-language` */}
        <select value={lang} disabled={phase !== 'lobby'} data-testid="host-language" onChange={(e) => send({ type: 'settings', patch: { language: e.target.value as Lang } })}>
          {LANGS.map((l) => (
            <option key={l} value={l}>
              {t(`common.lang.${l}`)}
            </option>
          ))}
        </select>
        {phase !== 'lobby' && <small className="muted">{t('host.languageLocked')}</small>}
      </label>
      {ownServer && (
        <>
          <fieldset>
            <legend>{t('host.wifi')}</legend>
            <label>
              {t('host.wifiName')}
              <input value={ssid} onChange={(e) => setSsid(e.target.value)} />
            </label>
            <label>
              {t('host.wifiPassword')}
              <input value={password} onChange={(e) => setPassword(e.target.value)} />
            </label>
          </fieldset>
          <fieldset>
            <legend>{t('host.network')}</legend>
            <label>
              {t('host.lanIp')}
              <select value={lanIp} onChange={(e) => setLanIp(e.target.value)}>
                {[...new Set([host.lanIp, ...host.lanIps])].map((ip) => (
                  <option key={ip}>{ip}</option>
                ))}
              </select>
            </label>
            <label>
              {t('host.hostPin')}
              <input value={pin} inputMode="numeric" minLength={4} maxLength={32} onChange={(e) => setPin(e.target.value)} placeholder={t('host.hostPinNone')} />
            </label>
          </fieldset>
          <fieldset>
            <legend>{t('host.captive')}</legend>
            <label className="check">
              <input type="checkbox" checked={captive} onChange={(e) => setCaptive(e.target.checked)} /> {t('host.captiveOpen')}
            </label>
            <label className="check">
              <input type="checkbox" checked={online} onChange={(e) => setOnline(e.target.checked)} /> {t('host.captiveOnline')}
            </label>
            <p className="muted">
              DNS: {t(`host.status.${host.captive.dns}`)} · HTTP: {t(`host.status.${host.captive.http}`)}
            </p>
          </fieldset>
        </>
      )}
      <fieldset>
        <legend>{t('host.look')}</legend>
        <label>
          {t('host.glass')}
          <select value={String(glassTier)} onChange={(e) => setGlassTier(e.target.value === 'auto' ? 'auto' : (Number(e.target.value) as 1 | 2 | 3))}>
            <option value="auto">{t('host.glassAuto')}</option>
            <option value="3">{t('host.glass3')}</option>
            <option value="2">{t('host.glass2')}</option>
            <option value="1">{t('host.glass1')}</option>
          </select>
        </label>
        <label className="check">
          <input type="checkbox" checked={highContrast} onChange={(e) => setHighContrast(e.target.checked)} /> {t('host.highContrast')}
        </label>
        <label>
          {t('host.theme')}
          <select value={theme} onChange={(e) => setTheme(e.target.value as 'dark' | 'light')}>
            <option value="dark">{t('host.themeDark')}</option>
            <option value="light">{t('host.themeLight')}</option>
          </select>
        </label>
      </fieldset>
      <Glass variant="button" as="button" type="submit" pressable hero>
        {saved ? t('host.saved') : t('host.saveSettings')}
      </Glass>
    </Glass>
  )
}
