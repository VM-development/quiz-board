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
