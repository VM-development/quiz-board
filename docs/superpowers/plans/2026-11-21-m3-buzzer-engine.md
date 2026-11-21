# M3 Buzzer Engine Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make buzzing fair to the millisecond. Each phone syncs its clock to the server, stamps a press on `pointerdown` in server time, and the server ranks presses by that corrected time. Arrival time never decides the order. The engine also covers:
- scheduled opening, so every screen arms at the same instant
- a grace window before #1 is locked, and late-press flagging
- early-buzz lockouts and stale-press rejection
- automatic opening modes, and reopening after a wrong answer
- multiple-choice pick timing
- a Buzzer Test screen
- a 100,000-trial simulation that proves the §12 acceptance test

**Architecture:**
- **`shared/`** gains two pure modules: `clock.ts` (the interval-intersection `ClockSync` estimator) and `buzz.ts` (press and pick judging, auto lead, near ties, display lines). The protocol's `Runtime` envelope carries the live timing facts: `bootId`, `buzz.openAt`, `buzz.optionsShownAt`, the player's `lockedUntil`, `buzzTest`, and per-player health.
- **`server/`** gains a `Buzzer` class, owned by the `Hub`. It holds the in-memory timing state and timers and reacts after every appended event. The hub stamps the receive time before parsing and coalesces broadcasts per tick.
- **`web/`**: `useServer` runs clock sync (1 Hz plus bursts) and offline press queueing, the phone gets a `BuzzButton`, and the host gets a Buzzer Test panel.

**Tech Stack:** Node 22, TypeScript strict, `ws`, React 18, Vitest. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-11-21-quiz-board-design.md` §5 (buzzers and timing), §6.1 (MC timing), §10.3, §10.5, §11.5 and §12.2–12.3. **Builds on** M1 (`shared/`) and M2 (server, hub, web). The M2 final review's M3 notes are folded in: re-deriving timers after each event, `openAt` in `Runtime`, `bootId`, receive time stamped before parsing, coalesced broadcasts, and 1 Hz pings with bursts.

## Global Constraints

- Node 22 is keg-only. **Start every shell command with `export PATH=/opt/homebrew/opt/node@22/bin:$PATH;`**.
- **The server clock is `performance.now()`** on the server. `openAt`, `optionsShownAt`, `lockedUntil`, `pressAt`, `recv` and the test `openAt` are all in server milliseconds. Phones convert with `serverTime = performance.now() + offset`.
- **Clock sync:**
  - Each sample bounds the offset: `ts − t1 ≤ offset ≤ ts − t0`.
  - Intersect the samples from the last 60 s and use `offset = (lo+hi)/2` and `uncertainty = (hi−lo)/2`.
  - If the intersection is empty, drop the oldest samples until it isn't.
  - Pings run at 1 Hz, plus a burst of 10 pings 50 ms apart on welcome, on the page becoming visible, on a new server boot, and whenever the buzzers' (or the buzzer test's) `openAt` changes.
  - Reset the samples when the `bootId` changes.
- **Scheduled opening:** `openAt = now + leadMs`. `leadMs` is `settings.buzzLeadMs`, or for `'auto'`, `clamp(round(1.2 × worst RTT among connected players), 150, 400)`. The host's `leadMs` in the command is ignored.
- **Judging a press:**
  - `at = min(pressAt, recv)`.
  - Stale if `at < recv − 2000`.
  - Early if the buzzers aren't open or `at < openAt`. An early press locks the phone out until `at + earlyBuzzLockoutMs`; 0 means no lockout.
  - A press with `at` inside an active lockout is refused (`locked`).
  - Otherwise `reactionMs = at − openAt`.
- **Grace and late presses:** the first queued press starts a `graceMs` timer that appends `buzzLock`. A press is `late` when the queue is locked and it beats #1's `reactionMs`; the reducer places it at position 2 or later.
- **After a wrong answer:** when `afterWrong` is `'reopen'`, the server appends a fresh `buzzOpen`. When it is `'queue'`, the buzzers stay open.
- **Automatic opening:** `buzzOpenMode` `onClue` opens when the clue opens. `afterSec` opens after N seconds if the clue is still open. Neither applies to a Daily Double or to Everyone-answers MC.
- **MC picks:** `elapsedMs = max(0, min(pressAt, recv) − optionsShownAt)`. Stale picks (older than 2 s) are refused.
- **Restart (§10.5):** on startup, an open buzz window becomes `buzzClose` and a running timer becomes `timerStop`. Both are appended by `server`.
- **Buzzer test:** in memory only, never written to the event log. Turning it on is allowed only in the lobby. Its presses use the same judging with no lockout.
- **Offline presses:** queued by the phone and sent after reconnecting only if they belong to the same `bootId` and are under 2 s old. The press `seq` is `Math.floor(performance.timeOrigin + performance.now())`, and the server ignores a repeated `(player, seq)` within the same clue.
- **Display format:** #1 shows reaction time, as in `0.412 s`. Later entries show the margin behind #1, as in `+0.084 s` (or `-0.010 s` for a late press that beat #1). Consecutive entries closer than their combined uncertainty show `≈`.
- **Simulation acceptance (§12.2):** in 100,000 trials, presses 20 ms apart, with 0–150 ms delay in each direction, ±500 ms skew and ±50 ppm drift, have 0 misorders. The same holds for MC pick speed.
- Commit after each task with a message ending in `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Stage files by name; never `git add -A`.

## File Structure

```
shared/src/clock.ts           ClockSync (interval-intersection estimator)          [Task 2]
shared/src/clock.test.ts      unit tests                                           [Task 2]
shared/src/clock.sim.test.ts  100,000-trial simulation (buzz + MC pick)            [Task 2]
shared/src/buzz.ts            judgePress, judgePick, autoLeadMs, isNearTie, isLatePress, buzzLines  [Task 1]
shared/src/buzz.test.ts                                                            [Task 1]
shared/src/protocol.ts        health.offsetSpreadMs, buzzTest msg, Runtime timing fields, PlayerHealth, TestPress  [Task 1]
shared/src/index.ts           + export './clock' (Task 2, after './ids'), + export './buzz' (Task 1, at the end)
server/src/hub.ts             health map + Runtime fields (Task 1); Buzzer wiring, recv stamp, coalesced broadcast (Task 3)
server/src/buzzer.ts          Buzzer: openAt/optionsShownAt, press/pick, grace, auto-open, reopen, lockouts, buzzer test  [Task 3]
server/src/buzzer.test.ts     unit tests with fake timers                          [Task 3]
server/src/buzz.integration.test.ts  real server + simulated phones with skew and delay  [Task 3]
web/src/net/useServer.ts      ClockSync, 1 Hz + bursts, health with offset spread, clock, sendPress queue  [Task 4]
web/src/play/BuzzButton.tsx   big buzzer: ready / armed at openAt / locked / pressed  [Task 4]
web/src/play/PlayPage.tsx     buzz panel during clues and the buzzer test            [Task 4]
web/src/host/BuzzerTest.tsx   host panel: start/arm/end, health table, press order   [Task 4]
web/src/host/HostPage.tsx     health from runtime.host.health (Task 1); BuzzerTest in lobby (Task 4)
web/src/app.css               buzzer + table styles                                  [Task 4]
```

## Execution order

**Wave 1:** Tasks 1 and 2 in parallel. Their only shared file is `shared/src/index.ts`, and they edit different lines of it. **Wave 2:** Tasks 3 and 4 in parallel; Task 3 owns `server/`, and Task 4 owns `web/`. **Then** Task 5, the controller's browser check.

---

### Task 1: Protocol timing fields and buzz rules

**Files:**
- Create: `shared/src/buzz.ts`, `shared/src/buzz.test.ts`
- Modify: `shared/src/protocol.ts`, `shared/src/index.ts` (append `export * from './buzz'` as the last line), `shared/src/protocol.test.ts`
- Modify, to keep the build green: `server/src/hub.ts` (health map, Runtime fields), `server/src/server.test.ts` (health assertion), `web/src/host/HostPage.tsx` (health lookup)

**Interfaces:**
- Produces from `buzz.ts`:
  - `STALE_MS = 2000`
  - `type PressVerdict = { kind:'ok'; at; reactionMs } | { kind:'early'; at; lockUntil } | { kind:'stale' }`
  - `judgePress(pressAt, recv, openAt: number|null, earlyLockoutMs): PressVerdict`
  - `judgePick(pressAt, recv, optionsShownAt: number|null): number|null`
  - `autoLeadMs(rtts: number[]): number`
  - `interface Timed { reactionMs: number; uncertaintyMs: number }`
  - `isNearTie(a: Timed, b: Timed): boolean`
  - `isLatePress(locked: boolean, first: Timed|undefined, reactionMs: number): boolean`
  - `buzzLines(entries: (Timed & { playerId: Id })[]): { playerId; text; tie }[]`
- Produces from `protocol.ts`:
  - `interface PlayerHealth { rttMs; jitterMs; uncertaintyMs; offsetSpreadMs }`
  - `interface TestPress { playerId; reactionMs; uncertaintyMs }`
  - `Runtime` gains `bootId: string`, `buzz: { openAt: number|null; optionsShownAt: number|null }`, `lockedUntil: number|null` and `buzzTest: { openAt: number|null; presses: TestPress[] } | null`.
  - `Runtime.host.rttMs` is **replaced** by `health: Record<Id, PlayerHealth>`.
  - `ClientMsg` `health` gains `offsetSpreadMs?`, and there is a new `{ type:'buzzTest', action:'on'|'off'|'arm' }`.

- [ ] **Step 1: Write the failing tests**

`shared/src/buzz.test.ts`:
```ts
import { describe, expect, it } from 'vitest'
import { autoLeadMs, buzzLines, isLatePress, isNearTie, judgePick, judgePress } from './buzz'

describe('judgePress', () => {
  it('measures reaction from openAt', () => {
    expect(judgePress(1412, 1500, 1000, 250)).toEqual({ kind: 'ok', at: 1412, reactionMs: 412 })
  })
  it('clamps a press later than its receive time to the receive time', () => {
    expect(judgePress(9999, 1300, 1000, 250)).toEqual({ kind: 'ok', at: 1300, reactionMs: 300 })
  })
  it('rejects presses more than 2 s older than their receive time', () => {
    expect(judgePress(1000, 3001, 500, 250)).toEqual({ kind: 'stale' })
    expect(judgePress(1001, 3001, 500, 250).kind).toBe('ok')
  })
  it('flags early presses (before openAt, or buzzers not open) with a lockout', () => {
    expect(judgePress(900, 950, 1000, 250)).toEqual({ kind: 'early', at: 900, lockUntil: 1150 })
    expect(judgePress(900, 950, null, 250)).toEqual({ kind: 'early', at: 900, lockUntil: 1150 })
    expect(judgePress(900, 950, null, 0)).toEqual({ kind: 'early', at: 900, lockUntil: 900 })
  })
})

describe('judgePick', () => {
  it('times from options shown, clamped to the receive time and to zero', () => {
    expect(judgePick(6234, 6300, 5000)).toBe(1234)
    expect(judgePick(9999, 6300, 5000)).toBe(1300)
    expect(judgePick(4990, 5010, 5000)).toBe(0)
  })
  it('is null before options were shown or when stale', () => {
    expect(judgePick(6000, 6100, null)).toBeNull()
    expect(judgePick(1000, 3500, 500)).toBeNull()
  })
})

describe('autoLeadMs', () => {
  it('is 1.2 × the worst RTT, clamped to 150–400 ms', () => {
    expect(autoLeadMs([])).toBe(150)
    expect(autoLeadMs([40, 100])).toBe(150)
    expect(autoLeadMs([200, 50])).toBe(240)
    expect(autoLeadMs([900])).toBe(400)
  })
})

describe('ties, late presses and display lines', () => {
  it('near tie when the gap is below the combined uncertainty', () => {
    expect(isNearTie({ reactionMs: 412, uncertaintyMs: 5 }, { reactionMs: 420, uncertaintyMs: 4 })).toBe(true)
    expect(isNearTie({ reactionMs: 412, uncertaintyMs: 3 }, { reactionMs: 420, uncertaintyMs: 4 })).toBe(false)
  })
  it('late only after the lock and only when beating #1', () => {
    const first = { reactionMs: 400, uncertaintyMs: 3 }
    expect(isLatePress(true, first, 380)).toBe(true)
    expect(isLatePress(true, first, 420)).toBe(false)
    expect(isLatePress(false, first, 380)).toBe(false)
    expect(isLatePress(true, undefined, 380)).toBe(false)
  })
  it('formats #1 as reaction time and others as the margin behind #1', () => {
    const lines = buzzLines([
      { playerId: 'a', reactionMs: 412, uncertaintyMs: 3 },
      { playerId: 'b', reactionMs: 496, uncertaintyMs: 3 },
      { playerId: 'c', reactionMs: 722, uncertaintyMs: 3 },
    ])
    expect(lines.map((l) => l.text)).toEqual(['0.412 s', '+0.084 s', '+0.310 s'])
    expect(lines.map((l) => l.tie)).toEqual([false, false, false])
    expect(buzzLines([{ playerId: 'a', reactionMs: 400, uncertaintyMs: 3 }, { playerId: 'b', reactionMs: 390, uncertaintyMs: 3 }])[1]!.text).toBe(
      '-0.010 s',
    )
    expect(buzzLines([{ playerId: 'a', reactionMs: 412, uncertaintyMs: 10 }, { playerId: 'b', reactionMs: 420, uncertaintyMs: 10 }])[1]!.tie).toBe(true)
  })
})
```

