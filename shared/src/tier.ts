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
