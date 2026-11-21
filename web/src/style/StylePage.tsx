import { useState } from 'react'
import { PALETTES, PLAYER_COLORS, type BuzzEntry, type PublicPlayer, type TimerState } from '@quiz/shared'
import { Glass } from '../glass/Glass'
import type { ServerClock } from '../net/useServer'
import { BuzzPills } from '../ui/BuzzPills'
import { Countdown } from '../ui/Countdown'
import { OptionGrid, type OptionMark } from '../ui/OptionGrid'
import { ScoreStrip } from '../ui/ScoreStrip'
import { GlassShell, useGlass, type GlassSettings } from '../glass/GlassProvider'

// the style page has no server: a clock on performance.now() stands in
const clock: ServerClock = { now: () => performance.now(), uncertainty: () => 0 }
const players: PublicPlayer[] = ['Anna', 'Ben', 'Chris'].map((name, i) => ({ id: `p${i}`, name, color: PLAYER_COLORS[i * 4]!, scorerId: `p${i}` }))
const queue: BuzzEntry[] = [
  { playerId: 'p0', scorerId: 'p0', reactionMs: 412, uncertaintyMs: 20, late: false },
  { playerId: 'p1', scorerId: 'p1', reactionMs: 496, uncertaintyMs: 60, late: false },
  { playerId: 'p2', scorerId: 'p2', reactionMs: 722, uncertaintyMs: 20, late: false },
]
const options = ['Oxygen', 'Carbon dioxide', 'Nitrogen', 'Hydrogen', 'Helium'].map((text, i) => ({ id: `o${i}`, text }))
const marks: Record<string, OptionMark> = { o0: 'idle', o1: 'mine', o2: 'greyed', o3: 'correct', o4: 'wrong' }
const distribution = Object.fromEntries(options.map((o, i) => [o.id, { count: i + 1, colors: PLAYER_COLORS.slice(0, i + 1) as unknown as string[] }]))

function GameWidgets() {
  const [endsAt] = useState(() => performance.now() + 15000)
  return (
    <div className="style-game">
      <Countdown timer={{ status: 'running', durationMs: 15000, remainingMs: null }} endsAt={endsAt} clock={clock} size="board" />
      <Countdown timer={{ status: 'stopped', durationMs: 15000, remainingMs: 7000 } as TimerState} endsAt={null} clock={clock} size="host" />
      <BuzzPills queue={queue} players={players} judgments={{ p0: false }} showTies />
      <OptionGrid options={options} marks={marks} distribution={distribution} size="phone" />
      <OptionGrid options={options.slice(0, 2)} marks={{}} onPick={() => {}} size="phone" />
      <ScoreStrip players={players} teams={[]} teamMode={false} scores={{ p0: 400, p1: 0, p2: -200 }} highlight={['p0']} />
    </div>
  )
}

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
            <h2>Game widgets</h2>
          </Glass>
          <GameWidgets />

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