Append to `shared/src/protocol.test.ts`, inside `describe('parseClientMsg', …)`:
```ts
  it('accepts buzzer-test actions and health with offset spread', () => {
    expect(parseClientMsg('{"type":"buzzTest","action":"arm"}').ok).toBe(true)
    expect(parseClientMsg('{"type":"buzzTest","action":"explode"}').ok).toBe(false)
    expect(parseClientMsg('{"type":"health","rttMs":12,"jitterMs":2,"uncertaintyMs":3,"offsetSpreadMs":1.5}').ok).toBe(true)
    expect(parseClientMsg('{"type":"health","rttMs":12,"jitterMs":2,"uncertaintyMs":3}').ok).toBe(true)
  })
```

Run: `export PATH=/opt/homebrew/opt/node@22/bin:$PATH; npx vitest run shared/src/buzz.test.ts shared/src/protocol.test.ts`
Expected: FAIL, because `./buzz` is missing and `buzzTest` is an unknown message.

- [ ] **Step 2: Implement `buzz.ts`**

`shared/src/buzz.ts`:
```ts
import type { Id } from './types'

/** A press or pick claiming to be older than this (relative to when it arrived) is rejected. */
export const STALE_MS = 2000

export type PressVerdict =
  | { kind: 'ok'; at: number; reactionMs: number }
  | { kind: 'early'; at: number; lockUntil: number }
  | { kind: 'stale' }

/**
 * Judge a buzz (spec §5.4). Times are server milliseconds. A press can't have happened after it arrived,
 * so it is clamped to `recv`; one claiming to be over 2 s old is implausible; one before `openAt`
 * (or while buzzers are closed, `openAt === null`) is early and earns a lockout.
 */
export function judgePress(pressAt: number, recv: number, openAt: number | null, earlyLockoutMs: number): PressVerdict {
  const at = Math.min(pressAt, recv)
  if (at < recv - STALE_MS) return { kind: 'stale' }
  if (openAt === null || at < openAt) return { kind: 'early', at, lockUntil: at + earlyLockoutMs }
  return { kind: 'ok', at, reactionMs: at - openAt }
}

/** Milliseconds from options shown to a pick (spec §6.1), with the same clamp and staleness rules; null if not measurable. */
export function judgePick(pressAt: number, recv: number, optionsShownAt: number | null): number | null {
  const at = Math.min(pressAt, recv)
  if (optionsShownAt === null || at < recv - STALE_MS) return null
  return Math.max(0, at - optionsShownAt)
}

/** Lead before buzzers open: 1.2 × the worst recent RTT, clamped to 150–400 ms (spec §5.2). */
export function autoLeadMs(rtts: number[]): number {
  const worst = rtts.length ? Math.max(...rtts) : 0
  return Math.round(Math.min(400, Math.max(150, 1.2 * worst)))
}

export interface Timed {
  reactionMs: number
  uncertaintyMs: number
}

/** Two presses closer together than their combined clock uncertainty can't be told apart. */
export function isNearTie(a: Timed, b: Timed): boolean {
  return Math.abs(a.reactionMs - b.reactionMs) < a.uncertaintyMs + b.uncertaintyMs
}

/** A press that arrives after #1 was locked but would have beaten #1 (spec §5.4 step 5). */
export function isLatePress(locked: boolean, first: Timed | undefined, reactionMs: number): boolean {
  return locked && first !== undefined && reactionMs < first.reactionMs
}

/** "0.412 s" for #1, "+0.084 s" for the others (margin behind #1), with a near-tie flag against the entry above. */
export function buzzLines<T extends Timed & { playerId: Id }>(entries: T[]): { playerId: Id; text: string; tie: boolean }[] {
  const first = entries[0]
  return entries.map((e, i) => {
    if (i === 0) return { playerId: e.playerId, text: `${(e.reactionMs / 1000).toFixed(3)} s`, tie: false }
    const d = e.reactionMs - first!.reactionMs
    return { playerId: e.playerId, text: `${d < 0 ? '-' : '+'}${(Math.abs(d) / 1000).toFixed(3)} s`, tie: isNearTie(entries[i - 1]!, e) }
  })
}
```

Append `export * from './buzz'` as the last line of `shared/src/index.ts`.

- [ ] **Step 3: Implement the protocol changes**

In `shared/src/protocol.ts`:
- Change the `health` schema to:
  ```ts
  z.object({ type: z.literal('health'), rttMs: num().min(0), jitterMs: num().min(0), uncertaintyMs: num().min(0), offsetSpreadMs: num().min(0).optional() }),
  ```
- Add this to the `ClientMsgSchema` union, after `settings`:
  ```ts
  z.object({ type: z.literal('buzzTest'), action: z.enum(['on', 'off', 'arm']) }),
  ```
- Replace the `Runtime` interface with:
  ```ts
  export interface PlayerHealth {
    rttMs: number
    jitterMs: number
    uncertaintyMs: number
    offsetSpreadMs: number
  }

  export interface TestPress {
    playerId: Id
    reactionMs: number
    uncertaintyMs: number
  }

  /**
   * Live, non-event facts sent next to every view. All times are server milliseconds (the server's performance clock).
   * `wifiQr` goes to board and host only; `lockedUntil` is the receiving player's own early-buzz lockout; `host` to the host only.
   */
  export interface Runtime {
    bootId: string
    roomCode: string
    joinUrl: string
    wifiQr: string | null
    connected: Id[]
    buzz: { openAt: number | null; optionsShownAt: number | null }
    lockedUntil: number | null
    buzzTest: { openAt: number | null; presses: TestPress[] } | null
    host?: {
      lanIps: string[]
      lanIp: string
      port: number
      health: Record<Id, PlayerHealth>
      settings: AppSettings
      captive: CaptiveStatus
    }
  }
  ```

- [ ] **Step 4: Keep the server and web compiling**

In `server/src/hub.ts`:
- Add `type PlayerHealth` to the `@quiz/shared` import.
- Replace `private rtt = new Map<Id, number>()` with:
  ```ts
  private health = new Map<Id, PlayerHealth>()
  readonly bootId = newId() // changes on every server start; phones reset their clock sync when it changes
  ```
- `rttOf(id)` becomes `return this.health.get(id)?.rttMs`.
- In the close handler and in `disconnectPlayer`, `this.rtt.delete(…)` becomes `this.health.delete(…)`.
- `case 'health':`
  ```ts
      case 'health':
        if (c.playerId) {
          this.health.set(c.playerId, {
            rttMs: Math.round(m.rttMs),
            jitterMs: Math.round(m.jitterMs),
            uncertaintyMs: Math.round(m.uncertaintyMs),
            offsetSpreadMs: Math.round(m.offsetSpreadMs ?? 0),
          })
          this.broadcast(true)
        }
        return
  ```
- In `runtime(c)`, build `rt` as
  ```ts
      const rt: Runtime = {
        bootId: this.bootId,
        roomCode: this.session.roomCode,
        joinUrl: this.joinUrl(),
        wifiQr: null,
        connected: this.connectedIds(),
        buzz: { openAt: null, optionsShownAt: null },
        lockedUntil: null,
        buzzTest: null,
      }
  ```
  In the host block, replace `rttMs: Object.fromEntries(this.rtt)` with `health: Object.fromEntries(this.health)`. (Task 3 fills in the timing fields.)

In `server/src/server.test.ts`:
- In the "reports phone round-trip times" test, change the predicate to `(m) => m.runtime.host?.health[p.playerId]?.rttMs === 42`.
- Add this test to the `describe('server', …)` block:
  ```ts
  it('sends a boot id that changes on restart', async () => {
    const first = srv.hub.bootId
    expect(first).toMatch(/^[a-z2-9]{10}$/)
    await srv.close()
    srv = await boot()
    expect(srv.hub.bootId).not.toBe(first)
  })
  ```

In `web/src/host/HostPage.tsx`, change `const ms = rt.host?.rttMs[id]` to `const ms = rt.host?.health[id]?.rttMs`.

- [ ] **Step 5: Run everything**

Run: `export PATH=/opt/homebrew/opt/node@22/bin:$PATH; npm test && npm run typecheck && npm run build`
Expected: all tests pass (including the new buzz and protocol tests), the typecheck is clean, and the build succeeds.

- [ ] **Step 6: Commit**

```bash
git add shared/src/buzz.ts shared/src/buzz.test.ts shared/src/protocol.ts shared/src/protocol.test.ts shared/src/index.ts server/src/hub.ts server/src/server.test.ts web/src/host/HostPage.tsx
git commit -m "feat(shared): buzz judging rules; runtime timing fields, player health, buzzer-test message" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Clock sync estimator and the acceptance simulation

**Files:**
- Create: `shared/src/clock.ts`, `shared/src/clock.test.ts`, `shared/src/clock.sim.test.ts`
- Modify: `shared/src/index.ts` (insert `export * from './clock'` directly **after** the `export * from './ids'` line; Task 1 appends at the end of the same file)

**Interfaces:**
- Produces `interface SyncSample { t0; ts; t1 }`, where `t0` and `t1` are the client's send and receive times and `ts` is the server time.
- Produces `class ClockSync(windowMs = 60_000)`, with these methods:
  - `add(s): void`, which ignores a sample with `t1 < t0` or NaN
  - `reset(): void`
  - `estimate(): { offset; uncertainty } | null`, which may drop old samples when the intersection is empty
  - `rttMs(): number | null` (latest)
  - `jitterMs(): number` (standard deviation of the last 10 RTTs)
  - `size(): number`

- [ ] **Step 1: Write the failing tests**

`shared/src/clock.test.ts`:
```ts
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
})
```

`shared/src/clock.sim.test.ts`:
```ts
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
function syncedPhone(rnd: () => number, openAt: number): Phone {
  const skew = (rnd() * 2 - 1) * 500
  const drift = (rnd() * 2 - 1) * 50e-6
  const clock = (t: number) => t * (1 + drift) + skew
  const sync = new ClockSync()
  const ping = (t: number) => {
    const up = rnd() * 150
    const down = rnd() * 150
    sync.add({ t0: clock(t), ts: t + up, t1: clock(t + up + down) })
  }
  for (let t = openAt - 60_000; t < openAt; t += 1000) ping(t)
  for (let k = 0; k < 10; k++) ping(openAt + k * 50)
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
})
```

Run: `export PATH=/opt/homebrew/opt/node@22/bin:$PATH; npx vitest run shared/src/clock.test.ts shared/src/clock.sim.test.ts`
Expected: FAIL, because `./clock` can't be resolved.

- [ ] **Step 2: Implement**

`shared/src/clock.ts`:
```ts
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
    if (!(s.t1 >= s.t0) || !Number.isFinite(s.ts)) return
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
```

Insert `export * from './clock'` right after `export * from './ids'` in `shared/src/index.ts`.

- [ ] **Step 3: Run the tests**

Run: `export PATH=/opt/homebrew/opt/node@22/bin:$PATH; npx vitest run shared/src/clock.test.ts shared/src/clock.sim.test.ts && npm run typecheck`
Expected: the unit tests pass, and both simulations report `misorders 0` along with a printed worst-case error. Put the printed lines in your report.
**If the simulation reports misorders:** don't loosen the test. Report DONE_WITH_CONCERNS with the numbers. The estimator or the sync schedule may need a change, and that is the controller's call.

- [ ] **Step 4: Commit**

```bash
git add shared/src/clock.ts shared/src/clock.test.ts shared/src/clock.sim.test.ts shared/src/index.ts
git commit -m "feat(shared): interval-intersection clock sync with 100k-trial acceptance simulation" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Server buzzer engine

