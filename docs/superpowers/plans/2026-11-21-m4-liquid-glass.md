# M4 Liquid Glass Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give Quiz Board its Apple Liquid Glass–inspired look (spec §9). M4 delivers:
- a vivid, slowly moving mesh-gradient content layer
- one `<Glass>` component with variants tile, card, pill, button and panel, which picks a rendering tier at runtime:
  - **3:** SVG lens refraction in Chromium, on hero surfaces only
  - **2:** frosted blur
  - **1:** solid
- filters mounted before the tier is enabled
- an automatic step-down when frames get slow
- a provable 4.5:1 text contrast against the worst backdrop, with a High-contrast option
- bundled Inter
- a `/style` page showing every variant
- host settings for tier, contrast and theme
- the existing lobby, phone and host screens restyled in glass
- fps measured in Chrome at 1080p and 4K for every tier

**Architecture:**
- **`shared/`** holds the pure parts, so they're unit-tested:
  - theme tokens (glass base, text colours, tint opacity per variant), round palettes and player colours (`theme.ts`)
  - WCAG maths (`contrast.ts`)
  - the frame-time monitor and step-down rule (`frames.ts`)
  - the tier decision (`tier.ts`)
- **`web/src/glass/`** holds the browser parts: environment detection, the `GlassProvider` (applies the tier, theme and contrast to `<html>` after mounting the SVG filters, runs the frame monitor), `GlassFilters`, `Glass`, `MeshBackground`, `FpsOverlay` and `GlassShell`. All styling is in `glass.css`.
- **The host's glass settings** (`AppSettings.glass`) travel to every screen in `Runtime.glass`.

**Tech Stack:** React 18, CSS (`backdrop-filter`, `color-mix`, `linear()` springs), SVG `feDisplacementMap`, `@fontsource/inter` (bundled offline), Playwright driving the installed Google Chrome (`channel: 'chrome'`, no browser download) for fps measurement. Vitest for the shared logic.

**Spec:** `docs/superpowers/specs/2026-11-21-quiz-board-design.md` §9 (and §13 M4). **Builds on:** M1–M3 on `main`.

## Global Constraints

- Node 22 is keg-only. **Start every shell command with `export PATH=/opt/homebrew/opt/node@22/bin:$PATH;`**.
- **Never detect the browser by UA string.**
  - Tier 3 requires both `CSS.supports('backdrop-filter','url(#x) blur(1px)')` and `'userAgentData' in navigator`.
  - Tier 2 requires `backdrop-filter` or `-webkit-backdrop-filter` blur support.
  - `prefers-reduced-transparency: reduce` forces tier 1.
  - The host override (Auto/3/2/1) can lower the detected tier but never raise it.
  - Phones cap at tier 2.
  - The frame monitor caps the tier lower after a sustained slowdown.
- **Tier 3 applies to hero surfaces only** (the `hero` prop): the clue card, options, buzz pills, toolbar, and the M4 hero uses listed in Task 3. Board tiles use tier 2.
- **Filters before tier:** `GlassFilters` renders first, and the `data-glass-tier` attribute is set on the animation frame after mount. Before that, frosted (tier 2) styling applies.
- **Frame monitor:**
  - If the p75 frame time over the last 1 s is above 20 ms continuously for 2 s, step down one tier and log `[glass] stepping down to tier N`.
  - It never steps back up within a session.
  - It is disabled when a `?tier=` debug override is in the URL.
- **Contrast:**
  - Text on glass must reach at least **4.5:1** against the worst backdrop: pure white behind dark-theme glass, and pure black behind light-theme glass.
  - Proven by a unit test covering every theme × variant × high-contrast setting, and every player colour tinted at 25%.
  - Tint opacity: dark 0.70, light 0.62.
  - High contrast adds 0.25, capped at 0.94.
  - Text colours: dark `#ffffff` with muted `#d7dce5`; light `#0b0d12` with muted `#2a3140`.
- **Fonts:** `-apple-system, BlinkMacSystemFont, 'Inter', system-ui, 'Segoe UI', Roboto, sans-serif`. That gives SF on Apple devices and Inter (bundled with `@fontsource/inter`, weights 500/600/700/800) elsewhere. No font CDN.
- **Shapes:**
  - Radii: tile 22 px, card 36 px, panel 28 px, pill and button 999 px.
  - Concentric radii: an `.inner` element inside a glass surface gets `max(0, r − pad)`.
- **Motion:**
  - Springs use CSS `linear()`, and glass squishes to `scale(0.97, 0.95)` on press.
  - The mesh drifts slowly.
  - `prefers-reduced-motion` turns off the mesh animation and the squish.
- **Themes:** dark by default, light optional. The host settings are tier, high contrast and theme.
- No Apple logos, icons or assets, and no show branding. No emojis.
- Commit after each task with a message ending in `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Stage files by name; never `git add -A`.

## File Structure

```
shared/src/theme.ts         ThemeName, GlassVariant, THEMES, glassAlpha, PLAYER_COLORS, PLAYER_TINT, PALETTES, paletteForRound   [T1]
shared/src/contrast.ts      hexToRgb, luminance, contrastRatio, over, mix                                                      [T1]
shared/src/frames.ts        percentile, FrameMonitor                                                                            [T1]
shared/src/tier.ts          Tier, TierEnv, pickTier                                                                             [T1]
shared/src/{theme,contrast,frames,tier}.test.ts                                                                                  [T1]
shared/src/protocol.ts      SettingsPatch.glass, Runtime.glass                                                                  [T1]
server/src/hub.ts           runtime glass, settings patch glass                                                                 [T1]
web/src/ui/colors.ts        re-export PLAYER_COLORS from shared                                                                 [T1]
web/src/glass/env.ts        detectEnv(), debugTier()                                                                           [T2]
web/src/glass/GlassProvider.tsx  provider + useGlass + GlassShell                                                              [T2]
web/src/glass/GlassFilters.tsx   hidden SVG lens filters (one per variant)                                                      [T2]
web/src/glass/Glass.tsx     the component                                                                                       [T2]
web/src/glass/MeshBackground.tsx                                                                                               [T2]
web/src/glass/FpsOverlay.tsx  overlay + window.__quizFrames                                                                     [T2]
web/src/glass/glass.css                                                                                                          [T2]
web/src/style/StylePage.tsx  /style tile page                                                                                   [T2]
web/src/main.tsx            fonts, glass.css, /style route                                                                     [T2]
web/src/board/{Lobby,BoardPage}.tsx, web/src/play/{PlayPage,BuzzButton}.tsx, web/src/host/{HostPage,SettingsForm,BuzzerTest}.tsx, web/src/app.css   restyled  [T3]
e2e/fps.ts, package.json (@playwright/test, "fps" script), docs/perf/glass-fps.md                                              [T4]
```

## Execution order

T1 → T2 → **T3 and T4 in parallel** (T3 owns the screen files; T4 owns `e2e/`, the root `package.json` and `docs/perf/`) → T5, the controller's browser check and fps run.

---

### Task 1: Theme tokens, contrast proof, frame monitor, tier rule, glass settings plumbing

**Files:**
- Create: `shared/src/theme.ts`, `shared/src/contrast.ts`, `shared/src/frames.ts`, `shared/src/tier.ts`, and their `*.test.ts`
- Modify:
  - `shared/src/index.ts` (append exports for theme, contrast, frames and tier)
  - `shared/src/protocol.ts`, `shared/src/protocol.test.ts`
  - `server/src/hub.ts`, `server/src/server.test.ts`
  - `web/src/ui/colors.ts`

**Interfaces:**
- Produces from `theme.ts`:
  - `ThemeName = 'dark'|'light'`
  - `GlassVariant = 'tile'|'card'|'pill'|'button'|'panel'`
  - `GLASS_VARIANTS`
  - `THEMES: Record<ThemeName, { text; muted; base; worstBackdrop; page; alpha: Record<GlassVariant, number> }>`
  - `HIGH_CONTRAST_BOOST = 0.25`, `MAX_ALPHA = 0.94`
  - `glassAlpha(theme, variant, highContrast)`
  - `PLAYER_COLORS` (moved here from web, same 12 colours)
  - `PLAYER_TINT = 0.25`
  - `Palette { name; colors: string[] }`, `PALETTES`, `paletteForRound(i)`
- Produces from `contrast.ts`: `hexToRgb(hex): [r,g,b]` (0–1), `luminance(rgb)`, `contrastRatio(a,b)`, `over(top, alpha, bottom)`, `mix(a, b, share)`. All blending is in sRGB, as browsers composite.
- Produces from `frames.ts`:
  - `percentile(xs, p)`, nearest-rank
  - `class FrameMonitor(budgetMs = 20, sustainMs = 2000, windowMs = 1000)`, with `push(t, dt): boolean` (true means step down now) and `stats(): { fps; p50; p95; frames }`
- Produces from `tier.ts`:
  - `Tier = 1|2|3`
  - `TierEnv { supportsUrlBackdrop; supportsBackdrop; chromium; reducedTransparency }`
  - `pickTier(env, override: 'auto'|Tier, cap: Tier): Tier`
- Protocol:
  - `SettingsPatch.glass?: Partial<{ tier: 'auto'|1|2|3; highContrast: boolean; theme: 'dark'|'light' }>`
  - `Runtime.glass: AppSettings['glass']`, sent to every role

- [ ] **Step 1: Write the failing tests**

`shared/src/contrast.test.ts`:
```ts
import { describe, expect, it } from 'vitest'
import { contrastRatio, hexToRgb, luminance, mix, over } from './contrast'

