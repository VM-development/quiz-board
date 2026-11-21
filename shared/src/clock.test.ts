import { describe, expect, it } from 'vitest'
import { ClockSync } from './clock'

describe('ClockSync', () => {
  it('has no estimate without samples', () => {
    expect(new ClockSync().estimate()).toBeNull()
  })

  it('one sample bounds the offset between ts − t1 and ts − t0', () => {
    const c = new ClockSync()
    c.add({ t0: 0, ts: 1050, t1: 100 })
    expect(c.estimate()).toEqual({ offset: 1000, uncertainty: 50 })
  })

  it('intersects samples: the bounds tighten', () => {
    const c = new ClockSync()
    c.add({ t0: 0, ts: 1010, t1: 100 }) // offset in [910, 1010]
    c.add({ t0: 200, ts: 1290, t1: 300 }) // offset in [990, 1090]
    expect(c.estimate()).toEqual({ offset: 1000, uncertainty: 10 })
  })

  it('drops the oldest samples when the intersection is empty (clock jump)', () => {
    const c = new ClockSync()
    c.add({ t0: 0, ts: 1010, t1: 100 }) // [910, 1010]
    c.add({ t0: 1000, ts: 2550, t1: 1100 }) // [1450, 1550]: the offset jumped by ~500
    expect(c.estimate()).toEqual({ offset: 1500, uncertainty: 50 })
    expect(c.size()).toBe(1)
  })

  it('forgets samples older than the window', () => {
    const c = new ClockSync(1000)
    c.add({ t0: 0, ts: 1001, t1: 2 }) // [999, 1001]
    c.add({ t0: 5000, ts: 6050, t1: 5100 }) // [950, 1050]; the first is 5 s old and falls out of a 1 s window
    expect(c.size()).toBe(1)
    expect(c.estimate()).toEqual({ offset: 1000, uncertainty: 50 })
  })

  it('reports latest RTT and jitter; ignores impossible samples; resets', () => {
    const c = new ClockSync()
    c.add({ t0: 0, ts: 50, t1: 10 })
    c.add({ t0: 100, ts: 150, t1: 130 })
    expect(c.rttMs()).toBe(30)
    expect(c.jitterMs()).toBe(10)
    c.add({ t0: 200, ts: 250, t1: 150 }) // t1 < t0: ignored
    c.add({ t0: Number.NaN, ts: 250, t1: 300 })
    expect(c.size()).toBe(2)
    c.reset()
    expect(c.estimate()).toBeNull()
    expect(c.rttMs()).toBeNull()
  })

  it('rejects non-finite samples (NaN t1, NaN ts, Infinity t1) without disturbing history', () => {
    const c = new ClockSync()
    c.add({ t0: 0, ts: 1050, t1: 100 })
    c.add({ t0: 10, ts: 1050, t1: Number.NaN })
    c.add({ t0: 10, ts: Number.NaN, t1: 100 })
    c.add({ t0: 10, ts: 1050, t1: Infinity })
    expect(c.size()).toBe(1)
    expect(c.rttMs()).toBe(100)
    expect(c.estimate()).toEqual({ offset: 1000, uncertainty: 50 })
  })
})