**Files:**
- Create: `server/src/buzzer.ts`, `server/src/buzzer.test.ts`, `server/src/buzz.integration.test.ts`
- Replace: `server/src/hub.ts` (full file below)

**Interfaces:**
- Consumes:
  - from `@quiz/shared`: `judgePress`, `judgePick`, `autoLeadMs`, `isLatePress`, `isDone`, `findClue`, `choiceModeOf`, `ClockSync`, and the types `TestPress`, `PlayerHealth` and `Runtime`
  - from shared test helpers: `Log` and `testGame`, at `../../shared/src/testing`
- Produces `class Buzzer`, constructed as `new Buzzer({ game, state, append, rtts, now? })`, with these members:
  - `openAt`, `optionsShownAt`, `test`
  - `afterEvent(p)`
  - `open(by)`
  - `press(playerId, pressAt, uncertaintyMs, seq, recv)`, which returns an error code or null
  - `pick(playerId, optionId, pressAt, uncertaintyMs, recv)`
  - `setTest(action)`
  - `lockedUntilFor(id)`
  - `close()`
- Error codes returned to phones: `closed`, `stale`, `locked`, `early`, `already`, plus any guard code.
- The hub keeps every M2 behaviour and adds:
  - `hub.buzzer`
  - `buzz`, `pick` and `buzzTest` messages
  - a `buzzOpen` command routed through `buzzer.open('host')`
  - the restart rules (§10.5)
  - broadcasts coalesced per tick
  - receive time stamped before parsing

- [ ] **Step 1: Write the failing unit tests**

`server/src/buzzer.test.ts`:
```ts
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EventPayload, Settings } from '@quiz/shared'
import { Log, testGame } from '../../shared/src/testing'
import { Buzzer } from './buzzer'

/** A Buzzer over an in-memory event log (guarded like the hub), with a manual server clock. */
function rig(settings: Partial<Settings> = {}) {
  const l = new Log(testGame(settings)).join('Anna', 'Ben', 'Chris').host({ type: 'gameStart' })
  let t = 10_000
  const append = (by: string, p: EventPayload): string | null => {
    try {
      l.add(by, p)
    } catch (e) {
      return (e as Error).message.split(': ').pop() ?? 'error'
    }
    b.afterEvent(p)
    return null
  }
  const b: Buzzer = new Buzzer({ game: () => l.game, state: () => l.state, rtts: () => [40, 80], now: () => t, append })
  return { l, b, host: (p: EventPayload) => append('host', p), advance: (ms: number) => (t += ms), now: () => t }
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('Buzzer', () => {
  it('opens after an auto lead of 1.2 × worst RTT, at least 150 ms', () => {
    const r = rig()
    r.host({ type: 'open', clueId: 'open100' })
    expect(r.b.open('host')).toBeNull()
    expect(r.b.openAt).toBe(r.now() + 150)
    const e = r.l.events.at(-1)!
    expect(e.type === 'buzzOpen' && e.leadMs).toBe(150)
  })

  it('uses a fixed lead when configured', () => {
    const r = rig({ buzzLeadMs: 250 })
    r.host({ type: 'open', clueId: 'open100' })
    r.b.open('host')
    expect(r.b.openAt).toBe(r.now() + 250)
  })

  it('ranks by reaction time; a press claiming a time after its arrival is clamped', () => {
    const r = rig()
    r.host({ type: 'open', clueId: 'open100' })
    r.b.open('host')
    const openAt = r.b.openAt!
    expect(r.b.press('p1', openAt + 300, 4, 1, openAt + 350)).toBeNull()
    expect(r.b.press('p2', openAt + 900, 4, 1, openAt + 280)).toBeNull()
    expect(r.l.state.current!.queue.map((q) => [q.playerId, q.reactionMs])).toEqual([
      ['p2', 280],
      ['p1', 300],
    ])
  })

  it('locks out an early press, refuses presses inside the lockout, then accepts', () => {
    const r = rig({ earlyBuzzLockoutMs: 250 })
    r.host({ type: 'open', clueId: 'open100' })
    expect(r.b.press('p1', r.now(), 4, 1, r.now())).toBe('early')
    expect(r.b.lockedUntilFor('p1')).toBe(r.now() + 250)
    r.b.open('host') // openAt = now + 150
    const openAt = r.b.openAt!
    expect(r.b.press('p1', openAt + 10, 4, 2, openAt + 20)).toBe('locked')
    expect(r.b.press('p1', r.now() + 300, 4, 3, r.now() + 310)).toBeNull()
    expect(r.l.state.current!.queue).toHaveLength(1)
  })

  it('a zero lockout disables early-buzz locking', () => {
    const r = rig({ earlyBuzzLockoutMs: 0 })
    r.host({ type: 'open', clueId: 'open100' })
    expect(r.b.press('p1', r.now(), 4, 1, r.now())).toBe('early')
    r.b.open('host')
    expect(r.b.press('p1', r.b.openAt! + 1, 4, 2, r.b.openAt! + 5)).toBeNull()
  })

  it('rejects stale presses and presses with no open clue', () => {
    const r = rig()
    expect(r.b.press('p1', 0, 4, 1, 100)).toBe('closed')
    r.host({ type: 'open', clueId: 'open100' })
    r.b.open('host')
    expect(r.b.press('p1', r.b.openAt! + 100, 4, 1, r.b.openAt! + 2600)).toBe('stale')
  })

  it('ignores a repeated (player, seq): a press re-sent after a reconnect', () => {
    const r = rig()
    r.host({ type: 'open', clueId: 'open100' })
    r.b.open('host')
    const n = r.l.events.length
    expect(r.b.press('p1', r.b.openAt! + 100, 4, 77, r.b.openAt! + 120)).toBeNull()
    expect(r.b.press('p1', r.b.openAt! + 100, 4, 77, r.b.openAt! + 400)).toBeNull()
    expect(r.l.events.length).toBe(n + 1)
  })

  it('locks #1 after the grace window; a later, faster press is flagged late at #2', () => {
    const r = rig({ graceMs: 300 })
    r.host({ type: 'open', clueId: 'open100' })
    r.b.open('host')
    const openAt = r.b.openAt!
    r.b.press('p1', openAt + 400, 4, 1, openAt + 450)
    vi.advanceTimersByTime(299)
    expect(r.l.state.current!.buzzLocked).toBe(false)
    vi.advanceTimersByTime(1)
    expect(r.l.state.current!.buzzLocked).toBe(true)
    r.b.press('p2', openAt + 380, 4, 1, openAt + 700)
    expect(r.l.state.current!.queue.map((q) => [q.playerId, q.late])).toEqual([
      ['p1', false],
      ['p2', true],
    ])
  })

  it('reopens with a fresh lead after a wrong answer when afterWrong is "reopen"', () => {
    const r = rig({ afterWrong: 'reopen' })
    r.host({ type: 'open', clueId: 'open100' })
    r.b.open('host')
    r.b.press('p1', r.b.openAt! + 200, 4, 1, r.b.openAt! + 210)
    r.advance(1000)
    r.host({ type: 'wrong', playerId: 'p1' })
    expect(r.l.events.at(-1)!.type).toBe('buzzOpen')
    expect(r.b.openAt).toBe(r.now() + 150)
    expect(r.l.state.current!.queue).toEqual([])
  })

  it('keeps buzzers open after a wrong answer in queue mode', () => {
    const r = rig({ afterWrong: 'queue' })
    r.host({ type: 'open', clueId: 'open100' })
    r.b.open('host')
    const openAt = r.b.openAt
    r.b.press('p1', openAt! + 200, 4, 1, openAt! + 210)
    r.host({ type: 'wrong', playerId: 'p1' })
    expect(r.l.events.at(-1)!.type).toBe('wrong')
    expect(r.b.openAt).toBe(openAt)
  })

  it('opens when the clue appears (onClue), but not for Everyone-answers MC or a Daily Double', () => {
    const r = rig({ buzzOpenMode: { kind: 'onClue' } })
    r.host({ type: 'open', clueId: 'open100' })
    expect(r.l.state.current!.buzzOpen).toBe(true)
    expect(r.b.openAt).toBe(r.now() + 150)
    r.host({ type: 'close' })
    r.host({ type: 'open', clueId: 'all200' })
    expect(r.l.state.current!.buzzOpen).toBe(false)
    r.host({ type: 'close' })
    r.host({ type: 'open', clueId: 'dd200', ddPlayerId: 'p1' })
    expect(r.l.state.current!.buzzOpen).toBe(false)
  })

  it('opens N seconds after the clue appears (afterSec), unless the clue closed first', () => {
    const r = rig({ buzzOpenMode: { kind: 'afterSec', sec: 2 } })
    r.host({ type: 'open', clueId: 'open100' })
    vi.advanceTimersByTime(1999)
    expect(r.l.state.current!.buzzOpen).toBe(false)
    vi.advanceTimersByTime(1)
    expect(r.l.state.current!.buzzOpen).toBe(true)
    r.host({ type: 'close' })
    r.host({ type: 'open', clueId: 'buzz100' })
    r.host({ type: 'close' })
    vi.advanceTimersByTime(5000)
    expect(r.l.state.current).toBeNull()
  })

  it('times a pick from when options were shown', () => {
    const r = rig()
    r.host({ type: 'open', clueId: 'all200' })
    r.host({ type: 'optionsShow' })
    const shown = r.b.optionsShownAt!
    expect(shown).toBe(r.now())
    expect(r.b.pick('p1', 'b', shown + 1234, 4, shown + 1300)).toBeNull()
    expect(r.l.state.current!.picks[0]!.elapsedMs).toBe(1234)
    expect(r.b.pick('p2', 'a', shown, 4, shown + 2500)).toBe('stale')
  })

  it('clears openAt when the clue closes and lockouts when a new clue opens', () => {
    const r = rig()
    r.host({ type: 'open', clueId: 'open100' })
    r.b.press('p1', r.now(), 4, 1, r.now())
    r.b.open('host')
    r.host({ type: 'close' })
    expect(r.b.openAt).toBeNull()
    r.host({ type: 'open', clueId: 'buzz100' })
    expect(r.b.lockedUntilFor('p1')).toBeNull()
  })

  it('runs a buzzer test without touching the event log', () => {
    const r = rig()
    const n = r.l.events.length
    r.b.setTest('on')
    expect(r.b.test).toEqual({ openAt: null, presses: [] })
    expect(r.b.press('p1', r.now(), 4, 1, r.now())).toBe('closed')
    r.b.setTest('arm')
    const openAt = r.b.test!.openAt!
    expect(openAt).toBe(r.now() + 150)
    expect(r.b.press('p2', openAt - 10, 4, 1, openAt)).toBe('early')
    expect(r.b.press('p2', openAt + 300, 4, 2, openAt + 310)).toBeNull()
    expect(r.b.press('p1', openAt + 200, 4, 3, openAt + 320)).toBeNull()
    expect(r.b.press('p1', openAt + 250, 4, 4, openAt + 330)).toBe('already')
    expect(r.b.test!.presses.map((p) => p.playerId)).toEqual(['p1', 'p2'])
    expect(r.l.events.length).toBe(n)
    r.b.setTest('off')
    expect(r.b.test).toBeNull()
  })
})
```

Run: `export PATH=/opt/homebrew/opt/node@22/bin:$PATH; npx vitest run server/src/buzzer.test.ts`
Expected: FAIL, because `./buzzer` can't be resolved.

- [ ] **Step 2: Implement `buzzer.ts`**

