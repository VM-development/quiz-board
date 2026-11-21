import { describe, expect, it } from 'vitest'
import { FrameMonitor, percentile } from './frames'

function run(m: FrameMonitor, from: number, ms: number, dt: number): { stepAt: number | null; t: number } {
  let t = from
  let stepAt: number | null = null
  while (t < from + ms) {
    t += dt
    if (m.push(t, dt) && stepAt === null) stepAt = t
  }
  return { stepAt, t }
}

describe('percentile', () => {
  it('nearest rank', () => {
    expect(percentile([], 0.5)).toBe(0)
    expect(percentile([5, 1, 3, 2, 4], 0.5)).toBe(3)
    expect(percentile([10, 20, 30, 40], 0.75)).toBe(30)
  })
})

describe('FrameMonitor', () => {
  it('never steps down at 60 fps', () => {
    expect(run(new FrameMonitor(), 0, 10_000, 1000 / 60).stepAt).toBeNull()
  })
  it('steps down after 2 s of frames slower than 20 ms, then starts over', () => {
    const m = new FrameMonitor()
    const r = run(m, 0, 2600, 30)
    expect(r.stepAt).not.toBeNull()
    expect(r.stepAt!).toBeGreaterThanOrEqual(2000)
    expect(r.stepAt!).toBeLessThan(2400)
    expect(run(m, r.t, 1500, 30).stepAt).toBeNull()
  })
  it('ignores a short burst of slow frames', () => {
    const m = new FrameMonitor()
    run(m, 0, 2000, 1000 / 60)
    expect(run(m, 2000, 800, 40).stepAt).toBeNull()
    expect(run(m, 2800, 3000, 1000 / 60).stepAt).toBeNull()
  })
  it('reports fps and percentiles over the window', () => {
    const m = new FrameMonitor()
    run(m, 0, 1000, 20)
    const s = m.stats()
    expect(s.fps).toBeCloseTo(50, 0)
    expect(s.p50).toBe(20)
    expect(s.p95).toBe(20)
  })
})
