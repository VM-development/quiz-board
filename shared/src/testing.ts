import { guard } from './guard'
import { reduce } from './reducer'
import { scores } from './scoring'
import { undoTarget } from './undo'
import type { State } from './state'
import { DEFAULT_SETTINGS, type Event, type EventPayload, type Game, type Settings } from './types'

const OPTS = [
  { id: 'a', text: 'Alpha' },
  { id: 'b', text: 'Bravo' },
  { id: 'c', text: 'Charlie' },
]

/** Small fixture game. Answers contain ANS_SECRET and one host note is NOTE_SECRET, for the redaction tests. */
export function testGame(settings: Partial<Settings> = {}, opts: { rounds?: 1 | 2 } = {}): Game {
  const game: Game = {
    id: 'g1',
    version: 1,
    title: 'Test',
    settings: { ...DEFAULT_SETTINGS, ...settings },
    rounds: [
      {
        id: 'r1',
        name: 'R1',
        categories: [
          {
            id: 'k1',
            name: 'Cat 1',
            clues: [
              { id: 'open100', value: 100, kind: 'open', question: { text: 'Q open100' }, answer: { text: 'ANS_SECRET open100' }, hostNote: 'NOTE_SECRET' },
              { id: 'all200', value: 200, kind: 'choice', choiceMode: 'all', question: { text: 'Q all200' }, answer: { text: 'ANS_SECRET all200' }, options: OPTS, correctOptionId: 'b' },
            ],
          },
          {
            id: 'k2',
            name: 'Cat 2',
            clues: [
              { id: 'buzz100', value: 100, kind: 'choice', choiceMode: 'buzz', question: { text: 'Q buzz100' }, answer: { text: 'ANS_SECRET buzz100' }, options: OPTS, correctOptionId: 'c' },
              { id: 'dd200', value: 200, kind: 'open', dailyDouble: true, question: { text: 'Q dd200' }, answer: { text: 'ANS_SECRET dd200' } },
            ],
          },
        ],
      },
    ],
    final: { category: 'Final cat', kind: 'open', question: { text: 'Q final' }, answer: { text: 'ANS_SECRET final' } },
  }
  if (opts.rounds === 2)
    game.rounds.push({
      id: 'r2',
      name: 'R2',
      categories: [{ id: 'k3', name: 'Cat 3', clues: [{ id: 'r2open', value: 300, kind: 'open', question: { text: 'Q r2' }, answer: { text: 'ANS_SECRET r2' } }] }],
    })
  return game
}

/** Test helper: builds an event log, running every event through guard() first (use raw() to skip the guard). */
export class Log {
  events: Event[] = []
  private nextPlayer = 1
  constructor(readonly game: Game) {}

  get state(): State {
    return reduce(this.game, this.events)
  }
  get scores(): Record<string, number> {
    return scores(this.game, this.state)
  }
  add(by: string, p: EventPayload): this {
    const err = guard(this.game, this.state, p, by)
    if (err) throw new Error(`${p.type} by ${by}: ${err}`)
    return this.raw(by, p)
  }
  raw(by: string, p: EventPayload): this {
    this.events.push({ ...p, seq: this.events.length + 1, t: 0, by } as Event)
    return this
  }
  host(p: EventPayload): this {
    return this.add('host', p)
  }
  server(p: EventPayload): this {
    return this.add('server', p)
  }
  undo(): this {
    const target = undoTarget(this.events)
    if (target === null) throw new Error('nothing to undo')
    return this.host({ type: 'undo', targetSeq: target })
  }
  join(...names: string[]): this {
    for (const name of names)
      this.server({ type: 'playerJoin', player: { id: `p${this.nextPlayer++}`, name, color: '#ff3b30', token: `t-${name}` } })
    return this
  }
  buzz(playerId: string, reactionMs: number, late = false): this {
    return this.add(playerId, { type: 'buzz', playerId, reactionMs, uncertaintyMs: 5, late })
  }
  pick(playerId: string, optionId: string, elapsedMs = 1000): this {
    return this.add(playerId, { type: 'choicePick', playerId, optionId, elapsedMs, uncertaintyMs: 5 })
  }
}