`server/src/buzzer.ts`:
```ts
import { performance } from 'node:perf_hooks'
import {
  autoLeadMs,
  choiceModeOf,
  findClue,
  isDone,
  isLatePress,
  judgePick,
  judgePress,
  type EventPayload,
  type Game,
  type Id,
  type State,
  type TestPress,
} from '@quiz/shared'

export interface BuzzerDeps {
  game: () => Game
  state: () => State
  /** Guard + append + replay (the hub's append). Returns an error code or null. */
  append: (by: string, p: EventPayload) => string | null
  /** Recent round-trip times of connected players, for the automatic lead. */
  rtts: () => number[]
  /** Server clock in ms; defaults to performance.now(). */
  now?: () => number
}

/**
 * Live buzzer timing on the server (spec §5): scheduled opening, press and pick judging, the grace lock,
 * automatic opening, reopening after a wrong answer, early-buzz lockouts, and the buzzer test.
 * Everything here is in memory: after a restart the hub closes any open window (§10.5).
 */
export class Buzzer {
  openAt: number | null = null
  optionsShownAt: number | null = null
  test: { openAt: number | null; presses: TestPress[] } | null = null
  private lockedUntil = new Map<Id, number>()
  private seen = new Set<string>()
  private graceTimer?: NodeJS.Timeout
  private autoTimer?: NodeJS.Timeout
  private readonly now: () => number

  constructor(private readonly d: BuzzerDeps) {
    this.now = d.now ?? (() => performance.now())
  }

  /** Keep timing state and timers in step with the game after every appended event (including undo). */
  afterEvent(p: EventPayload): void {
    const run = this.d.state().current
    if (p.type === 'open') {
      this.seen.clear()
      this.lockedUntil.clear()
      this.optionsShownAt = null
    }
    if (p.type === 'buzzOpen' && run?.buzzOpen) this.openAt = this.now() + p.leadMs
    if (p.type === 'optionsShow' && run?.optionsShown) this.optionsShownAt = this.now()
    if (!run?.buzzOpen) {
      this.openAt = null
      clearTimeout(this.graceTimer)
    } else if (this.openAt === null) this.openAt = this.now() // an undo brought an open window back: treat it as open now
    if (!run) {
      this.optionsShownAt = null
      clearTimeout(this.autoTimer)
    }
    // Side effects that append more events come last: they re-enter afterEvent.
    if (p.type === 'open') this.scheduleAutoOpen()
    if (p.type === 'wrong' && run && !isDone(run) && this.d.game().settings.afterWrong === 'reopen') this.open()
  }

  /** Open buzzers `lead` ms from now so every screen arms at the same instant (spec §5.2). */
  open(by: 'host' | 'server' = 'server'): string | null {
    const st = this.d.game().settings
    const leadMs = st.buzzLeadMs === 'auto' ? autoLeadMs(this.d.rtts()) : st.buzzLeadMs
    return this.d.append(by, { type: 'buzzOpen', leadMs })
  }

  /** A phone's buzz. Returns an error code for the phone, or null when accepted (or a harmless repeat). */
  press(playerId: Id, pressAt: number, uncertaintyMs: number, seq: number, recv: number): string | null {
    if (this.test) return this.testPress(playerId, pressAt, uncertaintyMs, recv)
    const run = this.d.state().current
    if (!run || isDone(run)) return 'closed'
    const key = `${playerId}:${seq}`
    if (this.seen.has(key)) return null // re-sent after a reconnect
    this.seen.add(key)
    const lockoutMs = this.d.game().settings.earlyBuzzLockoutMs
    const v = judgePress(pressAt, recv, run.buzzOpen ? this.openAt : null, lockoutMs)
    if (v.kind === 'stale') return 'stale'
    const lock = this.lockedUntil.get(playerId)
    if (lock !== undefined && v.at < lock) return 'locked'
    if (v.kind === 'early') {
      if (lockoutMs > 0) this.lockedUntil.set(playerId, v.lockUntil)
      return 'early'
    }
    const startsQueue = run.queue.length === 0 && !run.buzzLocked
    const late = isLatePress(run.buzzLocked, run.queue[0], v.reactionMs)
    const err = this.d.append(playerId, { type: 'buzz', playerId, reactionMs: v.reactionMs, uncertaintyMs, late })
    if (!err && startsQueue) this.startGrace()
    return err
  }

  /** A multiple-choice pick, timed from when options were shown (spec §6.1). */
  pick(playerId: Id, optionId: Id, pressAt: number, uncertaintyMs: number, recv: number): string | null {
    const elapsedMs = judgePick(pressAt, recv, this.optionsShownAt)
    if (elapsedMs === null) return 'stale'
    return this.d.append(playerId, { type: 'choicePick', playerId, optionId, elapsedMs, uncertaintyMs })
  }

  setTest(action: 'on' | 'off' | 'arm'): void {
    if (action === 'off') this.test = null
    else if (action === 'on') this.test ??= { openAt: null, presses: [] }
    else this.test = { openAt: this.now() + autoLeadMs(this.d.rtts()), presses: [] }
  }

  lockedUntilFor(id: Id): number | null {
    const u = this.lockedUntil.get(id)
    return u !== undefined && u > this.now() ? u : null
  }

  close(): void {
    clearTimeout(this.graceTimer)
    clearTimeout(this.autoTimer)
  }

  private testPress(playerId: Id, pressAt: number, uncertaintyMs: number, recv: number): string | null {
    const t = this.test!
    if (t.openAt === null) return 'closed'
    const v = judgePress(pressAt, recv, t.openAt, 0)
    if (v.kind !== 'ok') return v.kind
    if (t.presses.some((x) => x.playerId === playerId)) return 'already'
    t.presses.push({ playerId, reactionMs: v.reactionMs, uncertaintyMs })
    t.presses.sort((a, b) => a.reactionMs - b.reactionMs)
    return null
  }

  /** #1 is fixed `graceMs` after the first press arrives, so slower links can still slot in by press time. */
  private startGrace(): void {
    clearTimeout(this.graceTimer)
    this.graceTimer = setTimeout(() => {
      if (this.d.state().current?.buzzOpen) this.d.append('server', { type: 'buzzLock' })
    }, this.d.game().settings.graceMs)
  }

  private scheduleAutoOpen(): void {
    clearTimeout(this.autoTimer)
    const game = this.d.game()
    const run = this.d.state().current
    const clue = run ? findClue(game, run.clueId)?.clue : undefined
    if (!run || !clue || run.ddPlayerId) return
    if (clue.kind === 'choice' && choiceModeOf(game, clue) === 'all') return
    const mode = game.settings.buzzOpenMode
    if (mode.kind === 'onClue') this.open()
    else if (mode.kind === 'afterSec') {
      const clueId = run.clueId
      this.autoTimer = setTimeout(() => {
        const r = this.d.state().current
        if (r?.clueId === clueId && !r.buzzOpen && !isDone(r)) this.open()
      }, (mode.sec ?? 0) * 1000)
    }
  }
}
```

Run: `export PATH=/opt/homebrew/opt/node@22/bin:$PATH; npx vitest run server/src/buzzer.test.ts`
Expected: all 15 tests pass.

- [ ] **Step 3: Write the failing integration tests**

`server/src/buzz.integration.test.ts`:
```ts
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'
import { afterAll, afterEach, describe, expect, it } from 'vitest'
import WebSocket from 'ws'
import { ClockSync, type ClientMsg, type HostView, type ServerMsg, type Settings } from '@quiz/shared'
import { startServer, type RunningServer } from './main'
import { Store } from './store'

type Msg<T extends ServerMsg['type']> = Extract<ServerMsg, { type: T }>
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** A WebSocket client with its own skewed clock and an injected network delay in each direction. */
class SimClient {
  msgs: ServerMsg[] = []
  sync = new ClockSync()
  private wake: (() => void)[] = []
  constructor(
    readonly ws: WebSocket,
    readonly skew: number,
    readonly delay: () => number,
  ) {
    ws.on('message', (d) => {
      const m = JSON.parse(d.toString()) as ServerMsg
      setTimeout(() => {
        if (m.type === 'pong') this.sync.add({ t0: m.t0, ts: m.ts, t1: this.clock() })
        else this.msgs.push(m)
        this.wake.splice(0).forEach((w) => w())
      }, this.delay())
    })
  }
  static open(port: number, skew = 0, delay: () => number = () => 0): Promise<SimClient> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`)
      const c = new SimClient(ws, skew, delay)
      ws.once('open', () => resolve(c))
      ws.once('error', reject)
    })
  }
  clock(): number {
    return performance.now() + this.skew
  }
  serverTime(): number {
    return this.clock() + this.sync.estimate()!.offset
  }
  send(m: ClientMsg | Record<string, unknown>, upMs = this.delay()): void {
    setTimeout(() => this.ws.send(JSON.stringify(m)), upMs)
  }
  async warmUp(n = 40): Promise<void> {
    for (let i = 0; i < n; i++) {
      this.send({ type: 'ping', t0: this.clock() })
      await sleep(25)
    }
    await sleep(400)
  }
  async next<T extends ServerMsg['type']>(type: T, pred: (m: Msg<T>) => boolean = () => true, timeout = 3000): Promise<Msg<T>> {
    const deadline = Date.now() + timeout
    for (;;) {
      const i = this.msgs.findIndex((m) => m.type === type && pred(m as Msg<T>))
      if (i >= 0) return this.msgs.splice(i, 1)[0] as Msg<T>
      if (Date.now() > deadline) throw new Error(`timed out waiting for ${type}; have: ${this.msgs.map((m) => m.type).join(',')}`)
      await new Promise<void>((r) => {
        this.wake.push(r)
        setTimeout(r, 50)
      })
    }
  }
}

const webDir = mkdtempSync(join(tmpdir(), 'quiz-web-'))
writeFileSync(join(webDir, 'index.html'), '<!doctype html><title>Quiz</title>')
afterAll(() => rmSync(webDir, { recursive: true, force: true }))

let dir = ''
let srv: RunningServer | undefined
afterEach(async () => {
  await srv?.close()
  srv = undefined
  rmSync(dir, { recursive: true, force: true })
})

async function boot(settings: Partial<Settings> = {}): Promise<RunningServer> {
  dir = mkdtempSync(join(tmpdir(), 'quiz-buzz-'))
  const st = new Store(dir)
  st.ensureSample()
  const g = st.loadGame('sample')
  st.saveGame({ ...g, settings: { ...g.settings, ...settings } })
  st.close()
  srv = await startServer({ dataDir: dir, webDir, port: 0, captive: false })
  return srv
}
const restart = async () => {
  await srv!.close()
  srv = await startServer({ dataDir: dir, webDir, port: 0, captive: false })
  return srv
}

async function host(s: RunningServer): Promise<SimClient> {
  const h = await SimClient.open(s.port)
  h.send({ type: 'hello', v: 1, role: 'host' }, 0)
  await h.next('welcome')
  return h
}
async function player(s: RunningServer, name: string, skew = 0, delay: () => number = () => 0) {
  const c = await SimClient.open(s.port, skew, delay)
  c.send({ type: 'hello', v: 1, role: 'player', room: s.hub.session.roomCode })
  await c.next('welcome')
  c.send({ type: 'join', name, color: '#ef4444' })
  const w = await c.next('welcome', (m) => !!m.you.playerId)
  return { c, id: w.you.playerId! }
}
const hv = (m: Msg<'view'>) => m.view as HostView

