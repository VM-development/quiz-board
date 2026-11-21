import { performance } from 'node:perf_hooks'
import { choiceModeOf, findClue, undoneSeqs, type Event, type EventPayload, type Game, type Id, type State } from '@quiz/shared'

export interface FlowDeps {
  game: () => Game
  state: () => State
  events: () => Event[]
  append: (by: string, p: EventPayload) => string | null
  /** Scorer ids whose players have a live socket. */
  connectedScorers: () => Id[]
  /** When options become visible (Buzzer.optionsShownAt), so an auto timer ends T after that. */
  optionsShownAt: () => number | null
  now?: () => number
  wallNow?: () => number // Date.now, for the restart pause
}

/**
 * Game flow timers on the server (spec §6.1, §7 Timer, §10.3): the countdown and what its end closes, the automatic
 * timer when options or the final question appear, options auto-show, and closing answers once everyone answered.
 * In memory like Buzzer: after a restart the hub pauses a running timer (§10.5) and calls sync().
 */
export class Flow {
  endsAt: number | null = null
  private endsAtBySeq = new Map<number, number>() // each timerStart's end, so an undone timerStop resumes it
  private timer?: NodeJS.Timeout
  private autoShow?: NodeJS.Timeout
  private fromOptions = false // the timerStart being appended is Flow's own, right after optionsShow
  private readonly now: () => number
  private readonly wallNow: () => number

  constructor(private readonly d: FlowDeps) {
    this.now = d.now ?? (() => performance.now())
    this.wallNow = d.wallNow ?? Date.now
  }

  afterEvent(e: Event): void {
    if (e.type === 'timerStart') {
      const start = this.fromOptions ? Math.max(this.now(), this.d.optionsShownAt() ?? 0) : this.now()
      this.endsAtBySeq.set(e.seq, start + e.durationMs)
    }
    this.sync()
    // Side effects that append more events come last: they re-enter afterEvent. A guard error means nothing to do.
    const s = this.d.state()
    if (e.type === 'timerEnd') this.d.append('server', { type: 'answersClose', reason: 'timer' })
    if ((e.type === 'optionsShow' && this.allMode()) || e.type === 'finalShowQuestion') {
      if (s.timer.status !== 'running') {
        this.fromOptions = e.type === 'optionsShow'
        try {
          this.d.append('server', { type: 'timerStart', durationMs: this.d.game().settings.timerSec * 1000 })
        } finally {
          this.fromOptions = false
        }
      }
    }
    if (e.type === 'choicePick' || e.type === 'finalAnswer' || e.type === 'playerKick' || e.type === 'playerMerge') this.checkAllAnswered()
  }

  /** Re-derive timers from state (start-up, undo). */
  sync(): void {
    const s = this.d.state()
    if (s.timer.status !== 'running') {
      this.clearTimer()
      this.endsAt = null
    } else {
      const known = this.endsAtBySeq.get(this.latestTimerStart()?.seq ?? -1)
      if (known === undefined) {
        // a running timer from before this boot (an undo brought it back): its end is lost, so it comes back stopped.
        // timerStop ends `running`, so the nested sync() does not repeat this.
        this.d.append('server', { type: 'timerStop' })
        return
      }
      if (this.endsAt !== known || this.timer === undefined) {
        this.clearTimer()
        this.endsAt = known
        this.timer = setTimeout(() => {
          this.timer = undefined
          if (this.d.state().timer.status === 'running' && this.endsAt === known) this.d.append('server', { type: 'timerEnd' })
        }, Math.max(0, known - this.now()))
      }
    }
    const sec = this.d.game().settings.optionsAutoShowSec
    if (sec === null || !this.autoShowDue()) this.clearAutoShow()
    else if (this.autoShow === undefined)
      this.autoShow = setTimeout(() => {
        this.autoShow = undefined
        if (this.autoShowDue()) this.d.append('server', { type: 'optionsShow' })
      }, sec * 1000)
  }

  /**
   * Time left on a running timer, for a host timerStop. Before sync() after a restart the end is not armed yet:
   * then it comes from the wall-clock `t` of the timerStart (§10.5).
   */
  remainingMs(): number | null {
    const s = this.d.state()
    if (s.timer.status !== 'running') return null
    if (this.endsAt !== null) return Math.max(0, Math.min(s.timer.durationMs, Math.round(this.endsAt - this.now())))
    const start = this.latestTimerStart()
    return start ? Math.max(0, Math.round(s.timer.durationMs - (this.wallNow() - start.t))) : null
  }

  /** Re-check "everyone answered" (a player connected or left). */
  checkAllAnswered(): void {
    const s = this.d.state()
    let need = this.d.connectedScorers()
    let has: (id: Id) => boolean
    if (s.current) {
      const picked = new Set(s.current.picks.map((p) => p.scorerId))
      has = (id) => picked.has(id)
    } else if (s.final) {
      const f = s.final
      need = need.filter((id) => f.eligible.includes(id))
      has = (id) => id in f.answers
    } else return
    // the guard refuses when there is nothing to close (Buzz & choose, options hidden, already closed)
    if (need.length && need.every(has)) this.d.append('server', { type: 'answersClose', reason: 'all' })
  }

  close(): void {
    this.clearTimer()
    this.clearAutoShow()
  }

  private latestTimerStart(): Extract<Event, { type: 'timerStart' }> | undefined {
    const evs = this.d.events()
    const undone = undoneSeqs(evs)
    return evs.findLast((x): x is Extract<Event, { type: 'timerStart' }> => x.type === 'timerStart' && !undone.has(x.seq))
  }

  private allMode(): boolean {
    const run = this.d.state().current
    const clue = run ? findClue(this.d.game(), run.clueId)?.clue : undefined
    return !run?.ddPlayerId && clue?.kind === 'choice' && choiceModeOf(this.d.game(), clue) === 'all' // a Daily Double is one player's, never timed automatically
  }

  /** A choice clue with options still hidden, not revealed, and not a Daily Double waiting for its wager. */
  private autoShowDue(): boolean {
    const run = this.d.state().current
    const clue = run ? findClue(this.d.game(), run.clueId)?.clue : undefined
    return !!run && clue?.kind === 'choice' && !run.optionsShown && !run.revealed && !(run.ddPlayerId && !run.ddConfirmed)
  }

  private clearTimer(): void {
    clearTimeout(this.timer)
    this.timer = undefined
  }

  private clearAutoShow(): void {
    clearTimeout(this.autoShow)
    this.autoShow = undefined
  }
}
