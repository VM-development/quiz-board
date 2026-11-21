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