describe('buzzer engine over real sockets', () => {
  it('ranks by corrected press time, not arrival, under ±500 ms skew and 0–150 ms delay', async () => {
    const s = await boot({ graceMs: 400 })
    const rnd = mulberry32(7)
    const h = await host(s)
    const phones = []
    for (const [i, skew] of [500, -500, 250].entries()) phones.push(await player(s, `P${i}`, skew, () => rnd() * 150))
    await Promise.all(phones.map((p) => p.c.warmUp()))
    h.send({ type: 'cmd', cmd: { type: 'gameStart' } }, 0)
    let checked = 0
    for (const [round, clueId] of ['space-100', 'space-300', 'space-500', 'animals-100', 'food-100'].entries()) {
      h.send({ type: 'cmd', cmd: { type: 'open', clueId } }, 0)
      h.send({ type: 'cmd', cmd: { type: 'buzzOpen', leadMs: 0 } }, 0)
      const v = await h.next('view', (m) => hv(m).state.current?.clueId === clueId && m.runtime.buzz.openAt !== null)
      const openAt = v.runtime.buzz.openAt!
      const order = [0, 1, 2].sort(() => rnd() - 0.5)
      const trueAt: number[] = []
      await Promise.all(
        order.map(
          (pi, k) =>
            new Promise<void>((resolve) => {
              setTimeout(
                () => {
                  const p = phones[pi]!
                  trueAt[pi] = performance.now()
                  // the first presser's message travels slowest, so arrival order is the reverse of press order
                  p.c.send({ type: 'buzz', pressAt: p.c.serverTime(), uncertaintyMs: p.c.sync.estimate()!.uncertainty, seq: round + 1 }, 140 - k * 70)
                  resolve()
                },
                Math.max(0, openAt + 300 + k * 20 - performance.now()),
              )
            }),
        ),
      )
      const locked = await h.next('view', (m) => {
        const cur = hv(m).state.current
        return cur?.clueId === clueId && cur.buzzLocked && cur.queue.length === 3
      })
      const byTime = [0, 1, 2].sort((a, b) => trueAt[a]! - trueAt[b]!)
      const gaps = byTime.slice(1).map((pi, i) => trueAt[pi]! - trueAt[byTime[i]!]!)
      if (Math.min(...gaps) >= 15) {
        // only judge rounds where the timers really fired ≥ 15 ms apart (an overloaded event loop can bunch them)
        expect(hv(locked).state.current!.queue.map((q) => q.playerId)).toEqual(byTime.map((i) => phones[i]!.id))
        checked++
      }
      h.send({ type: 'cmd', cmd: { type: 'close' } }, 0)
      await h.next('view', (m) => hv(m).state.current === null)
    }
    expect(checked).toBeGreaterThanOrEqual(3)
  }, 30_000)

  it('locks out an early press, refuses a press inside the lockout, then accepts', async () => {
    const s = await boot({ earlyBuzzLockoutMs: 250, graceMs: 50 })
    const h = await host(s)
    const p = await player(s, 'Anna')
    await p.c.warmUp(10)
    h.send({ type: 'cmd', cmd: { type: 'gameStart' } }, 0)
    h.send({ type: 'cmd', cmd: { type: 'open', clueId: 'space-100' } }, 0)
    await h.next('view', (m) => hv(m).state.current?.clueId === 'space-100')
    const early = p.c.serverTime()
    p.c.send({ type: 'buzz', pressAt: early, uncertaintyMs: 1, seq: 1 }, 0)
    expect((await p.c.next('error')).code).toBe('early')
    const lv = await p.c.next('view', (m) => m.runtime.lockedUntil !== null)
    expect(lv.runtime.lockedUntil!).toBeCloseTo(early + 250, -1)
    h.send({ type: 'cmd', cmd: { type: 'buzzOpen', leadMs: 0 } }, 0)
    const ov = await h.next('view', (m) => m.runtime.buzz.openAt !== null)
    const openAt = ov.runtime.buzz.openAt!
    if (openAt + 10 < early + 250) {
      await sleep(Math.max(0, openAt + 10 - p.c.serverTime()))
      p.c.send({ type: 'buzz', pressAt: p.c.serverTime(), uncertaintyMs: 1, seq: 2 }, 0)
      expect((await p.c.next('error')).code).toBe('locked')
    }
    await sleep(Math.max(0, early + 300 - p.c.serverTime()))
    p.c.send({ type: 'buzz', pressAt: p.c.serverTime(), uncertaintyMs: 1, seq: 3 }, 0)
    await h.next('view', (m) => hv(m).state.current?.queue.length === 1)
  }, 15_000)

  it('rejects a stale press', async () => {
    const s = await boot()
    const h = await host(s)
    const p = await player(s, 'Anna')
    await p.c.warmUp(10)
    h.send({ type: 'cmd', cmd: { type: 'gameStart' } }, 0)
    h.send({ type: 'cmd', cmd: { type: 'open', clueId: 'space-100' } }, 0)
    h.send({ type: 'cmd', cmd: { type: 'buzzOpen', leadMs: 0 } }, 0)
    await h.next('view', (m) => m.runtime.buzz.openAt !== null)
    await sleep(300)
    p.c.send({ type: 'buzz', pressAt: p.c.serverTime() - 5000, uncertaintyMs: 1, seq: 1 }, 0)
    expect((await p.c.next('error')).code).toBe('stale')
  })

  it('a restart closes an open buzz window but keeps the queue, and changes the boot id', async () => {
    const s = await boot({ graceMs: 50 })
    const h = await host(s)
    const p = await player(s, 'Anna')
    await p.c.warmUp(10)
    h.send({ type: 'cmd', cmd: { type: 'gameStart' } }, 0)
    h.send({ type: 'cmd', cmd: { type: 'open', clueId: 'space-100' } }, 0)
    h.send({ type: 'cmd', cmd: { type: 'buzzOpen', leadMs: 0 } }, 0)
    const ov = await h.next('view', (m) => m.runtime.buzz.openAt !== null)
    await sleep(Math.max(0, ov.runtime.buzz.openAt! + 50 - p.c.serverTime()))
    p.c.send({ type: 'buzz', pressAt: p.c.serverTime(), uncertaintyMs: 1, seq: 1 }, 0)
    await h.next('view', (m) => hv(m).state.current?.queue.length === 1)
    const oldBoot = s.hub.bootId
    const s2 = await restart()
    const h2 = await host(s2)
    expect(s2.hub.bootId).not.toBe(oldBoot)
    expect(s2.hub.state.current!.buzzOpen).toBe(false)
    expect(s2.hub.state.current!.queue).toHaveLength(1)
    expect(s2.hub.events.at(-1)!.type).toBe('buzzClose')
    h2.ws.close()
  })

  it('reopens after a wrong answer when afterWrong is "reopen"', async () => {
    const s = await boot({ afterWrong: 'reopen', graceMs: 50 })
    const h = await host(s)
    const p = await player(s, 'Anna')
    await p.c.warmUp(10)
    h.send({ type: 'cmd', cmd: { type: 'gameStart' } }, 0)
    h.send({ type: 'cmd', cmd: { type: 'open', clueId: 'space-100' } }, 0)
    h.send({ type: 'cmd', cmd: { type: 'buzzOpen', leadMs: 0 } }, 0)
    const ov = await h.next('view', (m) => m.runtime.buzz.openAt !== null)
    const firstOpen = ov.runtime.buzz.openAt!
    await sleep(Math.max(0, firstOpen + 50 - p.c.serverTime()))
    p.c.send({ type: 'buzz', pressAt: p.c.serverTime(), uncertaintyMs: 1, seq: 1 }, 0)
    await h.next('view', (m) => hv(m).state.current?.queue.length === 1)
    h.send({ type: 'cmd', cmd: { type: 'wrong', playerId: p.id } }, 0)
    const rv = await h.next('view', (m) => hv(m).state.current?.queue.length === 0 && (m.runtime.buzz.openAt ?? 0) > firstOpen)
    expect(hv(rv).state.current!.buzzOpen).toBe(true)
  })

  it('opens automatically when the clue appears (onClue)', async () => {
    const s = await boot({ buzzOpenMode: { kind: 'onClue' } })
    const h = await host(s)
    h.send({ type: 'cmd', cmd: { type: 'gameStart' } }, 0)
    h.send({ type: 'cmd', cmd: { type: 'open', clueId: 'space-100' } }, 0)
    await h.next('view', (m) => hv(m).state.current?.buzzOpen === true && m.runtime.buzz.openAt !== null)
  })

  it('times an Everyone-answers pick from when options were shown', async () => {
    const s = await boot()
    const h = await host(s)
    const p = await player(s, 'Anna')
    await p.c.warmUp(10)
    h.send({ type: 'cmd', cmd: { type: 'gameStart' } }, 0)
    h.send({ type: 'cmd', cmd: { type: 'open', clueId: 'space-200' } }, 0)
    h.send({ type: 'cmd', cmd: { type: 'optionsShow' } }, 0)
    const ov = await h.next('view', (m) => m.runtime.buzz.optionsShownAt !== null)
    const shown = ov.runtime.buzz.optionsShownAt!
    await sleep(Math.max(0, shown + 150 - p.c.serverTime()))
    p.c.send({ type: 'pick', optionId: 'b', pressAt: shown + 100, uncertaintyMs: 1 }, 0)
    const pv = await h.next('view', (m) => (hv(m).state.current?.picks.length ?? 0) === 1)
    expect(hv(pv).state.current!.picks[0]!.elapsedMs).toBe(100)
  })

  it('runs the buzzer test in the lobby without writing events', async () => {
    const s = await boot()
    const h = await host(s)
    const p = await player(s, 'Anna')
    await p.c.warmUp(10)
    const n = s.hub.events.length
    h.send({ type: 'buzzTest', action: 'on' }, 0)
    h.send({ type: 'buzzTest', action: 'arm' }, 0)
    const tv = await h.next('view', (m) => m.runtime.buzzTest?.openAt != null)
    const openAt = tv.runtime.buzzTest!.openAt!
    await sleep(Math.max(0, openAt + 80 - p.c.serverTime()))
    p.c.send({ type: 'buzz', pressAt: p.c.serverTime(), uncertaintyMs: 1, seq: 1 }, 0)
    const pv = await h.next('view', (m) => m.runtime.buzzTest?.presses.length === 1)
    expect(pv.runtime.buzzTest!.presses[0]!.playerId).toBe(p.id)
    expect(s.hub.events.length).toBe(n)
    h.send({ type: 'buzzTest', action: 'off' }, 0)
    h.send({ type: 'cmd', cmd: { type: 'gameStart' } }, 0)
    await h.next('view', (m) => hv(m).state.phase === 'board' && m.runtime.buzzTest === null)
    h.send({ type: 'buzzTest', action: 'on' }, 0)
    expect((await h.next('error')).code).toBe('phase')
  })
})
```

Run: `export PATH=/opt/homebrew/opt/node@22/bin:$PATH; npx vitest run server/src/buzz.integration.test.ts`
Expected: FAIL. The hub doesn't handle `buzz`, `pick` or `buzzTest` yet, and `runtime.buzz.openAt` is always null.

- [ ] **Step 4: Replace `server/src/hub.ts`**

This is the full file. It keeps every M2 behaviour: the PIN lockout, same-IP resume, the heartbeat, `already-hello`, closing remote hosts on a PIN change, and the `onMessage` try/catch. It also adds the buzzer wiring, the receive-time stamp, coalesced broadcasts and the restart rules.
```ts
import type { IncomingMessage } from 'node:http'
import { performance } from 'node:perf_hooks'
import { WebSocket, type WebSocketServer } from 'ws'
import {
  guard,
  newId,
  newToken,
  parseClientMsg,
  playerById,
  PROTOCOL_VERSION,
  reduce,
  undoTarget,
  viewFor,
  wifiQrString,
  type AppSettings,
  type CaptiveStatus,
  type ClientMsg,
  type Event,
  type EventPayload,
  type Game,
  type Id,
  type PlayerHealth,
  type Role,
  type Runtime,
  type ServerMsg,
  type SettingsPatch,
  type State,
} from '@quiz/shared'
import { Buzzer } from './buzzer'
import { cleanIp, isLoopback, lanIps } from './lan'
import type { SessionFile, Store } from './store'

interface Client {
  role: Role | null
  playerId?: Id
  offered?: Id
  ip: string
  loopback: boolean
  isAlive: boolean
}

export type HostAccess = 'ok' | 'local-only' | 'pin-required' | 'bad-pin'

export function hostAccess(loopback: boolean, pin: string | undefined, hostPin: string | undefined): HostAccess {
  if (loopback) return 'ok'
  if (!hostPin) return 'local-only'
  if (!pin) return 'pin-required'
  return pin === hostPin ? 'ok' : 'bad-pin'
}

/** hostAccess plus a lockout: after a wrong PIN every non-loopback attempt is refused (without checking the PIN) until `delayMs` passes. */
export function pinCheck(
  now: number,
  lockUntil: number,
  loopback: boolean,
  pin: string | undefined,
  hostPin: string | undefined,
  delayMs: number,
): { access: HostAccess; lockUntil: number } {
  if (loopback) return { access: 'ok', lockUntil }
  if (now < lockUntil) return { access: 'bad-pin', lockUntil }
  const access = hostAccess(false, pin, hostPin)
  return { access, lockUntil: access === 'bad-pin' ? now + delayMs : lockUntil }
}

/** Computed once per broadcast and shared by every client's runtime. */
interface SharedRuntime {
  ips: string[]
  lanIp: string
  wifiQr: string | null
  base: Omit<Runtime, 'wifiQr' | 'lockedUntil' | 'host'>
}

/** The live game: one session, its event log and state, the buzzer timing, and every connected screen. */
export class Hub {
  settings: AppSettings
  game: Game
  session: SessionFile
  events: Event[]
  state: State
  captive: CaptiveStatus = { dns: 'off', http: 'off' }
  readonly bootId = newId() // changes on every server start; phones reset their clock sync when it changes
  readonly buzzer: Buzzer
  private clients = new Map<WebSocket, Client>()
  private health = new Map<Id, PlayerHealth>()
  private beat?: NodeJS.Timeout
  private pinLockUntil = 0 // ponytail: global lock, not per-IP; a guesser can lock the real host out for pinDelayMs at a time (loopback is exempt)
  private flushQueued = false
  private flushAll = false

