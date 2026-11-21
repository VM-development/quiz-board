import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { FrameMonitor, GLASS_VARIANTS, glassAlpha, PALETTES, PLAYER_TINT, pickTier, THEMES, type AppSettings, type Palette, type Tier } from '@quiz/shared'
import { debugTier, detectEnv } from './env'
import { FpsOverlay } from './FpsOverlay'
import { GlassFilters } from './GlassFilters'
import { MeshBackground } from './MeshBackground'

export type GlassSettings = AppSettings['glass']
const DEFAULT: GlassSettings = { tier: 'auto', highContrast: false, theme: 'dark' }

interface GlassState {
  tier: Tier
  theme: GlassSettings['theme']
  highContrast: boolean
}
const GlassCtx = createContext<GlassState>({ tier: 2, theme: 'dark', highContrast: false })
export const useGlass = () => useContext(GlassCtx)

/**
 * Picks the glass tier (feature tests, host override, device cap, frame monitor), and applies tier, theme,
 * contrast and tint opacities to <html>. The tier attribute is set one frame after the SVG filters mount (spec §9.3).
 */
export function GlassProvider(props: { settings?: GlassSettings | null; maxTier?: Tier; fps?: boolean; children: ReactNode }) {
  const s = props.settings ?? DEFAULT
  const env = useMemo(detectEnv, [])
  const forced = useMemo(debugTier, [])
  const [cap, setCap] = useState<Tier>(3) // stepped down by the frame monitor; combined with props.maxTier below
  const [filtersReady, setFiltersReady] = useState(false)
  const tier: Tier = forced ?? pickTier(env, s.tier, Math.min(cap, props.maxTier ?? 3) as Tier)

  useEffect(() => {
    const id = requestAnimationFrame(() => setFiltersReady(true))
    return () => cancelAnimationFrame(id)
  }, [])

  useEffect(() => {
    const root = document.documentElement
    root.dataset.theme = s.theme
    root.dataset.contrast = s.highContrast ? 'high' : 'normal'
    if (filtersReady) root.dataset.glassTier = String(tier)
    const white = (o: number) => `rgba(255, 255, 255, ${o})`
    root.style.setProperty('--player-tint', `${PLAYER_TINT * 100}%`)
    root.style.setProperty('--sheen', white(THEMES[s.theme].sheen))
    root.style.setProperty('--glow', white(THEMES[s.theme].glow))
    for (const v of GLASS_VARIANTS) root.style.setProperty(`--glass-alpha-${v}`, `${Math.round(glassAlpha(s.theme, v, s.highContrast) * 100)}%`)
  }, [filtersReady, tier, s.theme, s.highContrast])

  // step down one tier when frames stay slow (never back up within a session); off when a tier is forced for measuring
  useEffect(() => {
    if (forced || tier === 1) return
    const m = new FrameMonitor()
    let last = performance.now()
    let raf = 0
    const tick = (t: number) => {
      if (m.push(t, t - last)) {
        const next = (tier - 1) as Tier
        console.info(`[glass] stepping down to tier ${next}`)
        setCap(next)
        return
      }
      last = t
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [tier, forced])

  return (
    <GlassCtx.Provider value={{ tier, theme: s.theme, highContrast: s.highContrast }}>
      <GlassFilters />
      {props.children}
      {props.fps && <FpsOverlay tier={tier} />}
    </GlassCtx.Provider>
  )
}

/** Page wrapper: glass provider + the moving mesh content layer. `?fps=1` shows the frame overlay anywhere. */
export function GlassShell(props: { settings?: GlassSettings | null; maxTier?: Tier; palette?: Palette; children: ReactNode }) {
  const fps = useMemo(() => new URLSearchParams(location.search).get('fps') === '1', [])
  return (
    <GlassProvider settings={props.settings} maxTier={props.maxTier} fps={fps}>
      <MeshBackground palette={props.palette ?? PALETTES[0]!} />
      {props.children}
    </GlassProvider>
  )
}
