import { choiceModeOf, findClue } from './game'
import { scores } from './scoring'
import {
  closeAnswers,
  currentAnswerer,
  idleTimer,
  initialState,
  isDone,
  isLockedOut,
  mergePlayers,
  newRun,
  playerById,
  scorerOf,
  type ClueRun,
  type FinalAnswer,
  type State,
} from './state'
import type { Event, EventPayload, Game, Id } from './types'
import { undoneSeqs } from './undo'

export function reduce(game: Game, events: Event[]): State {
  const undone = undoneSeqs(events)
  const s = initialState()
  for (const e of events) if (!undone.has(e.seq)) applyEvent(game, s, e)
  return s
}

/** Apply one event to `s` in place. Lenient: events that don't apply (e.g. after an undo) are ignored. */
export function applyEvent(game: Game, s: State, e: EventPayload): void {
  const run = s.current
  const sc = (playerId: Id) => scorerOf(game, s, playerId)
  switch (e.type) {
    case 'playerJoin':
      if (!playerById(s, e.player.id)) s.players.push({ ...e.player, name: e.player.name.trim() })
      return
    case 'playerToken': {
      const p = playerById(s, e.playerId)
      if (p) {
        p.token = e.token
        if (e.ip) p.ip = e.ip
      }
      return
    }
    case 'playerRename': {
      const p = playerById(s, e.playerId)
      if (p) p.name = e.name.trim()
      return
    }
    case 'playerColor': {
      const p = playerById(s, e.playerId)
      if (p) p.color = e.color
      return
    }
    case 'playerKick':
      s.players = s.players.filter((p) => p.id !== e.playerId)
      s.kicked.push(e.playerId)
      if (run) {
        run.queue = run.queue.filter((q) => q.playerId !== e.playerId || q.scorerId in run.judgments)
        unlockIfNoAnswerer(run)
      }
      return
    case 'playerMerge':
      mergePlayers(s, e.from, e.into)
      return
    case 'playerReorder': {
      const rank = (id: Id) => {
        const i = e.order.indexOf(id)
        return i === -1 ? e.order.length : i
      }
      s.players.sort((a, b) => rank(a.id) - rank(b.id))
      return
    }
    case 'teamCreate':
      if (!s.teams.some((t) => t.id === e.team.id)) s.teams.push({ ...e.team })
      return
    case 'teamAssign': {
      const p = playerById(s, e.playerId)
      if (!p) return
      if (e.teamId) p.teamId = e.teamId
      else delete p.teamId
      return
    }
    case 'roundSet':
      if (e.index < game.rounds.length) s.roundIndex = e.index
      return
    case 'gameStart':
      if (s.phase === 'lobby') s.phase = 'board'
      return
    case 'open': {
      if (run || !findClue(game, e.clueId)) return
      const i = s.runs.findIndex((r) => r.clueId === e.clueId)
      s.current = i >= 0 ? s.runs.splice(i, 1)[0]! : newRun(e.clueId, e.ddPlayerId ?? null)
      s.phase = 'clue'
      s.timer = idleTimer()
      return
    }
    case 'putBack':
      if (!run) return
      if (s.played.includes(run.clueId)) {
        // a resumed clue keeps its earlier result
        if (run.optionsShown) closeAnswers(game, run)
        run.buzzOpen = false // a resumed clue never comes back open
        s.runs.push(run)
      }
      s.current = null
      s.phase = 'board'
      s.timer = idleTimer()
      return
    case 'close':
      if (!run) return
      if (run.optionsShown) closeAnswers(game, run)
      run.buzzOpen = false
      s.runs.push(run)
      if (!s.played.includes(run.clueId)) s.played.push(run.clueId)
      s.current = null
      // nothing left to play and no final round: the game is over, show the standings
      s.phase = !game.final && game.rounds.every((r) => r.categories.every((c) => c.clues.every((x) => s.played.includes(x.id)))) ? 'podium' : 'board'
      s.timer = idleTimer()
      return
    case 'optionsOrder':
      if (run) run.optionOrder = [...e.order]
      return
    case 'optionsShow':
      if (run) run.optionsShown = true
      return
    case 'buzzOpen':
      if (run && !isDone(run)) {
        run.buzzOpen = true
        run.buzzLocked = false
        run.queue = []
      }
      return
    case 'buzz': {
      if (!run || !run.buzzOpen || isDone(run)) return
      const scorerId = sc(e.playerId)
      if (isLockedOut(run, scorerId) || run.queue.some((q) => q.scorerId === scorerId)) return
      // Never before a judged entry (each wave after them is a fresh race) or a locked answerer; by press time after that.
      let minIdx = run.queue.findLastIndex((q) => q.scorerId in run.judgments) + 1
      if (run.buzzLocked) {
        const ans = currentAnswerer(run)
        minIdx = Math.max(minIdx, ans ? run.queue.indexOf(ans) + 1 : run.queue.length)
      }
      let at = run.queue.findIndex((q, i) => i >= minIdx && q.reactionMs > e.reactionMs)
      if (at === -1) at = run.queue.length
      run.queue.splice(at, 0, { playerId: e.playerId, scorerId, reactionMs: e.reactionMs, uncertaintyMs: e.uncertaintyMs, late: e.late })
      return
    }
    case 'buzzLock':
      if (run) run.buzzLocked = true
      return
    case 'buzzSwap': {
      if (!run) return
      const i = run.queue.findIndex((q) => q.playerId === e.a)
      const j = run.queue.findIndex((q) => q.playerId === e.b)
      if (i < 0 || j < 0) return
      ;[run.queue[i], run.queue[j]] = [run.queue[j]!, run.queue[i]!]
      return
    }
    case 'buzzClose':
      if (!run) return
      run.buzzOpen = false
      if (currentAnswerer(run)) run.buzzLocked = true // closing mid-grace fixes #1 instead of leaving the queue unlocked
      return
    case 'choicePick': {
      if (!run || !run.optionsShown) return
      const clue = findClue(game, run.clueId)?.clue
      if (clue?.kind !== 'choice' || !clue.options?.some((o) => o.id === e.optionId) || run.greyed.includes(e.optionId)) return
      const scorerId = sc(e.playerId)
      const pick = { playerId: e.playerId, scorerId, optionId: e.optionId, elapsedMs: e.elapsedMs, uncertaintyMs: e.uncertaintyMs }
      const correct = e.optionId === clue.correctOptionId
      if (run.ddPlayerId) {
        if (!run.ddConfirmed || scorerId !== sc(run.ddPlayerId) || scorerId in run.judgments) return
        run.picks.push(pick)
        run.judgments[scorerId] = correct
        return
      }
      if (choiceModeOf(game, clue) === 'all') {
        if (run.answersClosed || run.picks.some((p) => p.scorerId === scorerId)) return
        run.picks.push(pick)
        return
      }
      if (!run.buzzLocked || currentAnswerer(run)?.scorerId !== scorerId) return
      run.picks.push(pick)
      run.judgments[scorerId] = correct
      if (correct) run.buzzOpen = false
      else {
        run.greyed.push(e.optionId)
        unlockIfNoAnswerer(run)
      }
      return
    }
    case 'answersClose':
      if (run) closeAnswers(game, run)
      else if (s.final) s.final.closed = true
      if (e.reason !== 'timer') s.timer = idleTimer()
      return
    case 'correct':
    case 'wrong':
      if (!run) return
      run.judgments[sc(e.playerId)] = e.type === 'correct'
      if (e.type === 'correct') run.buzzOpen = false
      else unlockIfNoAnswerer(run)
      return
    case 'judgeOverride': {
      const r = run ?? s.runs.at(-1)
      if (r) r.judgments[e.scorerId] = e.correct
      return
    }
    case 'reveal':
      if (!run) return
      closeAnswers(game, run)
      run.revealed = true
      run.buzzOpen = false
      s.timer = idleTimer()
      return
    case 'timerStart':
      s.timer = { status: 'running', durationMs: e.durationMs, remainingMs: null }
      // more time: a timer started after answers closed (time ran out) takes answers again until it ends; never after the reveal
      if (run && !run.revealed) run.answersClosed = false
      else if (!run && s.final?.stage === 'question') s.final.closed = false
      return
    case 'timerStop':
      if (s.timer.status === 'running') s.timer = { ...s.timer, status: 'stopped', remainingMs: e.remainingMs ?? null }
      return
    case 'timerEnd':
      if (s.timer.status === 'running') s.timer = { ...s.timer, status: 'ended', remainingMs: 0 }
      return
    case 'ddWager':
      if (!run?.ddPlayerId || run.ddConfirmed || sc(e.playerId) !== sc(run.ddPlayerId)) return
      if (run.ddWagerBy && run.ddWagerBy !== e.playerId) return // team mode: the first phone to wager owns it
      run.ddWager = e.amount
      run.ddWagerBy = e.playerId
      return
    case 'ddConfirm':
      if (run && run.ddWager !== null) run.ddConfirmed = true
      return
    case 'finalStart': {
      if (!game.final || s.final || run) return
      const sco = scores(game, s)
      s.final = {
        stage: 'category',
        eligible: Object.keys(sco).filter((id) => (sco[id] ?? 0) > 0),
        wagers: {},
        answers: {},
        revealed: {},
        marks: {},
        closed: false,
      }
      s.phase = 'final'
      s.timer = idleTimer()
      return
    }
    case 'finalShowQuestion':
      if (s.final?.stage === 'category') s.final.stage = 'question'
      return
    case 'finalWager': {
      const f = s.final
      const id = sc(e.playerId)
      if (f?.stage === 'category' && f.eligible.includes(id) && !(id in f.wagers)) f.wagers[id] = e.amount
      return
    }
    case 'finalAnswer': {
      const f = s.final
      const id = sc(e.playerId)
      if (f?.stage !== 'question' || f.closed || !f.eligible.includes(id) || id in f.answers) return
      const a: FinalAnswer = {}
      if (e.text !== undefined) a.text = e.text.trim()
      if (e.optionId !== undefined) a.optionId = e.optionId
      f.answers[id] = a
      return
    }
    case 'finalReveal': {
      const f = s.final
      if (!f || !f.eligible.includes(e.scorerId)) return
      f.stage = 'reveal'
      f.closed = true
      s.timer = idleTimer()
      const r = (f.revealed[e.scorerId] ??= { answer: false, wager: false })
      r[e.step] = true
      if (e.step === 'answer' && game.final?.kind === 'choice' && !(e.scorerId in f.marks))
        f.marks[e.scorerId] = f.answers[e.scorerId]?.optionId === game.final.correctOptionId
      return
    }
    case 'finalMark':
      if (s.final?.eligible.includes(e.scorerId)) s.final.marks[e.scorerId] = e.correct
      return
    case 'showPodium':
      s.phase = 'podium'
      return
    case 'adjust':
      s.adjustments[e.scorerId] = (s.adjustments[e.scorerId] ?? 0) + e.delta
      return
    case 'undo':
      return // handled in reduce()
  }
}

/** Everyone queued has been judged (or kicked): the next press starts a fresh race with its own grace window. */
function unlockIfNoAnswerer(run: ClueRun): void {
  if (!currentAnswerer(run)) run.buzzLocked = false
}
