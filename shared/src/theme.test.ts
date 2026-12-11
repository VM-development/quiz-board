import { describe, expect, it } from 'vitest'
import { contrastRatio, hexToRgb, mix, over, type Rgb } from './contrast'
import { GLASS_VARIANTS, glassAlpha, MAX_ALPHA, onColorText, PALETTES, paletteForRound, PLAYER_COLORS, PLAYER_TINT, STATE_COLORS, THEMES, type ThemeName } from './theme'

const themes = Object.keys(THEMES) as ThemeName[]

/** tint over the backdrop, then the white glow, then the white sheen, with each overlay at the given strength. */
const surfaceOf = (theme: ThemeName, tint: Rgb, alpha: number, sheen: number, glow: number) => {
  const white: Rgb = [1, 1, 1]
  return over(white, sheen, over(white, glow, over(tint, alpha, hexToRgb(THEMES[theme].worstBackdrop))))
}
/** every overlay combination: each at 0 and at its peak (the light theme's worst case has them at 0). */
const overlays = (theme: ThemeName) => {
  const t = THEMES[theme]
  return [0, t.sheen].flatMap((sheen) => [0, t.glow].map((glow) => ({ sheen, glow })))
}

describe('glass text contrast against the worst possible backdrop (spec §9.5)', () => {
  for (const theme of themes)
    for (const variant of GLASS_VARIANTS)
      for (const hc of [false, true])
        it(`${theme} ${variant}${hc ? ' high-contrast' : ''}: text and muted text reach 4.5:1`, () => {
          const t = THEMES[theme]
          for (const o of overlays(theme)) {
            const surface = surfaceOf(theme, hexToRgb(t.base), glassAlpha(theme, variant, hc), o.sheen, o.glow)
            expect(contrastRatio(hexToRgb(t.text), surface)).toBeGreaterThanOrEqual(4.5)
            expect(contrastRatio(hexToRgb(t.muted), surface)).toBeGreaterThanOrEqual(4.5)
          }
        })

  for (const theme of themes)
    it(`${theme}: every player-tinted surface keeps text at 4.5:1`, () => {
      const t = THEMES[theme]
      for (const color of [...PLAYER_COLORS, ...Object.values(STATE_COLORS)]) {
        const tint = mix(hexToRgb(t.base), hexToRgb(color), PLAYER_TINT)
        for (const variant of GLASS_VARIANTS) {
          for (const hc of [false, true]) {
            for (const o of overlays(theme)) {
              const surface = surfaceOf(theme, tint, glassAlpha(theme, variant, hc), o.sheen, o.glow)
              expect(contrastRatio(hexToRgb(t.text), surface), `${theme} ${variant} ${color} hc=${hc}`).toBeGreaterThanOrEqual(4.5)
            }
          }
        }
      }
    })

  it('high contrast raises opacity, capped', () => {
    expect(glassAlpha('dark', 'card', true)).toBeGreaterThan(glassAlpha('dark', 'card', false))
    expect(glassAlpha('dark', 'card', true)).toBeLessThanOrEqual(MAX_ALPHA)
  })
})

describe('onColorText', () => {
  it('reaches 4.5:1 on every player colour', () => {
    for (const color of PLAYER_COLORS)
      expect(contrastRatio(hexToRgb(onColorText(color)), hexToRgb(color)), color).toBeGreaterThanOrEqual(4.5)
  })
  it('still reaches 4.5:1 with the dark theme glow over the colour (solid fills drop the sheen)', () => {
    for (const color of PLAYER_COLORS) {
      const lit = over([1, 1, 1], THEMES.dark.glow, hexToRgb(color))
      expect(contrastRatio(hexToRgb(onColorText(color)), lit), color).toBeGreaterThanOrEqual(4.5)
    }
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

describe('filled button levels', () => {
  for (const [name, hex] of Object.entries(STATE_COLORS)) {
    it(`${name}: the text on a filled button reaches 4.5:1`, () => {
      expect(contrastRatio(hexToRgb(onColorText(hex)), hexToRgb(hex))).toBeGreaterThanOrEqual(4.5)
    })
  }
  it('has an accent for the main action', () => {
    expect(STATE_COLORS.accent).toMatch(/^#[0-9a-f]{6}$/)
  })
})