  constructor(
    private store: Store,
    private port: () => number,
    private pinDelayMs = 1000,
  ) {
    this.settings = store.loadSettings()
    const games = store.listGames()
    const gameId = this.settings.lastGameId && games.includes(this.settings.lastGameId) ? this.settings.lastGameId : store.ensureSample()
    this.game = store.loadGame(gameId)
    const loaded = store.loadSession(gameId) ?? store.createSession(gameId)
    this.session = loaded.session
    this.events = loaded.events
    this.state = reduce(this.game, this.events)
    this.buzzer = new Buzzer({
      game: () => this.game,
      state: () => this.state,
      append: (by, p) => this.append(by, p),
      rtts: () => this.connectedIds().flatMap((id) => (this.health.has(id) ? [this.health.get(id)!.rttMs] : [])),
    })
    // spec §10.5: the server clock restarted, so an open buzz window comes back closed and a running timer paused
    if (this.state.current?.buzzOpen) this.append('server', { type: 'buzzClose' })
    if (this.state.timer.status === 'running') this.append('server', { type: 'timerStop' })
    if (this.settings.lastGameId !== gameId) this.saveSettings({ ...this.settings, lastGameId: gameId })
  }

  lanIp(): string {
    const ips = lanIps()
    return this.settings.lanIp && ips.includes(this.settings.lanIp) ? this.settings.lanIp : (ips[0] ?? '127.0.0.1')
  }
  joinUrl(): string {
    return `http://${this.lanIp()}:${this.port()}/play?room=${this.session.roomCode}`
  }
  hasJoined(ip: string): boolean {
    return this.state.players.some((p) => p.ip === ip)
  }
  /** Connected from an IP other than `ip`: a socket from the same IP is presumed stale (a phone that switched networks or slept). */
  private connectedElsewhere(id: Id, ip: string): boolean {
    return [...this.clients.values()].some((c) => c.playerId === id && c.ip !== ip)
  }
  connectedIds(): Id[] {
    return [...new Set([...this.clients.values()].flatMap((c) => (c.playerId ? [c.playerId] : [])))]
  }

  rttOf(id: Id): number | undefined {
    return this.health.get(id)?.rttMs
  }

  /** Ping every socket each interval; one that missed the previous ping is dead (phone dropped silently), so terminate it. */
  startHeartbeat(ms: number): void {
    this.beat = setInterval(() => {
      for (const [ws, c] of this.clients) {
        if (!c.isAlive) {
          ws.terminate()
          continue
        }
        c.isAlive = false
        ws.ping()
      }
    }, ms)
  }

  attach(wss: WebSocketServer): void {
    wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
      const c: Client = { role: null, ip: cleanIp(req.socket.remoteAddress), loopback: isLoopback(req.socket.remoteAddress), isAlive: true }
      this.clients.set(ws, c)
      ws.on('pong', () => (c.isAlive = true))
      // stamp the receive time before any parsing: it bounds when a press can have happened (spec §5.4)
      ws.on('message', (data) => this.onMessage(ws, c, data.toString(), performance.now()))
      ws.on('error', () => {}) // ws emits 'error' for frames over maxPayload before closing; unhandled it would crash the server
      ws.on('close', () => {
        this.clients.delete(ws)
        if (c.playerId && !this.connectedIds().includes(c.playerId)) this.health.delete(c.playerId)
        if (c.role) this.broadcast()
      })
    })
  }

  close(): void {
    clearInterval(this.beat)
    this.buzzer.close()
    for (const ws of this.clients.keys()) ws.terminate()
    this.clients.clear()
  }

  /** Guard, append (fsync), replay, update buzzer timing, broadcast. Returns an error code, or null on success. */
  append(by: string, p: EventPayload): string | null {
    const err = guard(this.game, this.state, p, by)
    if (err) return err
    const e = { ...p, seq: this.events.length + 1, t: Date.now(), by } as Event
    this.store.appendEvent(this.game.id, e)
    this.events.push(e)
    this.state = reduce(this.game, this.events) // ponytail: full replay per event; events are human-paced
    this.buzzer.afterEvent(p)
    this.broadcast()
    return null
  }

  /** Schedule one view per client for the end of this tick: a buzz race can append several events at once. */
  broadcast(onlyHosts = false): void {
    if (!onlyHosts) this.flushAll = true
    if (this.flushQueued) return
    this.flushQueued = true
    queueMicrotask(() => this.flush())
  }

  private flush(): void {
    const onlyHosts = !this.flushAll
    this.flushQueued = this.flushAll = false
    const shared = this.sharedRuntime()
    for (const [ws, c] of this.clients) {
      if (!c.role || (onlyHosts && c.role !== 'host')) continue
      this.send(ws, { type: 'view', seq: this.events.length, ...this.snapshot(c, shared) })
    }
  }

  private sharedRuntime(): SharedRuntime {
    const ips = lanIps()
    const lanIp = this.settings.lanIp && ips.includes(this.settings.lanIp) ? this.settings.lanIp : (ips[0] ?? '127.0.0.1')
    return {
      ips,
      lanIp,
      wifiQr: this.settings.wifi ? wifiQrString(this.settings.wifi) : null,
      base: {
        bootId: this.bootId,
        roomCode: this.session.roomCode,
        joinUrl: `http://${lanIp}:${this.port()}/play?room=${this.session.roomCode}`,
        connected: this.connectedIds(),
        buzz: { openAt: this.buzzer.openAt, optionsShownAt: this.buzzer.optionsShownAt },
        buzzTest: this.buzzer.test,
      },
    }
  }
  private runtime(c: Client, sh: SharedRuntime): Runtime {
    const rt: Runtime = {
      ...sh.base,
      wifiQr: c.role !== 'player' ? sh.wifiQr : null,
      lockedUntil: c.playerId ? this.buzzer.lockedUntilFor(c.playerId) : null,
    }
    if (c.role === 'host')
      rt.host = {
        lanIps: sh.ips,
        lanIp: sh.lanIp,
        port: this.port(),
        health: Object.fromEntries(this.health),
        settings: this.settings,
        captive: this.captive,
      }
    return rt
  }
  private snapshot(c: Client, sh: SharedRuntime = this.sharedRuntime()) {
    return { view: viewFor(this.game, this.state, c.role!, c.playerId), runtime: this.runtime(c, sh) }
  }
  private send(ws: WebSocket, msg: ServerMsg): void {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg))
  }
  private error(ws: WebSocket, code: string, message = code): void {
    this.send(ws, { type: 'error', code, message })
  }
  private welcome(ws: WebSocket, c: Client, token?: string): void {
    this.send(ws, {
      type: 'welcome',
      you: { role: c.role!, ...(c.playerId ? { playerId: c.playerId } : {}), ...(token ? { token } : {}) },
      ...this.snapshot(c),
    })
  }

  private onMessage(ws: WebSocket, c: Client, raw: string, recv: number): void {
    try {
      this.dispatch(ws, c, raw, recv)
    } catch (e) {
      console.warn('[hub] message handler failed:', e)
      this.error(ws, 'internal')
    }
  }

  private dispatch(ws: WebSocket, c: Client, raw: string, recv: number): void {
    const r = parseClientMsg(raw)
    if (!r.ok) return this.error(ws, 'bad-message', r.error)
    const m = r.msg
    if (m.type === 'ping') return this.send(ws, { type: 'pong', t0: m.t0, ts: performance.now() })
    if (m.type === 'hello') return this.hello(ws, c, m)
    if (!c.role) return this.error(ws, 'no-hello')
    switch (m.type) {
      case 'join':
        return this.join(ws, c, m.name, m.color)
      case 'resume':
        return this.resume(ws, c, m.playerId)
      case 'health':
        if (c.playerId) {
          this.health.set(c.playerId, {
            rttMs: Math.round(m.rttMs),
            jitterMs: Math.round(m.jitterMs),
            uncertaintyMs: Math.round(m.uncertaintyMs),
            offsetSpreadMs: Math.round(m.offsetSpreadMs ?? 0),
          })
          this.broadcast(true)
        }
        return
      case 'buzz':
        if (c.role !== 'player' || !c.playerId) return this.error(ws, 'not-joined')
        return this.pressResult(ws, c, this.buzzer.press(c.playerId, m.pressAt, m.uncertaintyMs, m.seq, recv))
      case 'pick':
        if (c.role !== 'player' || !c.playerId) return this.error(ws, 'not-joined')
        return this.pressResult(ws, c, this.buzzer.pick(c.playerId, m.optionId, m.pressAt, m.uncertaintyMs, recv))
      case 'buzzTest':
        if (c.role !== 'host') return this.error(ws, 'host-only')
        if (m.action !== 'off' && this.state.phase !== 'lobby') return this.error(ws, 'phase')
        this.buzzer.setTest(m.action)
        return this.broadcast()
      case 'cmd':
        return c.role === 'host' ? this.command(ws, m.cmd) : this.error(ws, 'host-only')
      case 'settings':
        return c.role === 'host' ? this.updateSettings(m.patch) : this.error(ws, 'host-only')
      default:
        return this.error(ws, 'unsupported', `${m.type} is not available yet`)
    }
  }

  /** Report a refused press to that phone; an early one also refreshes its view so it can show the lockout. */
  private pressResult(ws: WebSocket, c: Client, err: string | null): void {
    if (err === null) {
      if (this.buzzer.test) this.broadcast() // buzzer-test presses change no events, so nothing else broadcasts them
      return
    }
    this.error(ws, err)
    if (err === 'early') this.send(ws, { type: 'view', seq: this.events.length, ...this.snapshot(c) })
  }

  private hello(ws: WebSocket, c: Client, m: Extract<ClientMsg, { type: 'hello' }>): void {
    const refuse = (code: string, message = code) => {
      this.error(ws, code, message)
      ws.close()
    }
    if (c.role) return this.error(ws, 'already-hello')
    if (m.v !== PROTOCOL_VERSION) return refuse('version', 'Please reload the page')
    if (m.role === 'host') {
      const r = pinCheck(Date.now(), this.pinLockUntil, c.loopback, m.pin, this.settings.hostPin, this.pinDelayMs)
      this.pinLockUntil = r.lockUntil
      if (r.access !== 'ok') return refuse(r.access)
    }
    if (m.role === 'player') {
      if (m.room?.toUpperCase() !== this.session.roomCode) return refuse('room', 'This game code is not running here')
      const p = m.token ? this.state.players.find((x) => x.token === m.token) : undefined
      if (p) {
        c.playerId = p.id
        if (p.ip !== c.ip) this.append('server', { type: 'playerToken', playerId: p.id, token: p.token, ip: c.ip })
      } else {
        c.offered = this.state.players.find((x) => x.ip === c.ip && !this.connectedElsewhere(x.id, c.ip))?.id
      }
    }
    c.role = m.role
    this.welcome(ws, c)
    if (c.offered) this.send(ws, { type: 'resumeOffer', playerId: c.offered, name: playerById(this.state, c.offered)!.name })
    this.broadcast()
  }

  private join(ws: WebSocket, c: Client, name: string, color: string): void {
    if (c.role !== 'player' || c.playerId) return this.error(ws, 'already-joined')
    const id = newId()
    const token = newToken()
    c.playerId = id
    let err: string | null = 'internal'
    try {
      err = this.append('server', { type: 'playerJoin', player: { id, name, color, token, ip: c.ip } })
    } finally {
      if (err) c.playerId = undefined
    }
    if (err) return this.error(ws, err)
    c.offered = undefined
    this.welcome(ws, c, token)
  }

  private resume(ws: WebSocket, c: Client, playerId: Id): void {
    if (c.role !== 'player' || c.offered !== playerId || this.connectedElsewhere(playerId, c.ip)) return this.error(ws, 'no-resume')
    const token = newToken()
    c.playerId = playerId
    let err: string | null = 'internal'
    try {
      err = this.append('server', { type: 'playerToken', playerId, token, ip: c.ip })
    } finally {
      if (err) c.playerId = undefined
    }
    if (err) return this.error(ws, err)
    c.offered = undefined
    for (const [other, oc] of this.clients) if (other !== ws && oc.playerId === playerId && oc.ip === c.ip) other.terminate() // stale socket of the same phone
    this.welcome(ws, c, token)
  }

  private command(ws: WebSocket, cmd: EventPayload): void {
    if (cmd.type === 'buzzOpen') {
      const err = this.buzzer.open('host') // the server picks the lead, never the client
      if (err) this.error(ws, err)
      return
    }
    let p = cmd
    if (cmd.type === 'undo') {
      const target = undoTarget(this.events) // never trust the client's targetSeq
      if (target === null) return this.error(ws, 'nothing-to-undo')
      p = { type: 'undo', targetSeq: target }
    }
    const err = this.append('host', p)
    if (err) return this.error(ws, err)
    if (p.type === 'playerKick') this.disconnectPlayer(p.playerId)
  }

  private disconnectPlayer(id: Id): void {
    for (const [ws, c] of this.clients)
      if (c.playerId === id) {
        this.send(ws, { type: 'kicked' })
        c.playerId = undefined
        ws.close()
      }
    this.health.delete(id)
  }

  private saveSettings(next: AppSettings): void {
    this.store.saveSettings(next)
    this.settings = next
  }

  private updateSettings(patch: SettingsPatch): void {
    const next: AppSettings = { ...this.settings }
    if (patch.lanIp !== undefined) next.lanIp = patch.lanIp
    if (patch.wifi === null) delete next.wifi
    else if (patch.wifi) next.wifi = patch.wifi
    if (patch.hostPin === null) delete next.hostPin
    else if (patch.hostPin) next.hostPin = patch.hostPin
    if (patch.captivePortal) next.captivePortal = patch.captivePortal
    if (next.hostPin !== this.settings.hostPin)
      for (const [ws, c] of this.clients)
        if (c.role === 'host' && !c.loopback) {
          this.error(ws, 'pin-required') // remote hosts must re-enter the new PIN
          ws.close()
        }
    this.saveSettings(next)
    this.broadcast()
  }
}
```
Before replacing, diff the current `hub.ts` against this file. If the current one has behaviour that this file lacks, beyond what Task 1 changed, keep that behaviour and report it.

- [ ] **Step 5: Run all server tests (three times) plus the full suite**

Run: `export PATH=/opt/homebrew/opt/node@22/bin:$PATH; for i in 1 2 3; do npx vitest run server/src || break; done; npm test && npm run typecheck`
Expected: the whole suite is green on all three runs, with no flaky failures. The M2 server tests must still pass with the coalesced broadcasts. If an M2 test relied on a view arriving *before* a welcome, adjust its predicate (not its intent) and note it.

- [ ] **Step 6: Commit**

```bash
git add server/src/buzzer.ts server/src/buzzer.test.ts server/src/buzz.integration.test.ts server/src/hub.ts
git commit -m "feat(server): buzzer engine (scheduled open, press judging, grace lock, auto-open, reopen, lockouts, buzzer test)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Phone buzzer, clock sync in the client, and the host Buzzer Test panel

