import { describe, expect, it } from 'vitest'
import { ClockSync } from './clock'

function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

interface Phone {
  clock: (trueT: number) => number
  sync: ClockSync
}

/**
 * A phone with ±500 ms skew and ±50 ppm drift that synced at 1 Hz for 60 s, then a burst of 10 pings 50 ms apart
 * when buzzers open at `openAt`. Every message waits 0–150 ms in each direction. The server clock is true time.
 */
function syncedPhone(rnd: () => number, openAt: number, warmSec = 60, burst = 10): Phone {
  const skew = (rnd() * 2 - 1) * 500
  const drift = (rnd() * 2 - 1) * 50e-6
  const clock = (t: number) => t * (1 + drift) + skew
  const sync = new ClockSync()
  const ping = (t: number) => {
    const up = rnd() * 150
    const down = rnd() * 150
    sync.add({ t0: clock(t), ts: t + up, t1: clock(t + up + down) })
  }
  for (let t = openAt - warmSec * 1000; t < openAt; t += 1000) ping(t)
  for (let k = 0; k < burst; k++) ping(openAt + k * 50)
  return { clock, sync }
}

const toServer = (p: Phone, trueT: number) => p.clock(trueT) + p.sync.estimate()!.offset

describe('clock-sync simulation (spec §12.2)', () => {
  it('ranks buzzes 20 ms apart correctly in 100,000 trials; all arrive within the 300 ms grace window', () => {
    const rnd = mulberry32(20261121)
    let wrong = 0
    let worst = 0
    let spread = 0
    for (let i = 0; i < 100_000; i++) {
      const openAt = 100_000 + rnd() * 1e6
      const a = syncedPhone(rnd, openAt)
      const b = syncedPhone(rnd, openAt)
      const tA = openAt + 600 + rnd() * 3000
      const tB = tA + 20
      const eA = toServer(a, tA)
      const eB = toServer(b, tB)
      worst = Math.max(worst, Math.abs(eA - tA), Math.abs(eB - tB))
      if (!(eA < eB)) wrong++
      spread = Math.max(spread, Math.abs(tA + rnd() * 150 - (tB + rnd() * 150)))
    }
    console.info(`[sim] buzz: worst offset error ${worst.toFixed(2)} ms over 200,000 estimates; misorders ${wrong}`)
    expect(wrong).toBe(0)
    expect(spread).toBeLessThan(300)
  }, 120_000)

  it('ranks multiple-choice picks 20 ms apart correctly in 100,000 trials', () => {
    const rnd = mulberry32(42)
    let wrong = 0
    for (let i = 0; i < 100_000; i++) {
      const shownAt = 100_000 + rnd() * 1e6
      const a = syncedPhone(rnd, shownAt)
      const b = syncedPhone(rnd, shownAt)
      const tA = shownAt + 500 + rnd() * 20_000
      const tB = tA + 20
      if (!(toServer(a, tA) - shownAt < toServer(b, tB) - shownAt)) wrong++
    }
    console.info(`[sim] MC picks: misorders ${wrong}`)
    expect(wrong).toBe(0)
  }, 120_000)

  it('prints misorder margins and cold-start rates (information only, 20,000 trials)', () => {
    const rnd = mulberry32(99)
    const N = 20_000
    const misorders = (gap: number, warmSec: number) => {
      let wrong = 0
      let maxDiff = 0
      for (let i = 0; i < N; i++) {
        const openAt = 100_000 + rnd() * 1e6
        const a = syncedPhone(rnd, openAt, warmSec)
        const b = syncedPhone(rnd, openAt, warmSec)
        const tA = openAt + 600 + rnd() * 3000
        const eA = toServer(a, tA)
        const eB = toServer(b, tA + gap)
        maxDiff = Math.max(maxDiff, Math.abs(eA - tA - (eB - tA - gap)))
        if (!(eA < eB)) wrong++
      }
      return { wrong, maxDiff }
    }
    for (const gap of [10, 5]) {
      const m = misorders(gap, 60)
      console.info(`[sim] warm phones, ${gap} ms gap: misorders ${m.wrong}/${N}; max |errA - errB| ${m.maxDiff.toFixed(2)} ms`)
    }
    console.info(`[sim] cold phones (10-ping burst, n=10), 20 ms gap: misorders ${misorders(20, 0).wrong}/${N}`)
    console.info(`[sim] 20 samples (burst + 10 s at 1 Hz), 20 ms gap: misorders ${misorders(20, 10).wrong}/${N}`)
  }, 60_000)
})
