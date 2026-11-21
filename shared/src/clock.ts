/** One ping/pong: client send time `t0`, server stamp `ts`, client receive time `t1` (client clock for t0/t1). */
export interface SyncSample {
  t0: number
  ts: number
  t1: number
}

/**
 * Estimates `offset`, where serverTime = clientTime + offset (spec §5.1).
 * A sample proves ts − t1 ≤ offset ≤ ts − t0 (the server stamped between send and receive). Intersecting those
 * intervals over the last minute converges on the fastest upload and the fastest download separately, which beats
 * "lowest RTT" when delays are random. If drift or a clock jump makes the intervals disjoint, the oldest go first.
 */
export class ClockSync {
  private samples: SyncSample[] = []
  private rtts: number[] = []

  constructor(private readonly windowMs = 60_000) {}

  add(s: SyncSample): void {
    if (!Number.isFinite(s.t0) || !Number.isFinite(s.ts) || !Number.isFinite(s.t1) || s.t1 < s.t0) return
    this.samples.push(s)
    this.rtts.push(s.t1 - s.t0)
    if (this.rtts.length > 10) this.rtts.shift()
    while (this.samples.length > 1 && this.samples[0]!.t1 < s.t1 - this.windowMs) this.samples.shift()
  }

  reset(): void {
    this.samples = []
    this.rtts = []
  }

  size(): number {
    return this.samples.length
  }

  /** Midpoint and half-width of the intersected bounds. May drop the oldest samples if they no longer agree. */
  estimate(): { offset: number; uncertainty: number } | null {
    while (this.samples.length) {
      let lo = -Infinity
      let hi = Infinity
      for (const s of this.samples) {
        lo = Math.max(lo, s.ts - s.t1)
        hi = Math.min(hi, s.ts - s.t0)
      }
      if (lo <= hi) return { offset: (lo + hi) / 2, uncertainty: (hi - lo) / 2 }
      this.samples.shift()
    }
    return null
  }

  rttMs(): number | null {
    return this.rtts.at(-1) ?? null
  }

  jitterMs(): number {
    if (!this.rtts.length) return 0
    const mean = this.rtts.reduce((a, b) => a + b, 0) / this.rtts.length
    return Math.sqrt(this.rtts.reduce((a, b) => a + (b - mean) ** 2, 0) / this.rtts.length)
  }
}