**Files:**
- Replace: `web/src/net/useServer.ts`
- Create: `web/src/play/BuzzButton.tsx`, `web/src/host/BuzzerTest.tsx`
- Modify: `web/src/play/PlayPage.tsx`, `web/src/host/HostPage.tsx`, `web/src/app.css`

**Interfaces:**
- Consumes from `@quiz/shared`: `ClockSync`, `buzzLines`, `PROTOCOL_VERSION`, and the types `ClientMsg`, `ServerMsg`, `Runtime`, `View`, `PublicView`, `State` and `Role`.
- `useServer` now returns `{ …state, send, sendPress, clock }`.
  - `sendPress` sends now, or queues the press for after reconnecting to the same `bootId` if it is under 2 s old.
  - `clock: ServerClock` is `{ now(): number | null; uncertainty(): number }`.
- The phone sends `{ type:'buzz', pressAt: clock.now(), uncertaintyMs, seq: Math.floor(performance.timeOrigin + performance.now()) }` on `pointerdown`.
- This task has no automated web tests. Verify with `npm run typecheck` and `npm run build`. Task 5 is a browser check.

- [ ] **Step 1: Replace `web/src/net/useServer.ts`**

```ts
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ClockSync, PROTOCOL_VERSION, type ClientMsg, type Role, type Runtime, type ServerMsg, type View } from '@quiz/shared'

export type ConnStatus = 'connecting' | 'open' | 'closed' | 'kicked' | 'refused'

export interface ServerState {
  status: ConnStatus
  view: View | null
  runtime: Runtime | null
  playerId: string | null
  resumeOffer: { playerId: string; name: string } | null
  error: { code: string; message: string } | null
  rttMs: number | null
}

/** Server time on this device from the clock-sync estimate (spec §5.1); null until the first pong. */
export interface ServerClock {
  now(): number | null
  uncertainty(): number
}

const INITIAL: ServerState = { status: 'connecting', view: null, runtime: null, playerId: null, resumeOffer: null, error: null, rttMs: null }

/** Error codes after which the server closes the socket and retrying cannot help. */
const REFUSED = new Set(['version', 'room', 'local-only', 'pin-required', 'bad-pin'])

const PRESS_MAX_AGE_MS = 2000
const OFFSET_WINDOW_MS = 30_000

export const tokenKey = (room: string) => `quiz:token:${room}`

export const local = {
  get(k: string): string | null {
    try {
      return localStorage.getItem(k)
    } catch {
      return null
    }
  },
  set(k: string, v: string): void {
    try {
      localStorage.setItem(k, v)
    } catch {
      // private mode: reconnect falls back to the server's resume-by-IP offer
    }
  },
  del(k: string): void {
    try {
      localStorage.removeItem(k)
    } catch {
      // ignore
    }
  },
}

/** One WebSocket to the quiz server: hello, reconnect with backoff, clock sync, health, token storage, offline presses. */
export function useServer(role: Role, opts: { room?: string; pin?: string } = {}) {
  const [state, setState] = useState<ServerState>(INITIAL)
  const wsRef = useRef<WebSocket | null>(null)
  const syncRef = useRef(new ClockSync())
  const bootRef = useRef<string | null>(null)
  const pendingRef = useRef<{ msg: ClientMsg; at: number; boot: string | null }[]>([])
  const { room, pin } = opts

  const send = useCallback((m: ClientMsg) => {
    const ws = wsRef.current
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m))
  }, [])

  /** Send a press now, or hold it and send it after reconnecting to the same server boot while it is under 2 s old (spec §11.5). */
  const sendPress = useCallback((m: ClientMsg) => {
    const ws = wsRef.current
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m))
    else pendingRef.current.push({ msg: m, at: performance.now(), boot: bootRef.current })
  }, [])

  const clock = useMemo<ServerClock>(
    () => ({
      now: () => {
        const e = syncRef.current.estimate()
        return e ? performance.now() + e.offset : null
      },
      uncertainty: () => syncRef.current.estimate()?.uncertainty ?? 0,
    }),
    [],
  )

  useEffect(() => {
    if (role === 'player' && !room) return // nothing to join
    let stopped = false
    let refused = false
    let retry = 500
    let retryTimer: number | undefined
    let pinger: number | undefined
    let visTimer: number | undefined
    let connectTimer: number | undefined
    let bursts: number[] = []
    let lastPong = performance.now()
    let lastHealth = 0
    let lastOpenAt: number | null = null
    const offsets: { t: number; offset: number }[] = []
    const sync = syncRef.current

    const ping = (ws: WebSocket) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'ping', t0: performance.now() } satisfies ClientMsg))
    }
    /** Ten quick pings 50 ms apart sharpen the clock estimate right when timing matters. */
    const burst = (ws: WebSocket) => {
      for (let k = 0; k < 10; k++) bursts.push(window.setTimeout(() => ping(ws), k * 50))
    }
    const clearBursts = () => {
      bursts.forEach((b) => window.clearTimeout(b))
      bursts = []
    }

    /** The socket may say OPEN while the phone is asleep and the link is gone: drop it and reconnect now. */
    const dead = () => {
      if (stopped || refused) return
      const ws = wsRef.current
      if (ws) {
        ws.onclose = ws.onmessage = ws.onopen = null
        ws.close()
      }
      window.clearInterval(pinger)
      window.clearTimeout(visTimer)
      window.clearTimeout(connectTimer)
      clearBursts()
      setState((s) => ({ ...s, status: 'closed' }))
      retry = 500
      connect()
    }

    const connect = () => {
      window.clearTimeout(retryTimer)
      const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`)
      wsRef.current = ws
      setState((s) => ({ ...s, status: 'connecting' }))
      // a half-dead network can leave CONNECTING hanging for minutes: give up after 4 s so the retry loop runs
      connectTimer = window.setTimeout(() => {
        if (ws.readyState === WebSocket.CONNECTING) ws.close()
      }, 4000)

      ws.onopen = () => {
        window.clearTimeout(connectTimer)
        retry = 500
        lastPong = performance.now()
        const token = room ? (local.get(tokenKey(room)) ?? undefined) : undefined
        const hello: ClientMsg = { type: 'hello', v: PROTOCOL_VERSION, role, room, token, pin }
        ws.send(JSON.stringify(hello))
        pinger = window.setInterval(() => {
          if (performance.now() - lastPong > 6000) return dead()
          ping(ws)
        }, 1000)
      }

      ws.onmessage = (ev) => {
        let m: ServerMsg
        try {
          m = JSON.parse(String(ev.data)) as ServerMsg
        } catch {
          return // ignore bad frames
        }
        switch (m.type) {
          case 'welcome': {
            lastPong = performance.now()
            if (m.you.token && room) local.set(tokenKey(room), m.you.token)
            if (m.runtime.bootId !== bootRef.current) {
              // the server restarted, and so did its clock: old samples and queued presses are meaningless
              sync.reset()
              offsets.length = 0
              bootRef.current = m.runtime.bootId
            }
            const fresh = pendingRef.current.filter((q) => q.boot === m.runtime.bootId && performance.now() - q.at < PRESS_MAX_AGE_MS)
            pendingRef.current = []
            for (const q of fresh) ws.send(JSON.stringify(q.msg))
            burst(ws)
            lastOpenAt = m.runtime.buzz.openAt ?? m.runtime.buzzTest?.openAt ?? null
            setState((s) => ({
              ...s,
              status: 'open',
              error: null,
              view: m.view,
              runtime: m.runtime,
              playerId: m.you.playerId ?? null,
              resumeOffer: null, // the server sends any resumeOffer after welcome
            }))
            return
          }
          case 'view': {
            const openAt = m.runtime.buzz.openAt ?? m.runtime.buzzTest?.openAt ?? null
            if (openAt !== null && openAt !== lastOpenAt) burst(ws) // buzzers about to open: sharpen the clock now
            lastOpenAt = openAt
            setState((s) => ({ ...s, view: m.view, runtime: m.runtime }))
            return
          }
          case 'resumeOffer':
            setState((s) => ({ ...s, resumeOffer: { playerId: m.playerId, name: m.name } }))
            return
          case 'pong': {
            const now = performance.now()
            lastPong = now
            window.clearTimeout(visTimer)
            sync.add({ t0: m.t0, ts: m.ts, t1: now })
            const est = sync.estimate()
            if (est) {
              offsets.push({ t: now, offset: est.offset })
              while (offsets.length && offsets[0]!.t < now - OFFSET_WINDOW_MS) offsets.shift()
            }
            setState((s) => ({ ...s, rttMs: Math.round(now - m.t0) }))
            if (role === 'player' && est && Date.now() - lastHealth > 5000) {
              lastHealth = Date.now()
              const os = offsets.map((o) => o.offset)
              const health: ClientMsg = {
                type: 'health',
                rttMs: sync.rttMs() ?? now - m.t0,
                jitterMs: sync.jitterMs(),
                uncertaintyMs: est.uncertainty,
                offsetSpreadMs: os.length ? Math.max(...os) - Math.min(...os) : 0,
              }
              ws.send(JSON.stringify(health))
            }
            return
          }
          case 'error':
            if (REFUSED.has(m.code)) refused = true
            setState((s) => ({
              ...s,
              error: { code: m.code, message: m.message },
              status: refused ? 'refused' : s.status,
              resumeOffer: m.code === 'no-resume' ? null : s.resumeOffer, // offer is stale: show the join form
            }))
            return
          case 'kicked':
            stopped = true
            if (room) local.del(tokenKey(room))
            setState((s) => ({ ...s, status: 'kicked' }))
            return
        }
      }

      ws.onclose = () => {
        window.clearInterval(pinger)
        window.clearTimeout(visTimer)
        window.clearTimeout(connectTimer)
        clearBursts()
        if (stopped || refused) return
        setState((s) => ({ ...s, status: 'closed' }))
        retryTimer = window.setTimeout(connect, retry)
        retry = Math.min(retry * 2, 5000)
      }
    }

    const onVisible = () => {
      if (document.visibilityState !== 'visible' || stopped || refused) return
      const ws = wsRef.current
      if (ws?.readyState === WebSocket.CLOSED) {
        retry = 500
        connect()
      } else if (ws?.readyState === WebSocket.CONNECTING) {
        dead() // stuck connecting while the page was hidden: start over now
      } else if (ws?.readyState === WebSocket.OPEN) {
        burst(ws) // the phone slept: resync the clock, and check the link is alive
        window.clearTimeout(visTimer)
        visTimer = window.setTimeout(dead, 2500) // no pong: the link died while the screen was locked
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    connect()
    return () => {
      stopped = true
      document.removeEventListener('visibilitychange', onVisible)
      window.clearTimeout(retryTimer)
      window.clearInterval(pinger)
      window.clearTimeout(visTimer)
      window.clearTimeout(connectTimer)
      clearBursts()
      wsRef.current?.close()
    }
  }, [role, room, pin])

  return { ...state, send, sendPress, clock }
}
```
Before replacing, diff the current file against this one. If the current file has behaviour this one lacks, keep it and report it.

- [ ] **Step 2: Create `web/src/play/BuzzButton.tsx`**

```tsx
import { useEffect, useState, type CSSProperties } from 'react'
import type { ServerClock } from '../net/useServer'