describe('contrast maths (WCAG 2.x)', () => {
  it('parses hex and computes relative luminance', () => {
    expect(hexToRgb('#ffffff')).toEqual([1, 1, 1])
    expect(luminance(hexToRgb('#ffffff'))).toBeCloseTo(1, 5)
    expect(luminance(hexToRgb('#000000'))).toBe(0)
  })
  it('white on black is 21:1 and a colour on itself is 1:1', () => {
    expect(contrastRatio(hexToRgb('#ffffff'), hexToRgb('#000000'))).toBeCloseTo(21, 5)
    expect(contrastRatio(hexToRgb('#3b82f6'), hexToRgb('#3b82f6'))).toBeCloseTo(1, 5)
  })
  it('alpha-composites and mixes in sRGB', () => {
    expect(over([0, 0, 0], 0.5, [1, 1, 1])).toEqual([0.5, 0.5, 0.5])
    expect(mix([0, 0, 0], [1, 1, 1], 0.25)).toEqual([0.25, 0.25, 0.25])
  })
})
```

`shared/src/theme.test.ts`:
```ts
import { describe, expect, it } from 'vitest'
import { contrastRatio, hexToRgb, mix, over } from './contrast'
import { GLASS_VARIANTS, glassAlpha, MAX_ALPHA, PALETTES, paletteForRound, PLAYER_COLORS, PLAYER_TINT, THEMES, type ThemeName } from './theme'

const themes = Object.keys(THEMES) as ThemeName[]

describe('glass text contrast against the worst possible backdrop (spec §9.5)', () => {
  for (const theme of themes)
    for (const variant of GLASS_VARIANTS)
      for (const hc of [false, true])
        it(`${theme} ${variant}${hc ? ' high-contrast' : ''}: text and muted text reach 4.5:1`, () => {
          const t = THEMES[theme]
          const surface = over(hexToRgb(t.base), glassAlpha(theme, variant, hc), hexToRgb(t.worstBackdrop))
          expect(contrastRatio(hexToRgb(t.text), surface)).toBeGreaterThanOrEqual(4.5)
          expect(contrastRatio(hexToRgb(t.muted), surface)).toBeGreaterThanOrEqual(4.5)
        })

  for (const theme of themes)
    it(`${theme}: every player-tinted surface keeps text at 4.5:1`, () => {
      const t = THEMES[theme]
      for (const color of PLAYER_COLORS) {
        const tint = mix(hexToRgb(t.base), hexToRgb(color), PLAYER_TINT)
        for (const variant of GLASS_VARIANTS) {
          const surface = over(tint, glassAlpha(theme, variant, false), hexToRgb(t.worstBackdrop))
          expect(contrastRatio(hexToRgb(t.text), surface), `${theme} ${variant} ${color}`).toBeGreaterThanOrEqual(4.5)
        }
      }
    })

  it('high contrast raises opacity, capped', () => {
    expect(glassAlpha('dark', 'card', true)).toBeGreaterThan(glassAlpha('dark', 'card', false))
    expect(glassAlpha('dark', 'card', true)).toBeLessThanOrEqual(MAX_ALPHA)
  })
})

describe('palettes', () => {
  it('has vivid 5-colour palettes and cycles by round', () => {
    expect(PALETTES.length).toBeGreaterThanOrEqual(4)
    for (const p of PALETTES) expect(p.colors).toHaveLength(5)
    expect(paletteForRound(PALETTES.length)).toBe(PALETTES[0])
    expect(PLAYER_COLORS).toHaveLength(12)
  })
})
```

`shared/src/frames.test.ts`:
```ts
import { describe, expect, it } from 'vitest'
import { FrameMonitor, percentile } from './frames'

function run(m: FrameMonitor, from: number, ms: number, dt: number): { stepAt: number | null; t: number } {
  let t = from
  let stepAt: number | null = null
  while (t < from + ms) {
    t += dt
    if (m.push(t, dt) && stepAt === null) stepAt = t
  }
  return { stepAt, t }
}

describe('percentile', () => {
  it('nearest rank', () => {
    expect(percentile([], 0.5)).toBe(0)
    expect(percentile([5, 1, 3, 2, 4], 0.5)).toBe(3)
    expect(percentile([10, 20, 30, 40], 0.75)).toBe(30)
  })
})

describe('FrameMonitor', () => {
  it('never steps down at 60 fps', () => {
    expect(run(new FrameMonitor(), 0, 10_000, 1000 / 60).stepAt).toBeNull()
  })
  it('steps down after 2 s of frames slower than 20 ms, then starts over', () => {
    const m = new FrameMonitor()
    const r = run(m, 0, 2600, 30)
    expect(r.stepAt).not.toBeNull()
    expect(r.stepAt!).toBeGreaterThanOrEqual(2000)
    expect(r.stepAt!).toBeLessThan(2400)
    expect(run(m, r.t, 1500, 30).stepAt).toBeNull()
  })
  it('ignores a short burst of slow frames', () => {
    const m = new FrameMonitor()
    run(m, 0, 2000, 1000 / 60)
    expect(run(m, 2000, 800, 40).stepAt).toBeNull()
    expect(run(m, 2800, 3000, 1000 / 60).stepAt).toBeNull()
  })
  it('reports fps and percentiles over the window', () => {
    const m = new FrameMonitor()
    run(m, 0, 1000, 20)
    const s = m.stats()
    expect(s.fps).toBeCloseTo(50, 0)
    expect(s.p50).toBe(20)
    expect(s.p95).toBe(20)
  })
})
```

`shared/src/tier.test.ts`:
```ts
import { describe, expect, it } from 'vitest'
import { pickTier, type TierEnv } from './tier'

const chrome: TierEnv = { supportsUrlBackdrop: true, supportsBackdrop: true, chromium: true, reducedTransparency: false }
const safari: TierEnv = { supportsUrlBackdrop: true, supportsBackdrop: true, chromium: false, reducedTransparency: false }
const old: TierEnv = { supportsUrlBackdrop: false, supportsBackdrop: false, chromium: false, reducedTransparency: false }

