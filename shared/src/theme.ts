import { contrastRatio, hexToRgb } from './contrast'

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
  /** White overlay opacity of the diagonal sheen gradient, at its peak. Part of the contrast proof. */
  sheen: number
  /** White overlay opacity of the inset glow. Part of the contrast proof. */
  glow: number
}

const uniform = (a: number): Record<GlassVariant, number> => ({ tile: a, card: a, pill: a, button: a, panel: a })

/**
 * Opacities are the smallest that keep text and muted text at ≥ 4.5:1 over a pure-white (dark theme) or pure-black
 * (light theme) backdrop, including player-tinted surfaces with primary text (muted text on tinted glass is excluded: CSS uses the primary colour there; see theme.test.ts) Blur and saturation never make the
 * backdrop brighter than white or darker than black, so this holds for any mesh frame or clue image. The proof composites
 * tint, then glow, then sheen (both white), each proven at 0 and at its peak. Dark alpha is 0.75 because at 0.70 a sheen of even 0.04
 * with the 0.05 glow dropped yellow-tinted surfaces to 4.0:1.
 */
export const THEMES: Record<ThemeName, ThemeTokens> = {
  dark: { text: '#ffffff', muted: '#d7dce5', base: '#0b0d12', worstBackdrop: '#ffffff', page: '#05060a', alpha: uniform(0.75), sheen: 0.04, glow: 0.05 },
  light: { text: '#0b0d12', muted: '#2a3140', base: '#ffffff', worstBackdrop: '#000000', page: '#e9edf4', alpha: uniform(0.62), sheen: 0.5, glow: 0.05 },
}

export const HIGH_CONTRAST_BOOST = 0.25
export const MAX_ALPHA = 0.94

export function glassAlpha(theme: ThemeName, variant: GlassVariant, highContrast: boolean): number {
  return Math.min(MAX_ALPHA, THEMES[theme].alpha[variant] + (highContrast ? HIGH_CONTRAST_BOOST : 0))
}

/** Player colours: vivid, distinct, readable as glass tints. */
export const PLAYER_COLORS = [
  '#ef4444', '#f97316', '#eab308', '#84cc16', '#22c55e', '#14b8a6',
  '#06b6d4', '#3b82f6', '#5b5eea', '#a855f7', '#ec4899', '#f43f5e',
] as const

/** Label colour on a solid player-colour fill: whichever of white or near-black contrasts more. */
export function onColorText(hex: string): string {
  const dark = '#0b0d12'
  const c = hexToRgb(hex)
  return contrastRatio(hexToRgb(THEMES.dark.text), c) >= contrastRatio(hexToRgb(dark), c) ? THEMES.dark.text : dark
}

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

/** State tints for option marks (correct / wrong); proven in theme.test.ts like the player colours. */
/** Filled buttons: green and red only for judging an answer, the accent for the one main action of a screen. */
export const STATE_COLORS = { good: '#1f9d55', bad: '#e25252', accent: '#4f8cff' } as const
