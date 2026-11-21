import { performance } from 'node:perf_hooks'
import {
  autoLeadMs,
  choiceModeOf,
  currentAnswerer,
  findClue,
  isDone,
  isLatePress,
  judgePick,
  judgePress,
  scorerOf,
  undoneSeqs,
  type Event,
  type EventPayload,
  type Game,
  type Id,
  type State,
  type TestPress,
} from '@quiz/shared'

export interface BuzzerDeps {
  game: () => Game
  state: () => State
  /** The event log (including undos), to find which buzzOpen window is in effect. */
  events: () => Event[]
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
 * Everything here is in memory: after a restart the hub closes any open window (§10.5) and calls sync().
 */
export class Buzzer {
  openAt: number | null = null
  optionsShownAt: number | null = null
  test: { openAt: number | null; presses: TestPress[] } | null = null
  private lockedUntil = new Map<Id, number>()
  private seen = new Set<string>()
  private openAtBySeq = new Map<number, number>() // when each buzzOpen event armed, so an undo can restore its window
  private graceTimer?: NodeJS.Timeout
  private autoTimer?: NodeJS.Timeout
  private readonly now: () => number

  constructor(private readonly d: BuzzerDeps) {
    this.now = d.now ?? (() => performance.now())
  }

  /** Keep timing state and timers in step with the game after every appended event (including undo). */
  afterEvent(e: Event): void {
    if (e.type === 'open') {
      this.seen.clear()
      this.lockedUntil.clear()
      this.clearAuto()
    }
    if (e.type === 'gameStart') this.test = null
    if (e.type === 'buzzOpen') {
      this.openAtBySeq.set(e.seq, this.now() + e.leadMs)
      this.clearGrace() // a grace timer from the previous window must not lock this one
    }
    // scheduled one lead ahead like buzzOpen, so every screen shows options at the same instant and speed scoring is fair
    if (e.type === 'optionsShow') this.optionsShownAt = this.now() + this.leadMs()
    this.sync()
    // Side effects that append more events come last: they re-enter afterEvent.
    const run = this.d.state().current
    const settings = this.d.game().settings
    if (e.type === 'open' && settings.buzzOpenMode.kind === 'onClue' && this.autoOpenDue()) this.open()
    const wrong = e.type === 'wrong' || (e.type === 'choicePick' && this.wrongBuzzPick(e.playerId))
    if (wrong && run && !isDone(run) && settings.afterWrong === 'reopen') this.open()
  }

  /**
   * Re-derive timing state from the game and keep the timers consistent with it: after every event, and on start-up.
   * - openAt: the window of the latest buzzOpen still in effect (a window with no recorded time is closed, see below).
   * - optionsShownAt: set at optionsShow; options shown but no time known (restart, undo) means picks are timed from now.
   * - grace: an open, unlocked queue with someone to answer has a pending lock; nothing to lock means no timer.
   * - afterSec: armed while the clue has never opened and isn't played or done.
   */
  sync(): void {
    const run = this.d.state().current
    const evs = this.d.events()
    const undone = undoneSeqs(evs)
    const latest = evs.findLast((x) => x.type === 'buzzOpen' && !undone.has(x.seq))
    const known = this.openAtBySeq.get(latest?.seq ?? -1)
    if (run?.buzzOpen && known === undefined) {
      // an open window from before this boot (an undo brought it back): its arming time is lost, so come back closed (§10.5).
      // buzzClose clears buzzOpen, so the nested sync() (via afterEvent) does not repeat this.
      this.d.append('server', { type: 'buzzClose' })
      return
    }
    this.openAt = run?.buzzOpen ? known! : null
    this.optionsShownAt = run?.optionsShown ? (this.optionsShownAt ?? this.now()) : null
    if (!run?.buzzOpen || run.buzzLocked || !currentAnswerer(run)) this.clearGrace()
    else if (this.graceTimer === undefined) this.startGrace()
    const mode = this.d.game().settings.buzzOpenMode
    if (!this.autoOpenDue()) this.clearAuto()
    else if (mode.kind === 'afterSec' && this.autoTimer === undefined)
      this.autoTimer = setTimeout(() => {
        this.autoTimer = undefined
        if (this.autoOpenDue()) this.open()
      }, (mode.sec ?? 0) * 1000)
  }

  /** Open buzzers `lead` ms from now so every screen arms at the same instant (spec §5.2). */
  open(by: 'host' | 'server' = 'server'): string | null {
    return this.d.append(by, { type: 'buzzOpen', leadMs: this.leadMs() })
  }

  leadMs(): number {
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
    // the first press of a wave starts its grace window: sync() arms it once the append makes an unlocked answerer
    const late = isLatePress(run.buzzLocked, currentAnswerer(run) ?? undefined, v.reactionMs)
    return this.d.append(playerId, { type: 'buzz', playerId, reactionMs: v.reactionMs, uncertaintyMs, late })
  }

  /** A multiple-choice pick, timed from when options were shown (spec §6.1). */
  pick(playerId: Id, optionId: Id, pressAt: number, uncertaintyMs: number, recv: number): string | null {
    if (this.optionsShownAt === null) return 'not-shown'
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
    this.clearGrace()
    this.clearAuto()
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

  /** #1 is fixed `graceMs` after the first press of a wave arrives, so slower links can still slot in by press time. */
  private startGrace(): void {
    const clueId = this.d.state().current?.clueId
    const openAt = this.openAt
    this.graceTimer = setTimeout(() => {
      this.graceTimer = undefined
      const cur = this.d.state().current
      if (cur?.buzzOpen && cur.clueId === clueId && this.openAt === openAt) this.d.append('server', { type: 'buzzLock' })
    }, this.d.game().settings.graceMs)
  }

  private clearGrace(): void {
    clearTimeout(this.graceTimer)
    this.graceTimer = undefined
  }

  private clearAuto(): void {
    clearTimeout(this.autoTimer)
    this.autoTimer = undefined
  }

  /** Automatic opening still applies: a buzzable clue, not played or done, with no buzzOpen since it appeared (even an undone one). */
  private autoOpenDue(): boolean {
    const game = this.d.game()
    const s = this.d.state()
    const run = s.current
    const clue = run ? findClue(game, run.clueId)?.clue : undefined
    if (!run || !clue || run.ddPlayerId || isDone(run) || s.played.includes(run.clueId)) return false
    if (clue.kind === 'choice' && choiceModeOf(game, clue) === 'all') return false
    const evs = this.d.events()
    const undone = undoneSeqs(evs)
    const shownSeq = evs.findLast((x) => x.type === 'open' && !undone.has(x.seq))?.seq ?? 0
    return !evs.some((x) => x.type === 'buzzOpen' && x.seq > shownSeq)
  }

  /** A Buzz & choose pick that was just judged wrong. */
  private wrongBuzzPick(playerId: Id): boolean {
    const game = this.d.game()
    const s = this.d.state()
    const clue = s.current ? findClue(game, s.current.clueId)?.clue : undefined
    return clue?.kind === 'choice' && choiceModeOf(game, clue) === 'buzz' && s.current!.judgments[scorerOf(game, s, playerId)] === false
  }
}