describe('pickTier', () => {
  it('detects refraction only in Chromium, frosted where backdrop-filter works, solid otherwise', () => {
    expect(pickTier(chrome, 'auto', 3)).toBe(3)
    expect(pickTier(safari, 'auto', 3)).toBe(2)
    expect(pickTier(old, 'auto', 3)).toBe(1)
  })
  it('the host override can lower but never raise the detected tier', () => {
    expect(pickTier(chrome, 1, 3)).toBe(1)
    expect(pickTier(chrome, 2, 3)).toBe(2)
    expect(pickTier(safari, 3, 3)).toBe(2)
  })
  it('respects the cap (phones, frame monitor) and reduced transparency', () => {
    expect(pickTier(chrome, 'auto', 2)).toBe(2)
    expect(pickTier({ ...chrome, reducedTransparency: true }, 'auto', 3)).toBe(1)
  })
})
```

Append to `shared/src/protocol.test.ts`, inside `describe('parseClientMsg', …)`:
```ts
  it('accepts partial glass settings', () => {
    expect(parseClientMsg(JSON.stringify({ type: 'settings', patch: { glass: { tier: 2 } } })).ok).toBe(true)
    expect(parseClientMsg(JSON.stringify({ type: 'settings', patch: { glass: { theme: 'light', highContrast: true } } })).ok).toBe(true)
    expect(parseClientMsg(JSON.stringify({ type: 'settings', patch: { glass: { tier: 4 } } })).ok).toBe(false)
  })
```

Add to `server/src/server.test.ts`, inside `describe('server', …)`:
```ts
  it('sends glass settings to every screen and applies partial host patches', async () => {
    const h = await host()
    const b = await board()
    h.send({ type: 'settings', patch: { glass: { tier: 2, highContrast: true } } })
    const v = await b.next('view', (m) => m.runtime.glass.tier === 2)
    expect(v.runtime.glass).toEqual({ tier: 2, highContrast: true, theme: 'dark' })
  })
```

Run: `export PATH=/opt/homebrew/opt/node@22/bin:$PATH; npx vitest run shared/src/contrast.test.ts shared/src/theme.test.ts shared/src/frames.test.ts shared/src/tier.test.ts shared/src/protocol.test.ts`
Expected: FAIL, because the modules are missing and the glass patch is unknown.

- [ ] **Step 2: Implement the shared modules**

`shared/src/contrast.ts`:
```ts
/** sRGB channels in 0–1. Browsers composite and mix in sRGB, so all blending here is in sRGB too. */
export type Rgb = [number, number, number]

export function hexToRgb(hex: string): Rgb {
  const h = hex.replace('#', '')
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as Rgb
}

const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)

/** WCAG 2.x relative luminance. */
export function luminance([r, g, b]: Rgb): number {
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
}

export function contrastRatio(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

/** `top` at opacity `alpha` over `bottom`. */
export function over(top: Rgb, alpha: number, bottom: Rgb): Rgb {
  return top.map((t, i) => alpha * t + (1 - alpha) * bottom[i]!) as Rgb
}

/** `share` of `b` mixed into `a` (like CSS color-mix in srgb). */
export function mix(a: Rgb, b: Rgb, share: number): Rgb {
  return a.map((x, i) => share * b[i]! + (1 - share) * x) as Rgb
}
```

`shared/src/theme.ts`:
```ts
export type ThemeName = 'dark' | 'light'
export type GlassVariant = 'tile' | 'card' | 'pill' | 'button' | 'panel'
export const GLASS_VARIANTS: GlassVariant[] = ['tile', 'card', 'pill', 'button', 'panel']

export interface ThemeTokens {
  /** Text on glass. */
  text: string
  /** Secondary text on glass (must also reach 4.5:1). */
  muted: string
  /** Glass tint colour. */
  base: string
  /** The worst thing that can sit behind glass: text contrast is proven against it. */
  worstBackdrop: string
  /** Page colour under the mesh. */
  page: string
  /** Tint opacity per variant. */
  alpha: Record<GlassVariant, number>
}

const uniform = (a: number): Record<GlassVariant, number> => ({ tile: a, card: a, pill: a, button: a, panel: a })

/**
 * Opacities are the smallest that keep text and muted text at ≥ 4.5:1 over a pure-white (dark theme) or pure-black
 * (light theme) backdrop, including player-tinted surfaces (see theme.test.ts). Blur and saturation never make the
 * backdrop brighter than white or darker than black, so this holds for any mesh frame or clue image.
 */
export const THEMES: Record<ThemeName, ThemeTokens> = {
  dark: { text: '#ffffff', muted: '#d7dce5', base: '#0b0d12', worstBackdrop: '#ffffff', page: '#05060a', alpha: uniform(0.7) },
  light: { text: '#0b0d12', muted: '#2a3140', base: '#ffffff', worstBackdrop: '#000000', page: '#e9edf4', alpha: uniform(0.62) },
}

export const HIGH_CONTRAST_BOOST = 0.25
export const MAX_ALPHA = 0.94

export function glassAlpha(theme: ThemeName, variant: GlassVariant, highContrast: boolean): number {
  return Math.min(MAX_ALPHA, THEMES[theme].alpha[variant] + (highContrast ? HIGH_CONTRAST_BOOST : 0))
}

/** Player colours: vivid, distinct, readable as glass tints. */
export const PLAYER_COLORS = [
  '#ef4444', '#f97316', '#eab308', '#84cc16', '#22c55e', '#14b8a6',
  '#06b6d4', '#3b82f6', '#6366f1', '#a855f7', '#ec4899', '#f43f5e',
] as const

/** Share of the player's colour mixed into the glass base on player-owned surfaces. */
export const PLAYER_TINT = 0.25

export interface Palette {
  name: string
  colors: string[]
}

/** Vivid mesh palettes for the content layer, one per round (cycled). */
export const PALETTES: Palette[] = [
  { name: 'Aurora', colors: ['#ff3d7f', '#7b2ff7', '#00c2ff', '#00e0a1', '#ffd23f'] },
  { name: 'Sunset', colors: ['#ff6b35', '#f7c548', '#ff2e63', '#9b5de5', '#00bbf9'] },
  { name: 'Lagoon', colors: ['#00f5d4', '#00bbf9', '#4361ee', '#7209b7', '#f15bb5'] },
  { name: 'Citrus', colors: ['#ffbe0b', '#fb5607', '#ff006e', '#8338ec', '#3a86ff'] },
]

export const paletteForRound = (roundIndex: number): Palette => PALETTES[((roundIndex % PALETTES.length) + PALETTES.length) % PALETTES.length]!
```

`shared/src/frames.ts`:
```ts
/** Nearest-rank percentile (p in 0–1). */
export function percentile(xs: number[], p: number): number {
  if (!xs.length) return 0
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))]!
}

/**
 * Frame-time monitor (spec §9.3): when p75 over the last `windowMs` stays above `budgetMs` for `sustainMs`,
 * push() returns true once (step down one glass tier) and the monitor starts over.
 */
export class FrameMonitor {
  private frames: { t: number; dt: number }[] = []
  private slowSince: number | null = null

  constructor(
    private readonly budgetMs = 20,
    private readonly sustainMs = 2000,
    private readonly windowMs = 1000,
  ) {}

  push(t: number, dt: number): boolean {
    this.frames.push({ t, dt })
    while (this.frames.length && this.frames[0]!.t <= t - this.windowMs) this.frames.shift()
    if (percentile(this.frames.map((f) => f.dt), 0.75) > this.budgetMs) {
      this.slowSince ??= t
      if (t - this.slowSince >= this.sustainMs) {
        this.slowSince = null
        this.frames = []
        return true
      }
    } else this.slowSince = null
    return false
  }

  stats(): { fps: number; p50: number; p95: number; frames: number } {
    const dts = this.frames.map((f) => f.dt)
    const mean = dts.reduce((a, b) => a + b, 0) / (dts.length || 1)
    return { fps: dts.length ? 1000 / mean : 0, p50: percentile(dts, 0.5), p95: percentile(dts, 0.95), frames: dts.length }
  }

