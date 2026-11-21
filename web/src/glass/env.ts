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
