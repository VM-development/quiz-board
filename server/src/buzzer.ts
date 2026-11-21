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
  private everOpened = false // buzzers opened at least once for the current clue (afterSec must not reopen after a host close)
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
      this.everOpened = false
    }
    if (p.type === 'gameStart') this.test = null
    if (p.type === 'buzzOpen') {
      this.everOpened = true
      clearTimeout(this.graceTimer) // a grace timer from the previous window must not lock this one
    }
    if (p.type === 'buzzOpen' && run?.buzzOpen) this.openAt = this.now() + p.leadMs
    if (p.type === 'optionsShow' && run?.optionsShown) this.optionsShownAt = this.now()
    if (!run?.buzzOpen) {
      this.openAt = null
      clearTimeout(this.graceTimer)
    } else if (this.openAt === null) this.openAt = this.now() // an undo brought an open window back: treat it as open now
    if (run?.queue.length === 0) clearTimeout(this.graceTimer) // the first press is gone (undo, wrong): nothing to lock yet
    if (run?.optionsShown && this.optionsShownAt === null) this.optionsShownAt = this.now() // restart or undo: time picks from now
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
    return this.d.append(by, { type: 'buzzOpen', leadMs: this.leadMs() })
  }

  private leadMs(): number {
    const lead = this.d.game().settings.buzzLeadMs
    return lead === 'auto' ? autoLeadMs(this.d.rtts()) : lead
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
    else this.test = { openAt: this.now() + this.leadMs(), presses: [] }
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
    const clueId = this.d.state().current?.clueId
    const openAt = this.openAt
    this.graceTimer = setTimeout(() => {
      const cur = this.d.state().current
      if (cur?.buzzOpen && cur.clueId === clueId && this.openAt === openAt) this.d.append('server', { type: 'buzzLock' })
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
        if (r?.clueId === clueId && !this.everOpened && !r.buzzOpen && !isDone(r)) this.open()
      }, (mode.sec ?? 0) * 1000)
    }
  }
}
