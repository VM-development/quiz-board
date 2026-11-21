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
