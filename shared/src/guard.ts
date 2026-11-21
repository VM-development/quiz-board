import { choiceModeOf, findClue } from './game'
import { ddMaxWager, scores } from './scoring'
import { currentAnswerer, isDone, isLockedOut, playerById, scorerOf, type State } from './state'
import type { EventPayload, Game, Id } from './types'

const PLAYER_TYPES = new Set<string>(['buzz', 'choicePick', 'ddWager', 'finalWager', 'finalAnswer'])
const SERVER_TYPES = new Set<string>(['playerJoin', 'playerToken', 'buzzLock', 'timerEnd'])

export function nameError(s: State, name: string, selfId?: Id): string | null {
  const n = name.trim()
  if (n.length < 1 || n.length > 16) return 'bad-name'
  if (s.players.some((p) => p.id !== selfId && p.name.toLowerCase() === n.toLowerCase())) return 'name-taken'
  return null
}

/** Returns an error code if `by` may not do `e` in state `s`, otherwise null. */
export function guard(game: Game, s: State, e: EventPayload, by: string): string | null {
  if (by !== 'server') {
    if (PLAYER_TYPES.has(e.type)) {
      if (!('playerId' in e) || e.playerId !== by) return 'forbidden'
    } else if (by !== 'host' || SERVER_TYPES.has(e.type)) return 'forbidden'
  }
  if (PLAYER_TYPES.has(e.type) && 'playerId' in e && !playerById(s, e.playerId)) return 'no-player'
  const run = s.current
  const clue = run ? findClue(game, run.clueId)?.clue : undefined
  const mode = clue ? (clue.kind === 'choice' ? choiceModeOf(game, clue) : 'open') : null
  const sc = (playerId: Id) => scorerOf(game, s, playerId)

  switch (e.type) {
    case 'playerJoin':
      if (s.players.some((p) => p.id === e.player.id) || s.kicked.includes(e.player.id)) return 'duplicate-id'
      return nameError(s, e.player.name)
    case 'playerRename':
      return playerById(s, e.playerId) ? nameError(s, e.name, e.playerId) : 'no-player'
    case 'playerToken':
    case 'playerColor':
    case 'playerKick':
      return playerById(s, e.playerId) ? null : 'no-player'
    case 'teamAssign':
      if (s.phase === 'clue') return 'phase'
      if (!playerById(s, e.playerId)) return 'no-player'
      return e.teamId && !s.teams.some((t) => t.id === e.teamId) ? 'no-team' : null
    case 'playerMerge':
      return e.from !== e.into && playerById(s, e.from) && playerById(s, e.into) ? null : 'no-player'
    case 'playerReorder':
      return null
    case 'teamCreate':
      if (s.teams.some((t) => t.id === e.team.id)) return 'duplicate-id'
      return e.team.name.trim() ? null : 'bad-name'
    case 'roundSet':
      return e.index < game.rounds.length ? null : 'no-round'
    case 'gameStart':
      return s.phase === 'lobby' ? null : 'phase'
    case 'open': {
      if (s.phase !== 'board') return 'phase'
      const hit = findClue(game, e.clueId)
      if (!hit) return 'no-clue'
      if (hit.roundIndex !== s.roundIndex) return 'other-round'
      const resumed = s.runs.some((r) => r.clueId === e.clueId)
      if (hit.clue.dailyDouble && !resumed) return e.ddPlayerId && playerById(s, e.ddPlayerId) ? null : 'dd-player'
      return e.ddPlayerId ? 'not-dd' : null
    }
    case 'putBack':
    case 'close':
    case 'reveal':
    case 'buzzLock':
    case 'buzzClose':
      return run ? null : 'no-clue'
    case 'optionsOrder': {
      if (!run || clue?.kind !== 'choice') return 'no-clue'
      const ids = (clue.options ?? []).map((o) => o.id)
      return e.order.length === ids.length && ids.every((id) => e.order.includes(id)) ? null : 'bad-order'
    }
    case 'optionsShow':
      if (!run || clue?.kind !== 'choice') return 'no-clue'
      if (run.optionsShown) return 'already'
      return run.ddPlayerId && !run.ddConfirmed ? 'dd-unconfirmed' : null
    case 'buzzOpen':
      if (!run) return 'no-clue'
      if (run.ddPlayerId || mode === 'all') return 'no-buzz'
      if (run.buzzOpen && by !== 'server') return 'already'
      return isDone(run) ? 'done' : null
    case 'buzz': {
      if (!run || !run.buzzOpen) return 'closed'
      if (isDone(run)) return 'done'
      const id = sc(e.playerId)
      if (isLockedOut(run, id)) return 'locked-out'
      return run.queue.some((q) => q.scorerId === id) ? 'already' : null
    }
    case 'buzzSwap':
      return run && run.queue.some((q) => q.playerId === e.a) && run.queue.some((q) => q.playerId === e.b) ? null : 'no-entry'
    case 'choicePick': {
      if (!run || clue?.kind !== 'choice') return 'no-clue'
      if (!run.optionsShown) return 'not-shown'
      if (!clue.options?.some((o) => o.id === e.optionId)) return 'no-option'
      if (run.greyed.includes(e.optionId)) return 'greyed'
      const id = sc(e.playerId)
      if (run.ddPlayerId) return id === sc(run.ddPlayerId) && run.ddConfirmed && !(id in run.judgments) ? null : 'not-yours'
      if (mode === 'all') {
        if (run.answersClosed) return 'closed'
        return run.picks.some((p) => p.scorerId === id) ? 'already' : null
      }
      if (!run.buzzLocked) return 'not-locked'
      return currentAnswerer(run)?.scorerId === id ? null : 'not-yours'
    }
    case 'answersClose':
      if (run) return mode === 'all' && run.optionsShown && !run.answersClosed ? null : 'phase'
      return s.final?.stage === 'question' && !s.final.closed ? null : 'phase'
    case 'correct':
    case 'wrong':
      if (!run) return 'no-clue'
      if (!playerById(s, e.playerId)) return 'no-player'
      if (run.ddPlayerId) {
        if (sc(e.playerId) !== sc(run.ddPlayerId)) return 'not-yours'
        if (!run.ddConfirmed) return 'dd-unconfirmed'
      }
      return null
    case 'judgeOverride': {
      const r = run ?? s.runs.at(-1)
      if (!r) return 'no-clue'
      const known = e.scorerId in r.judgments || r.picks.some((p) => p.scorerId === e.scorerId) || r.queue.some((q) => q.scorerId === e.scorerId)
      return known ? null : 'no-judgement'
    }
    case 'timerStart':
      return s.phase === 'clue' || s.phase === 'final' ? null : 'phase'
    case 'timerStop':
    case 'timerEnd':
      return s.timer.status === 'running' ? null : 'phase'
    case 'ddWager': {
      if (!Number.isInteger(e.amount) || e.amount < 0) return 'bad-amount'
      if (!run?.ddPlayerId || run.ddConfirmed) return 'phase'
      const id = sc(e.playerId)
      if (id !== sc(run.ddPlayerId)) return 'not-yours'
      if (run.ddWagerBy && run.ddWagerBy !== e.playerId) return 'already'
      return e.amount <= ddMaxWager(game, s, id, run.clueId) ? null : 'too-high'
    }
    case 'ddConfirm':
      return run && run.ddWager !== null && !run.ddConfirmed ? null : 'phase'
    case 'finalStart':
      return game.final && s.phase === 'board' && !s.final ? null : 'phase'
    case 'finalShowQuestion':
      return s.final?.stage === 'category' ? null : 'phase'
    case 'finalWager': {
      if (!Number.isInteger(e.amount) || e.amount < 0) return 'bad-amount'
      const f = s.final
      if (f?.stage !== 'category') return 'phase'
      const id = sc(e.playerId)
      if (!f.eligible.includes(id)) return 'not-eligible'
      if (id in f.wagers) return 'already'
      return e.amount <= (scores(game, s)[id] ?? 0) ? null : 'too-high'
    }
    case 'finalAnswer': {
      const f = s.final
      if (f?.stage !== 'question' || f.closed || !game.final) return 'phase'
      const id = sc(e.playerId)
      if (!f.eligible.includes(id)) return 'not-eligible'
      if (id in f.answers) return 'already'
      if (game.final.kind === 'choice') return game.final.options?.some((o) => o.id === e.optionId) ? null : 'no-option'
      return e.text?.trim() ? null : 'empty'
    }
    case 'finalReveal':
      if (!s.final || s.final.stage === 'category') return 'phase'
      if (s.final.stage === 'question' && !s.final.closed) return 'phase'
      return s.final.eligible.includes(e.scorerId) ? null : 'not-eligible'
    case 'finalMark':
      return s.final?.eligible.includes(e.scorerId) ? null : 'not-eligible'
    case 'showPodium':
      return s.phase === 'final' || s.phase === 'board' ? null : 'phase'
    case 'adjust':
      return Number.isInteger(e.delta) ? null : 'bad-amount'
    case 'undo':
      return null
  }
}