interface Props {
  color: string
  /** Server time the buzzers arm; null while closed. Pressing before it still sends (and earns an early-buzz lockout). */
  openAt: number | null
  /** This phone's early-buzz lockout end (server time), if any. */
  lockedUntil: number | null
  /** Already buzzed this round. */
  pressed: boolean
  /** Overrides the text, e.g. "#2" or "You're answering". */
  label?: string
  disabled?: boolean
  clock: ServerClock
  onPress: (pressAt: number) => void
}

/** The phone's buzzer: arms exactly at `openAt` on the synced clock, records the press on pointerdown (spec §5.3). */
export function BuzzButton(p: Props) {
  const [, rerender] = useState(0)
  const now = p.clock.now()

  // wake up exactly when the button arms or a lockout ends; poll briefly until the clock has its first estimate
  useEffect(() => {
    const n = p.clock.now()
    const next = n === null ? [200] : [p.openAt, p.lockedUntil].filter((x): x is number => x !== null && x > n).map((x) => x - n + 5)
    if (!next.length) return
    const t = window.setTimeout(() => rerender((x) => x + 1), Math.min(...next))
    return () => window.clearTimeout(t)
  })

  const armed = now !== null && p.openAt !== null && now >= p.openAt
  const locked = now !== null && p.lockedUntil !== null && now < p.lockedUntil
  const text = p.label ?? (p.pressed ? 'Buzzed!' : locked ? 'Too early, wait' : armed ? 'BUZZ' : 'Get ready')

  const down = () => {
    if (p.disabled || p.pressed) return
    const t = p.clock.now()
    if (t === null) return
    navigator.vibrate?.(30) // Android only; iOS ignores it
    p.onPress(t)
  }

  return (
    <button
      className={`buzz${armed && !p.pressed && !locked ? ' armed' : ''}${locked ? ' locked' : ''}`}
      style={{ '--c': p.color } as CSSProperties}
      disabled={p.disabled}
      onPointerDown={down}
      onContextMenu={(e) => e.preventDefault()}
    >
      {text}
    </button>
  )
}
```

- [ ] **Step 3: Update `web/src/play/PlayPage.tsx`**

Change the imports at the top to:
```tsx
import { useState, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import type { PublicView, Runtime } from '@quiz/shared'
import { useServer, type ServerClock } from '../net/useServer'
import { PLAYER_COLORS } from '../ui/colors'
import { errorText } from '../ui/errors'
import { BuzzButton } from './BuzzButton'
```

Add this component above `export function PlayPage()`:
```tsx
/** What the buzzer area shows: the buzzer test, the live clue's buzzer, or nothing between clues. */
function BuzzPanel(props: { view: PublicView; rt: Runtime; meId: string; color: string; clock: ServerClock; onPress: (pressAt: number) => void }): ReactNode {
  const { view, rt, meId, color, clock, onPress } = props
  const me = view.players.find((p) => p.id === meId)
  if (!me) return null
  if (rt.buzzTest) {
    const pos = rt.buzzTest.presses.findIndex((p) => p.playerId === meId)
    const label = pos >= 0 ? `#${pos + 1}` : rt.buzzTest.openAt === null ? 'Buzzer test' : undefined
    return <BuzzButton color={color} openAt={rt.buzzTest.openAt} lockedUntil={null} pressed={pos >= 0} label={label} clock={clock} onPress={onPress} />
  }
  const cur = view.current
  if (view.phase !== 'clue' || !cur) return null
  if (cur.ddPlayerId) return <p className="buzz-msg">Daily Double</p>
  if (cur.kind === 'choice' && cur.choiceMode === 'all') return <p className="buzz-msg">Look at the TV</p>
  const verdict = cur.judgments[me.scorerId]
  if (verdict === true) return <p className="buzz-msg">Correct!</p>
  if (verdict === false)
    return <BuzzButton color={color} openAt={null} lockedUntil={null} pressed label="Not this time" disabled clock={clock} onPress={onPress} />
  const pos = cur.queue.findIndex((q) => q.scorerId === me.scorerId)
  const answering = cur.queue.find((q) => !(q.scorerId in cur.judgments))
  const label = pos < 0 ? undefined : answering?.scorerId === me.scorerId ? "You're answering" : `#${pos + 1}`
  return (
    <BuzzButton
      color={color}
      openAt={cur.buzzOpen ? rt.buzz.openAt : null}
      lockedUntil={rt.lockedUntil}
      pressed={pos >= 0}
      label={label}
      clock={clock}
      onPress={onPress}
    />
  )
}
```

Replace the final `return (…)` block of `PlayPage`, the one that renders `<main className="phone joined" …>`, with:
```tsx
  const press = (pressAt: number) =>
    s.sendPress({ type: 'buzz', pressAt, uncertaintyMs: s.clock.uncertainty(), seq: Math.floor(performance.timeOrigin + performance.now()) })
  const panel = s.runtime ? <BuzzPanel view={s.view} rt={s.runtime} meId={me.id} color={me.color} clock={s.clock} onPress={press} /> : null
  const score = s.view.scores[me.scorerId] ?? 0
  if (panel)
    return (
      <main className="phone joined buzzing" style={{ '--c': me.color } as CSSProperties}>
        <header className="me">
          <span>{me.name}</span>
          <b>{score}</b>
        </header>
        {panel}
        {s.status !== 'open' ? <p className="warn">Reconnecting…</p> : <span />}
      </main>
    )
  return (
    <main className="phone joined" style={{ '--c': me.color } as CSSProperties}>
      <p className="muted">You're in</p>
      <h1>{me.name}</h1>
      <p className="score">{score}</p>
      <p className="muted">Keep this page open, and turn off auto-lock so your screen stays on.</p>
      {s.status !== 'open' && <p className="warn">Reconnecting…</p>}
    </main>
  )
```

- [ ] **Step 4: Create `web/src/host/BuzzerTest.tsx`**

```tsx
import { buzzLines, type ClientMsg, type Runtime, type State } from '@quiz/shared'

/** Lobby tool: everyone presses; the host sees each phone's timing quality and the press order (spec §5.6). Nothing is scored. */
export function BuzzerTest({ state, rt, send }: { state: State; rt: Runtime; send: (m: ClientMsg) => void }) {
  const test = rt.buzzTest
  const health = rt.host?.health ?? {}
  const name = (id: string) => state.players.find((p) => p.id === id)?.name ?? 'Unknown'
  const action = (a: 'on' | 'off' | 'arm') => send({ type: 'buzzTest', action: a })
  return (
    <section className="buzzer-test">
      <h2>Buzzer test</h2>
      <p className="muted">Everyone presses their buzzer. Check each phone's timing before the game.</p>
      <div className="row">
        {!test ? (
          <button onClick={() => action('on')}>Start buzzer test</button>
        ) : (
          <>
            <button onClick={() => action('arm')}>{test.openAt === null ? 'Open buzzers' : 'New round'}</button>
            <button onClick={() => action('off')}>End test</button>
          </>
        )}
      </div>
      <table className="health-table">
        <thead>
          <tr>
            <th>Player</th>
            <th>Round trip</th>
            <th>Jitter</th>
            <th>Uncertainty</th>
            <th>Clock drift (30 s)</th>
          </tr>
        </thead>
        <tbody>
          {state.players.map((p) => {
            const h = health[p.id]
            return (
              <tr key={p.id}>
                <td>{p.name}</td>
                {h ? (
                  <>
                    <td>{h.rttMs} ms</td>
                    <td>{h.jitterMs} ms</td>
                    <td>±{h.uncertaintyMs} ms</td>
                    <td>{h.offsetSpreadMs} ms</td>
                  </>
                ) : (
                  <td colSpan={4} className="muted">
                    no data yet
                  </td>
                )}
              </tr>
            )
          })}
        </tbody>
      </table>
      {test && test.presses.length > 0 && (
        <ol className="order">
          {buzzLines(test.presses).map((l) => (
            <li key={l.playerId}>
              <b>{name(l.playerId)}</b> {l.text}
              {l.tie ? ' ≈' : ''}
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
```

- [ ] **Step 5: Show the panel on the host screen**

In `web/src/host/HostPage.tsx`:
- add `import { BuzzerTest } from './BuzzerTest'`
- render `{state.phase === 'lobby' && <BuzzerTest state={state} rt={rt} send={s.send} />}` immediately before `<SettingsForm …/>`

- [ ] **Step 6: Styles**

Append to `web/src/app.css`:
```css
/* Phone buzzer */
.phone.joined.buzzing { justify-content: space-between; padding-top: 16px; }
.me { display: flex; justify-content: space-between; width: 100%; font-size: 1.2rem; font-weight: 700; }
.buzz {
  width: min(78vmin, 420px); aspect-ratio: 1; border-radius: 50%; border: none;
  font-size: 2rem; font-weight: 800; color: var(--fg);
  background: color-mix(in srgb, var(--c) 30%, #1a1f2b);
  transition: transform 0.08s ease-out, background 0.15s, box-shadow 0.15s;
  touch-action: manipulation; -webkit-tap-highlight-color: transparent;
}
.buzz.armed { background: var(--c); color: #0b0d12; box-shadow: 0 0 0 6px color-mix(in srgb, var(--c) 45%, transparent), 0 0 60px var(--c); }
.buzz:active:not(:disabled) { transform: scale(0.95); }
.buzz.locked { background: #3a3f4b; }
.buzz:disabled { opacity: 0.55; }
.buzz-msg { font-size: 2rem; font-weight: 800; text-align: center; }
@media (prefers-reduced-motion: reduce) { .buzz { transition: none; } }

/* Host buzzer test */
.buzzer-test { display: flex; flex-direction: column; gap: 12px; }
.buzzer-test .row { display: flex; gap: 8px; }
.health-table { width: 100%; border-collapse: collapse; }
.health-table th, .health-table td { padding: 6px 8px; border-bottom: 1px solid var(--line); text-align: left; }
.health-table th { color: var(--muted); font-weight: 600; }
.order { font-size: 1.2rem; margin: 0; padding-left: 1.4em; }
```

- [ ] **Step 7: Verify and commit**

Run: `export PATH=/opt/homebrew/opt/node@22/bin:$PATH; npm run typecheck && npm run build && npm test`
Expected: everything is clean.

```bash
git add web/src/net/useServer.ts web/src/play/BuzzButton.tsx web/src/play/PlayPage.tsx web/src/host/BuzzerTest.tsx web/src/host/HostPage.tsx web/src/app.css
git commit -m "feat(web): clock sync on every screen, phone buzzer, host buzzer test" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Browser check (controller)

This task is run by the controller, not a subagent.

- [ ] Run `npm run build`, then restart the server on the new code.
- [ ] On the host screen in the lobby, start the buzzer test. In a phone-sized tab already joined as a player, the button shows "Buzzer test". After **Open buzzers**, it turns "BUZZ" at `openAt`. Press it: the host shows `1. Anna 0.xxx s`, and the health table shows the round trip, jitter, uncertainty and drift.
- [ ] Press before opening in a new round, and expect "early" (no lockout in the test; it's refused).
- [ ] Take screenshots of the host panel and the phone buzzer (ready, armed and pressed), and send them to the user.

## M3 done when

- `npm test` passes, including the 100,000-trial simulations (0 misorders, with the worst error printed) and the over-the-socket ranking test. `npm run typecheck` and `npm run build` are clean.
- The browser check shows the buzzer test working end to end.

## Not in M3

- The board's clue view, buzz pills, "buzzers open" light, the host clue controls and keyboard shortcuts, MC option screens, the Daily Double and final-round phone flows, and the timer are all M5.
- Glass styling is M4.
- Phone-only checks (screen lock, real Wi-Fi jitter) stay on the user's checklist.
