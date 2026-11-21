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
  private quietUntil = -Infinity

  constructor(
    private readonly budgetMs = 20,
    private readonly sustainMs = 2000,
    private readonly windowMs = 1000,
  ) {}

  push(t: number, dt: number): boolean {
    this.frames.push({ t, dt })
    if (t < this.quietUntil) return false // settling after a step down: judge the new tier on a fresh window
    while (this.frames.length && this.frames[0]!.t <= t - this.windowMs) this.frames.shift()
    if (percentile(this.frames.map((f) => f.dt), 0.75) > this.budgetMs) {
      this.slowSince ??= t
      if (t - this.slowSince >= this.sustainMs) {
        this.slowSince = null
        this.frames = []
        this.quietUntil = t + this.windowMs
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
    this.quietUntil = -Infinity
  }
}
