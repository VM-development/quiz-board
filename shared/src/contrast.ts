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