  reset(): void {
    this.frames = []
    this.slowSince = null
  }
}
```

`shared/src/tier.ts`:
```ts
export type Tier = 1 | 2 | 3

/** What the browser can do, detected by feature tests, never the UA string (spec §9.3). */
export interface TierEnv {
  /** CSS.supports('backdrop-filter', 'url(#x) blur(1px)'): Safari parses it but ignores the url(), hence `chromium`. */
  supportsUrlBackdrop: boolean
  /** backdrop-filter (or -webkit-backdrop-filter) blur works. */
  supportsBackdrop: boolean
  /** navigator.userAgentData exists (a Chromium-only API; this is not UA-string parsing). */
  chromium: boolean
  /** prefers-reduced-transparency: reduce. */
  reducedTransparency: boolean
}

/** The host override can lower but never raise the detected tier; `cap` comes from the device class and the frame monitor. */
export function pickTier(env: TierEnv, override: 'auto' | Tier, cap: Tier): Tier {
  if (env.reducedTransparency) return 1
  const detected: Tier = env.supportsUrlBackdrop && env.chromium ? 3 : env.supportsBackdrop ? 2 : 1
  const chosen = override === 'auto' ? detected : (Math.min(override, detected) as Tier)
  return Math.min(chosen, cap) as Tier
}
```

Append to `shared/src/index.ts`:
```ts
export * from './contrast'
export * from './theme'
export * from './frames'
export * from './tier'
```

- [ ] **Step 3: Glass settings plumbing**

In `shared/src/protocol.ts`:
- Add this field to `SettingsPatchSchema`:
  ```ts
    glass: z
      .object({
        tier: z.union([z.literal('auto'), z.literal(1), z.literal(2), z.literal(3)]),
        highContrast: z.boolean(),
        theme: z.enum(['dark', 'light']),
      })
      .partial()
      .optional(),
  ```
- Add `glass: AppSettings['glass']` to the `Runtime` interface, after `buzzTest`.

In `server/src/hub.ts`:
- In `sharedRuntime()`, add `glass: this.settings.glass` to `base`.
- In `updateSettings`, add `if (patch.glass) next.glass = { ...next.glass, ...patch.glass }` before `this.saveSettings(next)`.

Replace `web/src/ui/colors.ts` with:
```ts
export { PLAYER_COLORS } from '@quiz/shared'
```

- [ ] **Step 4: Run everything**

Run: `export PATH=/opt/homebrew/opt/node@22/bin:$PATH; npm test && npm run typecheck && npm run build`
Expected: all green. If any contrast test fails, do not lower the 4.5 threshold. Raise that theme's alpha in `THEMES` to the smallest value that passes, and report it.

- [ ] **Step 5: Commit**

```bash
git add shared/src/contrast.ts shared/src/contrast.test.ts shared/src/theme.ts shared/src/theme.test.ts shared/src/frames.ts shared/src/frames.test.ts shared/src/tier.ts shared/src/tier.test.ts shared/src/index.ts shared/src/protocol.ts shared/src/protocol.test.ts server/src/hub.ts server/src/server.test.ts web/src/ui/colors.ts
git commit -m "feat(shared): glass theme tokens with proven 4.5:1 contrast, frame monitor, tier rule; glass settings to every screen" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: The glass system and the `/style` page

**Files:**
- Create: `web/src/glass/env.ts`, `web/src/glass/GlassProvider.tsx`, `web/src/glass/GlassFilters.tsx`, `web/src/glass/Glass.tsx`, `web/src/glass/MeshBackground.tsx`, `web/src/glass/FpsOverlay.tsx`, `web/src/glass/glass.css`, `web/src/style/StylePage.tsx`
- Modify: `web/src/main.tsx`, `web/package.json` (add `"@fontsource/inter": "^5.1.0"`)

**Interfaces:**
- Consumes from `@quiz/shared`: `pickTier`, `FrameMonitor`, `GLASS_VARIANTS`, `glassAlpha`, `PALETTES`, `PLAYER_COLORS`, and the types `Tier`, `GlassVariant`, `Palette` and `AppSettings`.
- Produces:
  - `GlassSettings` = `AppSettings['glass']`
  - `<GlassProvider settings? maxTier? fps? onStepDown?>`
  - `useGlass(): { tier: Tier; theme; highContrast }`
  - `<GlassShell settings? maxTier? palette? fps?>`, which is the provider plus the mesh background. Pages wrap their whole output in it.
  - `<Glass variant hero? tint? pressable? as? className? style? …HTML props>`
  - `<MeshBackground palette>`
  - `<FpsOverlay>`, which also sets `window.__quizFrames = { stats(), reset() }`

- [ ] **Step 1: Install the font**

Add `"@fontsource/inter": "^5.1.0"` to `web/package.json` dependencies. Then run `export PATH=/opt/homebrew/opt/node@22/bin:$PATH; npm install`.

- [ ] **Step 2: Write the glass modules**

`web/src/glass/env.ts`:
```ts
import type { Tier, TierEnv } from '@quiz/shared'

/** Feature tests only (spec §9.3): never the UA string. */
export function detectEnv(): TierEnv {
  const supports = (p: string, v: string) => typeof CSS !== 'undefined' && CSS.supports(p, v)
  return {
    supportsUrlBackdrop: supports('backdrop-filter', 'url(#x) blur(1px)'),
    supportsBackdrop: supports('backdrop-filter', 'blur(1px)') || supports('-webkit-backdrop-filter', 'blur(1px)'),
    chromium: typeof navigator !== 'undefined' && 'userAgentData' in navigator,
    reducedTransparency: typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-transparency: reduce)').matches,
  }
}

/** `?tier=1|2|3` forces a tier for measurement and turns the frame monitor off. */
export function debugTier(): Tier | null {
  const t = Number(new URLSearchParams(location.search).get('tier'))
  return t === 1 || t === 2 || t === 3 ? t : null
}
```

