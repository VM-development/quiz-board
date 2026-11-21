import { useState } from 'react'
import { PALETTES, PLAYER_COLORS } from '@quiz/shared'
import { Glass } from '../glass/Glass'
import { GlassShell, useGlass, type GlassSettings } from '../glass/GlassProvider'

function Readout() {
  const g = useGlass()
  return (
    <Glass variant="pill" className="style-readout">
      tier {g.tier} · {g.theme} · {g.highContrast ? 'high contrast' : 'normal contrast'}
    </Glass>
  )
}

/** Every glass variant on the moving mesh, with tier/theme/contrast/palette switches (spec §13 M4). */
export function StylePage() {
  const q = new URLSearchParams(location.search)
  const [settings, setSettings] = useState<GlassSettings>({
    tier: 'auto',
    highContrast: q.get('hc') === '1',
    theme: q.get('theme') === 'light' ? 'light' : 'dark',
  })
  const [palette, setPalette] = useState(Math.min(PALETTES.length - 1, Number(q.get('palette') ?? 0) || 0))
  const set = (p: Partial<GlassSettings>) => setSettings((s) => ({ ...s, ...p }))
  return (
    <GlassShell settings={settings} palette={PALETTES[palette]}>
      <main className="style-page">
        <Glass variant="panel" as="header" hero className="style-toolbar">
          <b>Glass style tile</b>
          <label>
            Tier
            <select value={String(settings.tier)} onChange={(e) => set({ tier: e.target.value === 'auto' ? 'auto' : (Number(e.target.value) as 1 | 2 | 3) })}>
              <option value="auto">Auto</option>
              <option value="3">3 · Refraction</option>
              <option value="2">2 · Frosted</option>
              <option value="1">1 · Solid</option>
            </select>
          </label>
          <label>
            Theme
            <select value={settings.theme} onChange={(e) => set({ theme: e.target.value as 'dark' | 'light' })}>
              <option value="dark">Dark</option>
              <option value="light">Light</option>
            </select>
          </label>
          <label className="check">
            <input type="checkbox" checked={settings.highContrast} onChange={(e) => set({ highContrast: e.target.checked })} /> High contrast
          </label>
          <label>
            Palette
            <select value={palette} onChange={(e) => setPalette(Number(e.target.value))}>
              {PALETTES.map((p, i) => (
                <option key={p.name} value={i}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <Readout />
        </Glass>

        <section className="style-grid">
          <Glass variant="pill" className="style-h">
            <h2>Tiles (frosted, like the 30 board tiles)</h2>
          </Glass>
          <div className="style-tiles">
            {[100, 200, 300, 400, 500].map((v) => (
              <Glass key={v} variant="tile" className="style-tile">
                {v}
              </Glass>
            ))}
            <Glass variant="tile" className="style-tile played" aria-label="played" />
          </div>

          <Glass variant="pill" className="style-h">
            <h2>Hero card</h2>
          </Glass>
          <Glass variant="card" hero className="style-card">
            <p className="muted">Science · 400</p>
            <p className="style-question">This force keeps the planets in orbit around the Sun.</p>
            <Glass variant="panel" className="inner">
              Concentric inner surface: radius = outer radius − padding
            </Glass>
          </Glass>

          <Glass variant="pill" className="style-h">
            <h2>Option buttons (hero)</h2>
          </Glass>
          <div className="style-options">
            {['A  Oxygen', 'B  Carbon dioxide', 'C  Nitrogen', 'D  Hydrogen'].map((o) => (
              <Glass key={o} variant="button" hero pressable as="button" type="button">
                {o}
              </Glass>
            ))}
          </div>

          <Glass variant="pill" className="style-h">
            <h2>Buzz pills (hero, player tinted)</h2>
          </Glass>
          <div className="style-pills">
            {['1. Anna 0.412 s', '2. Ben +0.084 s', '3. Chris +0.310 s'].map((t, i) => (
              <Glass key={t} variant="pill" hero tint={PLAYER_COLORS[i * 4]}>
                {t}
              </Glass>
            ))}
          </div>

          <Glass variant="pill" className="style-h">
            <h2>Score pills (every player colour)</h2>
          </Glass>
          <div className="style-pills">
            {PLAYER_COLORS.map((c, i) => (
              <Glass key={c} variant="pill" tint={c}>
                P{i + 1} · {(i + 1) * 100}
              </Glass>
            ))}
          </div>

          <Glass variant="pill" className="style-h">
            <h2>Panel</h2>
          </Glass>
          <Glass variant="panel" className="style-panel">
            <p>Panels hold forms and lists on the host screen.</p>
            <p className="muted">Muted text also reaches 4.5:1 against the worst backdrop.</p>
            <Glass variant="button" pressable as="button" type="button">
              A button
            </Glass>
          </Glass>
        </section>
      </main>
    </GlassShell>
  )
}
