import { describe, expect, it } from 'vitest'
import { contrastRatio, hexToRgb, mix, over, type Rgb } from './contrast'
import { GLASS_VARIANTS, glassAlpha, MAX_ALPHA, onColorText, PALETTES, paletteForRound, PLAYER_COLORS, PLAYER_TINT, THEMES, type ThemeName } from './theme'

const themes = Object.keys(THEMES) as ThemeName[]

/** tint over the backdrop, then the white glow, then the white sheen at its peak. */
const surfaceOf = (theme: ThemeName, tint: Rgb, alpha: number) => {
  const t = THEMES[theme]
  const white: Rgb = [1, 1, 1]
  return over(white, t.sheen, over(white, t.glow, over(tint, alpha, hexToRgb(t.worstBackdrop))))
}

describe('glass text contrast against the worst possible backdrop (spec §9.5)', () => {
  for (const theme of themes)
    for (const variant of GLASS_VARIANTS)
      for (const hc of [false, true])
        it(`${theme} ${variant}${hc ? ' high-contrast' : ''}: text and muted text reach 4.5:1`, () => {
          const t = THEMES[theme]
          const surface = surfaceOf(theme, hexToRgb(t.base), glassAlpha(theme, variant, hc))
          expect(contrastRatio(hexToRgb(t.text), surface)).toBeGreaterThanOrEqual(4.5)
          expect(contrastRatio(hexToRgb(t.muted), surface)).toBeGreaterThanOrEqual(4.5)
        })

  for (const theme of themes)
    it(`${theme}: every player-tinted surface keeps text at 4.5:1`, () => {
      const t = THEMES[theme]
      for (const color of PLAYER_COLORS) {
        const tint = mix(hexToRgb(t.base), hexToRgb(color), PLAYER_TINT)
        for (const variant of GLASS_VARIANTS) {
          const surface = surfaceOf(theme, tint, glassAlpha(theme, variant, false))
          expect(contrastRatio(hexToRgb(t.text), surface), `${theme} ${variant} ${color}`).toBeGreaterThanOrEqual(4.5)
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
})

describe('palettes', () => {
  it('has vivid 5-colour palettes and cycles by round', () => {
    expect(PALETTES.length).toBeGreaterThanOrEqual(4)
    for (const p of PALETTES) expect(p.colors).toHaveLength(5)
    expect(paletteForRound(PALETTES.length)).toBe(PALETTES[0])
    expect(PLAYER_COLORS).toHaveLength(12)
  })
})