`web/src/glass/GlassFilters.tsx`:
```tsx
import type { GlassVariant } from '@quiz/shared'

/** Fraction of the surface that bends at the edges, and how far (in bounding-box units), per variant. */
const LENS: Record<GlassVariant, { edge: number; scale: number }> = {
  tile: { edge: 0.18, scale: 0.035 },
  card: { edge: 0.1, scale: 0.04 },
  pill: { edge: 0.3, scale: 0.05 },
  button: { edge: 0.3, scale: 0.06 },
  panel: { edge: 0.08, scale: 0.03 },
}

/**
 * Displacement map: red encodes x, green encodes y, and 50% grey (128,128) means "no shift". The edges push the
 * backdrop outward-in, like the rim of a lens, and the flat centre leaves the backdrop untouched.
 */
function lensMap(edge: number): string {
  const e = edge.toFixed(3)
  const f = (1 - edge).toFixed(3)
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200" preserveAspectRatio="none">` +
    `<defs>` +
    `<linearGradient id="x" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#ff0000"/><stop offset="${e}" stop-color="#800000"/><stop offset="${f}" stop-color="#800000"/><stop offset="1" stop-color="#000000"/></linearGradient>` +
    `<linearGradient id="y" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#00ff00"/><stop offset="${e}" stop-color="#008000"/><stop offset="${f}" stop-color="#008000"/><stop offset="1" stop-color="#000000"/></linearGradient>` +
    `</defs>` +
    `<rect width="200" height="200" fill="url(#x)"/><rect width="200" height="200" fill="url(#y)" style="mix-blend-mode:screen"/>` +
    `</svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

/**
 * The lens filters referenced by tier-3 CSS (`backdrop-filter: url(#lens-card) …`). They must be in the DOM before
 * the tier is enabled, or Chromium renders the surface transparent (spec §9.3): GlassProvider mounts this first.
 */
export function GlassFilters() {
  return (
    <svg width="0" height="0" aria-hidden="true" style={{ position: 'absolute', width: 0, height: 0, overflow: 'hidden' }}>
      <defs>
        {(Object.keys(LENS) as GlassVariant[]).map((v) => (
          <filter
            key={v}
            id={`lens-${v}`}
            x="0"
            y="0"
            width="1"
            height="1"
            filterUnits="objectBoundingBox"
            primitiveUnits="objectBoundingBox"
            colorInterpolationFilters="sRGB"
          >
            <feImage href={lensMap(LENS[v].edge)} x="0" y="0" width="1" height="1" preserveAspectRatio="none" result="map" />
            <feDisplacementMap in="SourceGraphic" in2="map" scale={LENS[v].scale} xChannelSelector="R" yChannelSelector="G" />
          </filter>
        ))}
      </defs>
    </svg>
  )
}
```
Note for the implementer: `primitiveUnits="objectBoundingBox"` makes `scale` a fraction of the surface size. If Chrome renders a hero surface without any visible lensing at tier 3, report it rather than guessing; the controller checks it visually in Task 5. A surface that renders blank or transparent is a bug, and you must fix it.

`web/src/glass/GlassProvider.tsx`:
```tsx
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { FrameMonitor, GLASS_VARIANTS, glassAlpha, PALETTES, pickTier, type AppSettings, type Palette, type Tier } from '@quiz/shared'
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
  const [cap, setCap] = useState<Tier>(props.maxTier ?? 3)
  const [filtersReady, setFiltersReady] = useState(false)
  const tier: Tier = forced ?? pickTier(env, s.tier, cap)

  useEffect(() => {
    const id = requestAnimationFrame(() => setFiltersReady(true))
    return () => cancelAnimationFrame(id)
  }, [])

  useEffect(() => {
    const root = document.documentElement
    root.dataset.theme = s.theme
    root.dataset.contrast = s.highContrast ? 'high' : 'normal'
    if (filtersReady) root.dataset.glassTier = String(tier)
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
```

`web/src/glass/Glass.tsx`:
```tsx
import type { CSSProperties, ElementType, HTMLAttributes, ReactNode } from 'react'
import type { GlassVariant } from '@quiz/shared'

type GlassProps = HTMLAttributes<HTMLElement> & {
  variant: GlassVariant
  /** Hero surfaces get tier-3 refraction; everything else stays frosted (performance budget, spec §9.3). */
  hero?: boolean
  /** Player colour: player-owned surfaces are tinted with it. */
  tint?: string
  /** Squishes on press. */
  pressable?: boolean
  as?: 'div' | 'section' | 'header' | 'figure' | 'li' | 'span' | 'button' | 'form' | 'main' | 'ul'
  type?: 'button' | 'submit'
  disabled?: boolean
  children?: ReactNode
}

/** One glass surface (spec §9.3). The tier is chosen globally by GlassProvider; styling lives in glass.css. */
export function Glass({ variant, hero, tint, pressable, as, className, style, children, ...rest }: GlassProps) {
  const Tag = (as ?? 'div') as ElementType
  return (
    <Tag
      {...rest}
      className={`glass glass--${variant}${className ? ` ${className}` : ''}`}
      data-hero={hero ? '' : undefined}
      data-pressable={pressable ? '' : undefined}
      data-tinted={tint ? '' : undefined}
      style={tint ? ({ ...style, '--player': tint } as CSSProperties) : style}
    >
      {children}
    </Tag>
  )
}
```

`web/src/glass/MeshBackground.tsx`:
```tsx
import type { CSSProperties } from 'react'
import type { Palette } from '@quiz/shared'

/** The living content layer behind the glass: five soft colour fields drifting slowly (spec §9.1). */
export function MeshBackground({ palette }: { palette: Palette }) {
  return (
    <div className="mesh" aria-hidden="true">
      {palette.colors.map((c, i) => (
        <span key={i} className={`blob b${i}`} style={{ '--c': c } as CSSProperties} />
      ))}
    </div>
  )
}
```

`web/src/glass/FpsOverlay.tsx`:
```tsx
import { useEffect, useState } from 'react'
import { FrameMonitor, type Tier } from '@quiz/shared'

declare global {
  interface Window {
    __quizFrames?: { stats: () => ReturnType<FrameMonitor['stats']>; reset: () => void }
  }
}

/** `?fps=1`: live frame stats for measuring (spec §9.6); e2e/fps.ts reads window.__quizFrames. */
export function FpsOverlay({ tier }: { tier: Tier }) {
  const [text, setText] = useState('…')
  useEffect(() => {
    const m = new FrameMonitor(Infinity, Infinity, 10_000) // stats only: never asks for a step-down
    window.__quizFrames = { stats: () => m.stats(), reset: () => m.reset() }
    let last = performance.now()
    let raf = 0
    const tick = (t: number) => {
      m.push(t, t - last)
      last = t
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    const show = window.setInterval(() => {
      const s = m.stats()
      setText(`${s.fps.toFixed(0)} fps · p50 ${s.p50.toFixed(1)} ms · p95 ${s.p95.toFixed(1)} ms · tier ${tier}`)
    }, 500)
    return () => {
      cancelAnimationFrame(raf)
      window.clearInterval(show)
      delete window.__quizFrames
    }
  }, [tier])
  return <div className="fps-overlay">{text}</div>
}
```

- [ ] **Step 3: `glass.css`**

`web/src/glass/glass.css`:
```css
/* Liquid Glass (spec §9). <html data-glass-tier>: 3 = refraction on hero surfaces, 2 = frosted, 1 = solid.
   Before the provider sets the tier, frosted styling applies (no url() filters referenced yet). */
:root {
  --font: -apple-system, BlinkMacSystemFont, 'Inter', system-ui, 'Segoe UI', Roboto, sans-serif;
  --spring: linear(0, 0.22 5%, 0.62 13%, 0.92 22%, 1.06 32%, 1.08 38%, 1.03 50%, 0.99 64%, 1 80%, 1);
  --glass-blur: 22px;
  --glass-saturate: 175%;
  --glass-base: #0b0d12;
  --glass-text: #ffffff;
  --glass-muted: #d7dce5;
  --page: #05060a;
  --rim-hi: rgba(255, 255, 255, 0.55);
  --rim-lo: rgba(255, 255, 255, 0.1);
  --sheen: rgba(255, 255, 255, 0.16);
  --drop: 0 24px 60px -18px rgba(0, 0, 0, 0.65), 0 6px 18px -8px rgba(0, 0, 0, 0.45);
  --glass-alpha-tile: 70%;
  --glass-alpha-card: 70%;
  --glass-alpha-pill: 70%;
  --glass-alpha-button: 70%;
  --glass-alpha-panel: 70%;
  color-scheme: dark;
}
:root[data-theme='light'] {
  --glass-base: #ffffff;
  --glass-text: #0b0d12;
  --glass-muted: #2a3140;
  --page: #e9edf4;
  --rim-hi: rgba(255, 255, 255, 0.95);
  --rim-lo: rgba(0, 0, 0, 0.06);
  --sheen: rgba(255, 255, 255, 0.5);
  --drop: 0 24px 60px -20px rgba(20, 30, 60, 0.35), 0 6px 18px -8px rgba(20, 30, 60, 0.25);
  color-scheme: light;
}

html, body { margin: 0; min-height: 100%; }
body { font-family: var(--font); background: var(--page); color: var(--glass-text); -webkit-font-smoothing: antialiased; }

/* Content layer */
.mesh { position: fixed; inset: 0; z-index: -1; overflow: hidden; background: var(--page); }
.mesh .blob {
  position: absolute; width: 70vmax; height: 70vmax; border-radius: 50%;
  background: radial-gradient(circle at center, var(--c) 0%, color-mix(in srgb, var(--c) 45%, transparent) 38%, transparent 68%);
  opacity: 0.85; will-change: transform;
  animation: drift var(--dur, 40s) ease-in-out infinite alternate;
}
.mesh .b0 { left: -20vmax; top: -25vmax; --dur: 38s; }
.mesh .b1 { right: -25vmax; top: -10vmax; --dur: 46s; animation-delay: -12s; }
.mesh .b2 { left: 10vmax; bottom: -30vmax; --dur: 52s; animation-delay: -20s; }
.mesh .b3 { right: -15vmax; bottom: -25vmax; --dur: 41s; animation-delay: -7s; }
.mesh .b4 { left: 30vmax; top: 15vmax; width: 45vmax; height: 45vmax; --dur: 34s; animation-delay: -16s; }
:root[data-theme='light'] .mesh .blob { opacity: 0.55; }
@keyframes drift {
  0% { transform: translate(0, 0) scale(1); }
  50% { transform: translate(8vmax, 6vmax) scale(1.12); }
  100% { transform: translate(-6vmax, 10vmax) scale(0.94); }
}

/* Glass layer */
.glass {
  --r: 28px; --pad: 20px; --a: var(--glass-alpha-panel);
  --glass-surface: var(--glass-base);
  position: relative; isolation: isolate; box-sizing: border-box;
  color: var(--glass-text); font-family: var(--font); font-weight: 600;
  border: none; border-radius: var(--r); padding: var(--pad);
  background:
    linear-gradient(135deg, var(--sheen), transparent 42%),
    color-mix(in srgb, var(--glass-surface) var(--a), transparent);
  box-shadow:
    inset 1.5px 1.5px 0 var(--rim-hi),
    inset -1px -1px 0 var(--rim-lo),
    inset 0 0 28px rgba(255, 255, 255, 0.05),
    var(--drop);
}
.glass--tile { --r: 22px; --pad: 12px; --a: var(--glass-alpha-tile); }
.glass--card { --r: 36px; --pad: 28px; --a: var(--glass-alpha-card); }
.glass--pill { --r: 999px; --pad: 10px; --a: var(--glass-alpha-pill); padding: 10px 22px; }
.glass--button { --r: 999px; --pad: 14px; --a: var(--glass-alpha-button); padding: 14px 26px; cursor: pointer; font-size: inherit; font-weight: 700; }
.glass--panel { --r: 28px; --pad: 20px; --a: var(--glass-alpha-panel); }
.glass[data-tinted] { --glass-surface: color-mix(in srgb, var(--player) 25%, var(--glass-base)); }
.glass .muted { color: var(--glass-muted); }
/* concentric radii: a surface nested inside a glass surface */
.glass > .inner { border-radius: max(0px, calc(var(--r) - var(--pad))); }

/* Tier 2 (and the default before the tier is known): frosted */
:root:not([data-glass-tier='1']) .glass {
  -webkit-backdrop-filter: blur(var(--glass-blur)) saturate(var(--glass-saturate));
  backdrop-filter: blur(var(--glass-blur)) saturate(var(--glass-saturate));
}
/* Tier 3: lens refraction at the edges, hero surfaces only */
:root[data-glass-tier='3'] .glass--tile[data-hero] { backdrop-filter: url(#lens-tile) blur(var(--glass-blur)) saturate(var(--glass-saturate)); }
:root[data-glass-tier='3'] .glass--card[data-hero] { backdrop-filter: url(#lens-card) blur(var(--glass-blur)) saturate(var(--glass-saturate)); }
:root[data-glass-tier='3'] .glass--pill[data-hero] { backdrop-filter: url(#lens-pill) blur(var(--glass-blur)) saturate(var(--glass-saturate)); }
:root[data-glass-tier='3'] .glass--button[data-hero] { backdrop-filter: url(#lens-button) blur(var(--glass-blur)) saturate(var(--glass-saturate)); }
:root[data-glass-tier='3'] .glass--panel[data-hero] { backdrop-filter: url(#lens-panel) blur(var(--glass-blur)) saturate(var(--glass-saturate)); }
/* Tier 1: solid, same shapes, rims and shadows */
:root[data-glass-tier='1'] .glass {
  background: linear-gradient(135deg, var(--sheen), transparent 42%), var(--glass-surface);
}

/* Motion: liquid press */
.glass[data-pressable] { transition: transform 420ms var(--spring), box-shadow 200ms ease-out; }
.glass[data-pressable]:active:not(:disabled) { transform: scale(0.97, 0.95); transition-duration: 90ms; }
.glass:disabled { opacity: 0.5; cursor: default; }

@media (prefers-reduced-motion: reduce) {
  .mesh .blob { animation: none; }
  .glass[data-pressable] { transition: none; }
  .glass[data-pressable]:active:not(:disabled) { transform: none; }
}

.fps-overlay {
  position: fixed; right: 12px; bottom: 12px; z-index: 1000; padding: 6px 12px; border-radius: 999px;
  background: rgba(0, 0, 0, 0.75); color: #fff; font: 600 13px/1.2 ui-monospace, SFMono-Regular, Menlo, monospace;
}
```

- [ ] **Step 4: The `/style` page**

`web/src/style/StylePage.tsx`:
```tsx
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
          <h2>Tiles (frosted, like the 30 board tiles)</h2>
          <div className="style-tiles">
            {[100, 200, 300, 400, 500].map((v) => (
              <Glass key={v} variant="tile" className="style-tile">
                {v}
              </Glass>
            ))}
            <Glass variant="tile" className="style-tile played" aria-label="played" />
          </div>

          <h2>Hero card</h2>
          <Glass variant="card" hero className="style-card">
            <p className="muted">Science · 400</p>
            <p className="style-question">This force keeps the planets in orbit around the Sun.</p>
            <Glass variant="panel" className="inner">
              Concentric inner surface: radius = outer radius − padding
            </Glass>
          </Glass>

          <h2>Option buttons (hero)</h2>
          <div className="style-options">
            {['A  Oxygen', 'B  Carbon dioxide', 'C  Nitrogen', 'D  Hydrogen'].map((o) => (
              <Glass key={o} variant="button" hero pressable as="button" type="button">
                {o}
              </Glass>
            ))}
          </div>

          <h2>Buzz pills (hero, player tinted)</h2>
          <div className="style-pills">
            {['1. Anna 0.412 s', '2. Ben +0.084 s', '3. Chris +0.310 s'].map((t, i) => (
              <Glass key={t} variant="pill" hero tint={PLAYER_COLORS[i * 4]}>
                {t}
              </Glass>
            ))}
          </div>

          <h2>Score pills (every player colour)</h2>
          <div className="style-pills">
            {PLAYER_COLORS.map((c, i) => (
              <Glass key={c} variant="pill" tint={c}>
                P{i + 1} · {(i + 1) * 100}
              </Glass>
            ))}
          </div>

          <h2>Panel</h2>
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
```

Append to `web/src/glass/glass.css`:
```css
/* /style page */
.style-page { max-width: 1200px; margin: 0 auto; padding: 24px; display: flex; flex-direction: column; gap: 24px; }
.style-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 16px; position: sticky; top: 12px; z-index: 10; }
.style-toolbar label { display: flex; align-items: center; gap: 8px; font-weight: 600; }
.style-toolbar select { font: inherit; border-radius: 999px; padding: 4px 10px; }
.style-readout { margin-left: auto; font-size: 0.9rem; }
.style-grid { display: flex; flex-direction: column; gap: 14px; }
.style-grid h2 { margin: 18px 0 0; font-size: 1.1rem; font-weight: 700; text-shadow: 0 1px 8px rgba(0, 0, 0, 0.5); }
.style-tiles { display: grid; grid-template-columns: repeat(6, 1fr); gap: 14px; }
.style-tile { aspect-ratio: 16 / 10; display: grid; place-items: center; font-size: clamp(1.4rem, 3vw, 2.6rem); font-weight: 800; }
.style-tile.played { --a: 8%; }
.style-card { max-width: 900px; }
.style-question { font-size: clamp(1.4rem, 3vw, 2.4rem); font-weight: 800; line-height: 1.2; margin: 8px 0 20px; }
.style-options { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
.style-options .glass { text-align: left; font-size: 1.2rem; }
.style-pills { display: flex; flex-wrap: wrap; gap: 10px; }
.style-panel { max-width: 560px; display: flex; flex-direction: column; gap: 8px; }
```

- [ ] **Step 5: Wire up `main.tsx`**

In `web/src/main.tsx`:
- At the top, after the React imports, add:
  ```tsx
  import '@fontsource/inter/500.css'
  import '@fontsource/inter/600.css'
  import '@fontsource/inter/700.css'
  import '@fontsource/inter/800.css'
  import './glass/glass.css'
  import { StylePage } from './style/StylePage'
  ```
  Keep `import './app.css'` after the glass import, so page styles can override.
- Add the `/style` route, `path === '/style' ? <StylePage /> : …`, before the `Home` fallback.

- [ ] **Step 6: Verify and commit**

Run: `export PATH=/opt/homebrew/opt/node@22/bin:$PATH; npm run typecheck && npm run build && npm test`
Expected: all green. `web/dist` contains the Inter woff2 files, and no network URLs appear in the built CSS or JS: `grep -r "fonts.googleapis\|https://" web/dist/assets/*.css` prints nothing.

```bash
git add web/package.json package-lock.json web/src/glass web/src/style web/src/main.tsx
git commit -m "feat(web): Liquid Glass system (three tiers, lens filters, mesh, frame monitor) and /style page" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Restyle the lobby, phone and host screens in glass; host glass settings

**Files:** `web/src/board/Lobby.tsx`, `web/src/board/BoardPage.tsx`, `web/src/play/PlayPage.tsx`, `web/src/play/BuzzButton.tsx`, `web/src/host/HostPage.tsx`, `web/src/host/SettingsForm.tsx`, `web/src/host/BuzzerTest.tsx`, `web/src/app.css`

**Interfaces:** Consumes `Glass`, `GlassShell` and `useGlass` (Task 2), `paletteForRound` and `PALETTES` (Task 1), and `runtime.glass` (Task 1). Every page wraps **all** of its returns, including "Connecting…" and refusal screens, in `<GlassShell settings={s.runtime?.glass} …>`.
- Phones pass `maxTier={2}`.
- The board passes `palette={paletteForRound(roundIndex)}`.
- The host passes `palette={PALETTES[0]}`.

A simple pattern: `const shell = (node: ReactNode) => <GlassShell …>{node}</GlassShell>`, then `return shell(<main>…</main>)` everywhere.

- [ ] **Step 1: Board lobby**

Replace `web/src/board/Lobby.tsx` with:
```tsx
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
      <p className="tip">Airplane mode on → Wi-Fi on → scan</p>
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
          </Glass>
        ))}
      </ul>
    </main>
  )
}
```

In `web/src/board/BoardPage.tsx`, wrap every return in `<GlassShell settings={s.runtime?.glass} palette={paletteForRound(roundIndex)}>`. The round index is `s.view.role === 'host' ? s.view.state.roundIndex : s.view.roundIndex`, or 0 before the view arrives. Put the "Game in progress" text in a `<Glass variant="card" hero>`.

- [ ] **Step 2: Phone**

In `web/src/play/PlayPage.tsx`:
- Wrap every return in `<GlassShell settings={s.runtime?.glass} maxTier={2}>`.
- `Center` content goes in a `<Glass variant="card">`.
- The `JoinForm` `<form>` becomes `<Glass variant="panel" as="form" className="join" onSubmit={submit}>`.
- Each colour swatch becomes `<Glass variant="button" as="button" type="button" tint={c} pressable className="swatch" aria-pressed={…} …/>`. Keep its `aria-label` and `onClick`.
- The Join submit becomes `<Glass variant="button" as="button" type="submit" hero pressable className="big" disabled={…}>`.
- On the resume screen, "Yes, that's me" becomes a hero `Glass` button. "No, join as someone new" stays a plain link-style button.
- The joined (no panel) screen puts name, score and tips in `<Glass variant="card" hero tint={me.color} className="me-card">`.
- In the buzzing layout, the header becomes `<Glass variant="pill" as="header" tint={me.color} className="me">`.

In `web/src/play/BuzzButton.tsx`, change only the rendered element. Keep every bit of logic: the clock, the sent marker, the timers and the handlers. Render:
```tsx
    <Glass
      variant="button"
      as="button"
      hero
      pressable
      tint={p.color}
      className={`buzz${armed && !pressed && !locked ? ' armed' : ''}${locked ? ' locked' : ''}`}
      disabled={p.disabled}
      onPointerDown={down}
      onContextMenu={(e) => e.preventDefault()}
    >
      {text}
    </Glass>
```
Add `import { Glass } from '../glass/Glass'`, and remove the now-unused `CSSProperties` import if it isn't used anywhere else.

- [ ] **Step 3: Host**

In `web/src/host/HostPage.tsx`:
- Wrap every return (including `PinForm`, refusals and "Connecting…") in `<GlassShell settings={s.runtime?.glass} palette={PALETTES[0]}>`. For returns before the runtime exists, `settings` is undefined, and that's fine.
- `<header>` becomes `<Glass variant="panel" as="header" hero className="host-bar">`. Its "Start game" button becomes `<Glass variant="button" as="button" pressable hero …>`.
- Each `<section>` (players) becomes `<Glass variant="panel" as="section">`.
- Rename and Kick become `<Glass variant="button" as="button" pressable …>`. Kick keeps `className="danger"`.
- The error banner becomes `<Glass variant="pill" className="warn">`.
- `PinForm`'s `<form>` becomes `<Glass variant="panel" as="form" …>`.

In `web/src/host/BuzzerTest.tsx`, the `<section>` becomes `<Glass variant="panel" as="section" className="buzzer-test">`, and its buttons become glass buttons.

In `web/src/host/SettingsForm.tsx`, the `<form>` becomes `<Glass variant="panel" as="form" className="settings" onSubmit={save} onChange={changed}>`, and the submit button becomes a glass button. Add a **Look** fieldset, holding its own state initialised from `host.settings.glass` and sent in the same patch as `glass: { tier, highContrast, theme }`:
```tsx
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
```

- [ ] **Step 4: `app.css`**

Rewrite `web/src/app.css` so the page layouts sit on glass:
- **Remove:** the old `--bg`/`--card`/`--fg` colour scheme, the `body` background, and button/input chrome that fights glass.
- **Keep, with the same class names:** the layout rules (`.center`, `.lobby`, `.qrs`, `.phone`, `.join`, `.swatches`, `.host`, `.players-table`, `.settings`, `.buzz`, `.health-table`, `.order`, and so on), so behaviour is unchanged.
- Inputs and selects get a translucent field style: `background: color-mix(in srgb, var(--glass-base) 55%, transparent); color: var(--glass-text); border: 1px solid var(--rim-lo); border-radius: 14px;`.
- Board lobby text sizes stay in `vh` (readable from 4 m). `.lobby-title` is about 6vh, weight 800.
- `.qr-card` is a column flex with gap. `.qr` keeps its white quiet zone.
- `.players li.off` uses `opacity: 0.45`.
- The phone `.buzz` keeps its size, round shape (`--r: 50%`) and armed glow. Set `.buzz { --r: 50%; width: min(78vmin, 420px); aspect-ratio: 1; font-size: 2rem; }` and `.buzz.armed { --a: 92%; box-shadow: 0 0 0 6px color-mix(in srgb, var(--player) 45%, transparent), 0 0 60px var(--player), var(--drop); }`.
- `.buzz.locked { filter: grayscale(1); }`
- `.danger` is a red-tinted glass button (`--glass-surface: color-mix(in srgb, #ef4444 30%, var(--glass-base))`).
- Text must never sit directly on the mesh without glass behind it, except headings with `text-shadow: 0 1px 10px rgba(0,0,0,.6)` (like `.tip`).
- The phone basics stay: `touch-action: manipulation`, `user-select: none` with inputs selectable, `overscroll-behavior: none` on `body`.

- [ ] **Step 5: Verify and commit**

Run: `export PATH=/opt/homebrew/opt/node@22/bin:$PATH; npm run typecheck && npm run build && npm test`
Expected: green. The controller checks the visuals in Task 5.

```bash
git add web/src/board/Lobby.tsx web/src/board/BoardPage.tsx web/src/play/PlayPage.tsx web/src/play/BuzzButton.tsx web/src/host/HostPage.tsx web/src/host/SettingsForm.tsx web/src/host/BuzzerTest.tsx web/src/app.css
git commit -m "feat(web): lobby, phone and host screens in Liquid Glass; host Look settings" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: fps measurement script (Chrome, 1080p and 4K, every tier)

**Files:**
- Create: `e2e/fps.ts`
- Modify: the root `package.json` (devDependency `"@playwright/test": "^1.49.0"`; script `"fps": "tsx e2e/fps.ts"`). Also add `"tsx": "^4.19.2"` to the root devDependencies if `npx tsx` doesn't resolve from the root.
- Output: `docs/perf/glass-fps.md`, written by the script.

**Interfaces:**
- Uses the installed Google Chrome through `chromium.launch({ channel: 'chrome', headless: false })`. **Never run `npx playwright install`**: no browser download.
- Starts its own server with `startServer` from `server/src/main.ts` on port 0, with a temp data dir and `web/dist`, so it needs `npm run build` first. That way it never touches the user's `data/` or port 4000.
- Reads `window.__quizFrames` (Task 2).

- [ ] **Step 1: Write the script**

`e2e/fps.ts`:
```ts
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'
import { startServer } from '../server/src/main'

/** Measures the glass frame rate in the installed Chrome (spec §9.6, §12.5): 10 s per page × resolution × tier. */
const root = fileURLToPath(new URL('..', import.meta.url))
const dataDir = mkdtempSync(join(tmpdir(), 'quiz-fps-'))
const srv = await startServer({ dataDir, webDir: join(root, 'web', 'dist'), port: 0, captive: false })
const base = `http://127.0.0.1:${srv.port}`
const browser = await chromium.launch({ channel: 'chrome', headless: false })

type Row = { page: string; res: string; tier: number; fps: number; p50: number; p95: number }
const rows: Row[] = []
const pages = ['/style', '/board']
const resolutions = [
  { name: '1080p', width: 1920, height: 1080 },
  { name: '4K', width: 3840, height: 2160 },
]

try {
  for (const res of resolutions) {
    const ctx = await browser.newContext({ viewport: { width: res.width, height: res.height }, deviceScaleFactor: 1 })
    const page = await ctx.newPage()
    for (const p of pages)
      for (const tier of [3, 2, 1]) {
        await page.goto(`${base}${p}?fps=1&tier=${tier}`)
        await page.waitForFunction(() => !!window.__quizFrames, undefined, { timeout: 10_000 })
        await page.waitForTimeout(2000) // settle
        await page.evaluate(() => window.__quizFrames!.reset())
        await page.waitForTimeout(10_000)
        const s = await page.evaluate(() => window.__quizFrames!.stats())
        rows.push({ page: p, res: res.name, tier, fps: s.fps, p50: s.p50, p95: s.p95 })
        console.log(`${p} ${res.name} tier ${tier}: ${s.fps.toFixed(1)} fps, p50 ${s.p50.toFixed(1)} ms, p95 ${s.p95.toFixed(1)} ms`)
      }
    await ctx.close()
  }
} finally {
  await browser.close()
  await srv.close()
  rmSync(dataDir, { recursive: true, force: true })
}

const table = [
  '| Page | Resolution | Tier | fps | p50 frame | p95 frame | 60 fps budget (p95 ≤ 20 ms) |',
  '|---|---|---|---|---|---|---|',
  ...rows.map(
    (r) => `| ${r.page} | ${r.res} | ${r.tier} | ${r.fps.toFixed(1)} | ${r.p50.toFixed(1)} ms | ${r.p95.toFixed(1)} ms | ${r.p95 <= 20 ? 'yes' : 'NO'} |`,
  ),
].join('\n')
mkdirSync(join(root, 'docs', 'perf'), { recursive: true })
writeFileSync(
  join(root, 'docs', 'perf', 'glass-fps.md'),
  `# Glass frame rate (Chrome, ${new Date().toISOString().slice(0, 10)})\n\n` +
    `Measured by \`npm run fps\` in the installed Google Chrome, 10 s per row, viewport at deviceScaleFactor 1.\n` +
    `Headed Chrome on this Mac; numbers vary with the machine and what else is running.\n\n${table}\n\n` +
    `## Safari\n\nOpen \`/style?fps=1\` and \`/board?fps=1\` in Safari and read the overlay (Safari can't be driven without enabling remote automation). Record the numbers here.\n`,
)
console.log(`\n${table}\n\nwritten to docs/perf/glass-fps.md`)
```
`/board` shows the lobby (no game is running in a fresh data dir). That is the board's current screen, and M5 re-measures the play board.

- [ ] **Step 2: Wire it up and typecheck**

Add `"@playwright/test": "^1.49.0"` to the root `devDependencies` and `"fps": "tsx e2e/fps.ts"` to `scripts`. Then run `export PATH=/opt/homebrew/opt/node@22/bin:$PATH; npm install`. **Don't** run `npx playwright install`.

Check that the script compiles: `npx tsc --noEmit -p tsconfig.base.json` doesn't include `e2e/`. Instead run `npx tsc --noEmit --module esnext --moduleResolution bundler --target es2022 --types node --skipLibCheck e2e/fps.ts`. Fix any type errors. If the `window.__quizFrames` global type isn't visible to this file, use `(window as unknown as { __quizFrames: { reset(): void; stats(): { fps: number; p50: number; p95: number } } }).__quizFrames` inside the `evaluate` callbacks.

Don't run the measurement itself. That's the controller's job in Task 5, after the screens are merged. Running it opens a Chrome window on the user's screen for about 2.5 minutes.

- [ ] **Step 3: Commit**

```bash
git add e2e/fps.ts package.json package-lock.json
git commit -m "chore: fps measurement script for the glass tiers (installed Chrome, 1080p and 4K)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Visual check, fps run, screenshots (controller)

This task is run by the controller, not a subagent.

- [ ] Run `npm run build`, then restart the server on port 4000.
- [ ] Open `/style` in the built-in browser and check every tier. At tier 3, hero surfaces must show edge lensing in Chromium; if they render blank or transparent, that's a bug to fix. Tier 2 must be frosted, and tier 1 solid. Check the light theme and high contrast too. Take screenshots.
- [ ] Check `/board` (lobby), `/play` at phone size (join and buzzer) and `/host` in glass. Take screenshots.
- [ ] Run `npm run fps` (it opens Chrome for about 2.5 minutes) and commit `docs/perf/glass-fps.md`. If any p95 at 1080p is over 20 ms in tier 3 or 2, report it, and decide whether to lower the blur radius or limit tier 3.
- [ ] Ask the user to read the Safari numbers off `/style?fps=1` and `/board?fps=1`, or try them in the built-in browser if it's WebKit-based (it isn't, so ask the user).

## M4 done when

- `npm test` passes, including the contrast proof for every theme × variant × contrast setting and every player tint, the frame monitor and the tier rule. `npm run typecheck` and `npm run build` are clean, with no network URLs in the build.
- `/style` shows every variant in all three tiers and in both themes. The lobby, phone and host screens are in glass. The host can switch tier, contrast and theme, and every screen follows.
- `docs/perf/glass-fps.md` has the Chrome numbers at 1080p and 4K for each tier, and the Safari numbers come from the user.

## Not in M4

- The board clue view, tile-to-card morph (View Transitions or FLIP), buzz-pill slide animation and option light-ups are M5, built from these primitives.
- Chromatic aberration on hero surfaces is optional per the spec; skipped (YAGNI).
