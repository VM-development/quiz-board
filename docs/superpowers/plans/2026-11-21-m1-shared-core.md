# M1 Shared Core Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the pure `shared/` package for Quiz Board, a quiz-night game. It holds the zod data model, the event reducer and guard, scoring (open, both MC modes, speed scoring, Daily Double, final round, teams), undo, per-role view redaction, the WebSocket protocol, CSV import/export, clue validation, the Wi-Fi QR string and the sample game, all covered by Vitest tests.

**Architecture:** `shared/` has no I/O. Game data and events are zod schemas, and the TypeScript types are inferred from them. The live session is an append-only event log: `reduce(game, events)` replays it into `State`, and `scores(game, state)` derives the scores from it. `guard(game, state, payload, by)` refuses commands that aren't valid right now. `applyEvent` is lenient, ignoring events that don't apply, so undo can simply skip events. `viewFor(role)` removes secrets for the board and phones.

**Tech Stack:** Node 22, TypeScript 5 (strict), npm workspaces, zod 3, Vitest 2.

**Spec:** `docs/superpowers/specs/2026-11-21-quiz-board-design.md`. This plan is milestone M1 of §13.

## Global Constraints

- Node 22 is installed by Homebrew as keg-only at `/opt/homebrew/opt/node@22/bin`, and the system default `node` is 18. **Start every shell command with `export PATH=/opt/homebrew/opt/node@22/bin:$PATH;`**. Every command below already does this.
- `shared/` is pure: no `fs`, `net` or `process`, no timers, no `Date.now()`. Randomness comes only from `crypto.getRandomValues` in `ids.ts`.
- TypeScript is `strict`. No `any`. Test files import `describe/it/expect` from `vitest`.
- Runtime dependencies: `zod` only. Dev dependencies: `typescript` and `vitest` only.
- No CDNs and no network at runtime. No show name, logo or Apple assets anywhere, including the sample content.
- Names: unique without regard to case, trimmed, 1–16 characters. MC: 2–6 options (A–F) and exactly one correct.
- Speed scoring: `roundTo10(value × (0.5 + 0.5 × (1 − t/T)))`, with t clamped to [0, T].
- A Daily Double wager goes from 0 to max(score, the top value in the clue's round). A wrong DD answer always subtracts the wager.
- Final-round wagers go from 0 to score. Only scorers with a score > 0 take part.
- Team mode means one answer per team: the first buzz, pick or wager from a teammate counts.
- Commit after each task with a message ending in the line `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## File Structure

```
package.json            workspaces root, scripts: test, typecheck
tsconfig.base.json      strict TS settings shared by all packages
vitest.config.ts        test include globs
.gitignore  .nvmrc
shared/package.json     @quiz/shared, exports ./src/index.ts
shared/tsconfig.json
shared/src/
  ids.ts        newId, newToken, roomCode
  wifi.ts       wifiQrString (WIFI: QR payload with escaping)
  types.ts      zod schemas + inferred types: Game, Settings, AppSettings, Player, Team, EventPayload, Event
  game.ts       findClue, choiceModeOf, roundTopValue, orderOptions
  state.ts      State/ClueRun/FinalRun types, initialState, newRun, scorerOf, currentAnswerer, isDone, closeAnswers, mergePlayers
  scoring.ts    speedPoints, runPoints, finalPoints, scorerIds, scores, ddMaxWager
  guard.ts      guard(): role and phase checks, returns an error code or null
  reducer.ts    reduce(), applyEvent()
  undo.ts       ROSTER_TYPES, undoneSeqs, undoTarget
  view.ts       viewFor(): HostView | PublicView (redaction)
  protocol.ts   ClientMsg zod schema, ServerMsg type, parseClientMsg
  csv.ts        parseCsv, toCsv, csvToRound, roundToCsv
  validate.ts   clueProblems, gameProblems
  sample.ts     sampleGame(): { game, images }
  testing.ts    testGame(), Log (test-only helper that builds event logs through guard)
  index.ts      public re-exports
  *.test.ts     next to each module
```

---

### Task 1: Toolchain, workspace scaffold, ids and Wi-Fi QR string

**Files:**
- Create: `package.json`, `tsconfig.base.json`, `vitest.config.ts`, `.gitignore`, `.nvmrc`
- Create: `shared/package.json`, `shared/tsconfig.json`
- Create: `shared/src/ids.ts`, `shared/src/wifi.ts`
- Test: `shared/src/wifi.test.ts`

**Interfaces:**
- Produces: `newId(len?: number): string`, `newToken(): string`, `roomCode(): string` (from `ids.ts`). `wifiQrString(w: { ssid: string; password: string; security: 'WPA' | 'WEP' | 'nopass'; hidden?: boolean }): string` (from `wifi.ts`).

- [ ] **Step 1: Confirm Node 22**

Run: `export PATH=/opt/homebrew/opt/node@22/bin:$PATH; node -v`
Expected: `v22.x.x`. If it's missing, run `brew install node@22` first.

- [ ] **Step 2: Write the root config files**

`package.json`:
```json
{
  "name": "quiz-board",
  "private": true,
  "type": "module",
  "engines": { "node": ">=22" },
  "workspaces": ["shared"],
  "scripts": {
    "test": "vitest run",
    "typecheck": "tsc -p shared"
  },
  "devDependencies": {
    "typescript": "^5.6.3",
    "vitest": "^2.1.8"
  }
}
```

`tsconfig.base.json`:
```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "lib": ["ES2023", "DOM"],
    "types": [],
    "strict": true,
    "noEmit": true,
    "isolatedModules": true,
    "skipLibCheck": true
  }
}
```

`vitest.config.ts`:
```ts
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: { include: ['shared/src/**/*.test.ts'] },
})
```

`.gitignore`:
```
node_modules/
dist/
data/
test-results/
playwright-report/
.DS_Store
```

`.nvmrc`:
```
22
```

`shared/package.json`:
```json
{
  "name": "@quiz/shared",
  "private": true,
  "type": "module",
  "exports": { ".": "./src/index.ts" },
  "dependencies": { "zod": "^3.23.8" }
}
```

`shared/tsconfig.json`:
```json
{
  "extends": "../tsconfig.base.json",
  "include": ["src"]
}
```

- [ ] **Step 3: Install**

Run: `export PATH=/opt/homebrew/opt/node@22/bin:$PATH; npm install`
Expected: finishes without errors and creates `package-lock.json` and `node_modules/`.

- [ ] **Step 4: Write the failing test**

`shared/src/wifi.test.ts`:
```ts
import { describe, expect, it } from 'vitest'
import { wifiQrString } from './wifi'
import { newId, newToken, roomCode } from './ids'

describe('wifiQrString', () => {
  it('builds a WPA payload', () => {
    expect(wifiQrString({ ssid: 'Quiz', password: 'secret123', security: 'WPA' })).toBe('WIFI:T:WPA;S:Quiz;P:secret123;;')
  })
  it('escapes special characters with a backslash', () => {
    expect(wifiQrString({ ssid: 'My;Net,1', password: 'a:b"c\\d', security: 'WPA' })).toBe(
      'WIFI:T:WPA;S:My\\;Net\\,1;P:a\\:b\\"c\\\\d;;',
    )
  })
  it('omits the password for open networks and marks hidden ones', () => {
    expect(wifiQrString({ ssid: 'Open', password: 'ignored', security: 'nopass', hidden: true })).toBe(
      'WIFI:T:nopass;S:Open;H:true;;',
    )
  })
})

describe('ids', () => {
  it('makes ids, tokens and room codes of the right shape', () => {
    expect(newId()).toMatch(/^[a-z2-9]{10}$/)
    expect(newToken()).toMatch(/^[0-9a-f]{32}$/)
    expect(roomCode()).toMatch(/^[A-HJ-NP-Z]{4}$/)
    expect(new Set(Array.from({ length: 1000 }, () => newId())).size).toBe(1000)
  })
})
```

- [ ] **Step 5: Run it to see it fail**

Run: `export PATH=/opt/homebrew/opt/node@22/bin:$PATH; npx vitest run shared/src/wifi.test.ts`
Expected: FAIL, because it can't resolve `./wifi`.

- [ ] **Step 6: Implement**

`shared/src/ids.ts`:
```ts
const ID_ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789' // 32 chars, so x & 31 has no bias
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ' // no I or O

function bytes(n: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(n))
}

export function newId(len = 10): string {
  let out = ''
  for (const b of bytes(len)) out += ID_ALPHABET[b & 31]
  return out
}

export function newToken(): string {
  return Array.from(bytes(16), (b) => b.toString(16).padStart(2, '0')).join('')
}

// ponytail: tiny modulo bias (256 % 24), irrelevant for a 4-letter party room code
export function roomCode(): string {
  let out = ''
  for (const b of bytes(4)) out += ROOM_ALPHABET[b % ROOM_ALPHABET.length]
  return out
}
```

`shared/src/wifi.ts`:
```ts
export interface WifiConfig {
  ssid: string
  password: string
  security: 'WPA' | 'WEP' | 'nopass'
  hidden?: boolean
}

const esc = (s: string) => s.replace(/([\\;,:"])/g, '\\$1')

/** Payload for a "join Wi-Fi" QR code: WIFI:T:<type>;S:<ssid>;P:<password>;H:true;; */
export function wifiQrString(w: WifiConfig): string {
  let out = `WIFI:T:${w.security};S:${esc(w.ssid)};`
  if (w.security !== 'nopass') out += `P:${esc(w.password)};`
  if (w.hidden) out += 'H:true;'
  return out + ';'
}
```

- [ ] **Step 7: Run the tests and the type check**

Run: `export PATH=/opt/homebrew/opt/node@22/bin:$PATH; npx vitest run shared/src/wifi.test.ts && npm run typecheck`
Expected: 4 tests pass, and `tsc` prints no errors.

- [ ] **Step 8: Commit**

```bash
git add package.json package-lock.json tsconfig.base.json vitest.config.ts .gitignore .nvmrc shared
git commit -m "chore: scaffold workspace; add ids and Wi-Fi QR string" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Data model schemas

**Files:**
- Create: `shared/src/types.ts`
- Test: `shared/src/types.test.ts`

**Interfaces:**
- Produces these zod schemas, each with a matching inferred type: `IdSchema`, `SideSchema`/`Side`, `OptionSchema`/`Option`, `KindSchema`/`Kind`, `ChoiceModeSchema`/`ChoiceMode`, `ClueSchema`/`Clue`, `CategorySchema`/`Category`, `RoundSchema`/`Round`, `FinalSchema`/`Final`, `SettingsSchema`/`Settings`, `GameSchema`/`Game`, `AppSettingsSchema`/`AppSettings`, `PlayerSchema`/`Player`, `TeamSchema`/`Team`, `EventPayloadSchema`/`EventPayload`, `EventSchema`/`Event`.
- Also `type Id = string`, `DEFAULT_SETTINGS: Settings` and `DEFAULT_APP_SETTINGS: AppSettings`.
- `Event` = `{ seq: number; t: number; by: string }` & `EventPayload`. `by` is `'host'`, `'server'` or a player id.

- [ ] **Step 1: Write the failing test**

`shared/src/types.test.ts`:
```ts
import { describe, expect, it } from 'vitest'
import { AppSettingsSchema, DEFAULT_SETTINGS, EventSchema, GameSchema, SettingsSchema } from './types'

describe('schemas', () => {
  it('fills settings defaults', () => {
    expect(SettingsSchema.parse({})).toEqual({
      timerSec: 20,
      wrongSubtracts: true,
      mcWrongSubtracts: false,
      mcSpeedScoring: false,
      defaultKind: 'open',
      defaultChoiceMode: 'all',
      optionsAutoShowSec: null,
      buzzOpenMode: { kind: 'manual' },
      buzzLeadMs: 'auto',
      graceMs: 300,
      earlyBuzzLockoutMs: 250,
      afterWrong: 'queue',
      teamMode: false,
    })
    expect(DEFAULT_SETTINGS.timerSec).toBe(20)
  })

  it('parses a minimal game and adds default settings', () => {
    const g = GameSchema.parse({ id: 'g', version: 1, title: 'T', rounds: [] })
    expect(g.settings).toEqual(DEFAULT_SETTINGS)
  })

  it('rejects an unknown game version', () => {
    expect(GameSchema.safeParse({ id: 'g', version: 2, title: 'T', rounds: [] }).success).toBe(false)
  })

  it('parses events and rejects unknown types', () => {
    const e = EventSchema.parse({ seq: 1, t: 0, by: 'p1', type: 'buzz', playerId: 'p1', reactionMs: 412, uncertaintyMs: 4, late: false })
    expect(e.type).toBe('buzz')
    expect(EventSchema.safeParse({ seq: 1, t: 0, by: 'host', type: 'teleport' }).success).toBe(false)
    expect(EventSchema.safeParse({ seq: 1, t: 0, by: 'host', type: 'adjust', scorerId: 'p1', delta: 1.5 }).success).toBe(false)
  })

  it('fills app settings defaults', () => {
    const a = AppSettingsSchema.parse({})
    expect(a.port).toBe(4000)
    expect(a.glass).toEqual({ tier: 'auto', highContrast: false, theme: 'dark' })
    expect(a.captivePortal).toEqual({ enabled: false, markOnlineAfterJoin: false })
  })
})
```

- [ ] **Step 2: Run it to see it fail**

Run: `export PATH=/opt/homebrew/opt/node@22/bin:$PATH; npx vitest run shared/src/types.test.ts`
Expected: FAIL, because it can't resolve `./types`.

- [ ] **Step 3: Implement**

`shared/src/types.ts`:
```ts
import { z } from 'zod'

export type Id = string
export const IdSchema = z.string().min(1).max(64)

export const SideSchema = z.object({ text: z.string(), image: z.string().optional() })
export type Side = z.infer<typeof SideSchema>

export const OptionSchema = z.object({ id: IdSchema, text: z.string(), image: z.string().optional() })
export type Option = z.infer<typeof OptionSchema>

export const KindSchema = z.enum(['open', 'choice'])
export type Kind = z.infer<typeof KindSchema>
export const ChoiceModeSchema = z.enum(['buzz', 'all'])
export type ChoiceMode = z.infer<typeof ChoiceModeSchema>

export const ClueSchema = z.object({
  id: IdSchema,
  value: z.number().int().min(0),
  kind: KindSchema,
  question: SideSchema,
  answer: SideSchema,
  options: z.array(OptionSchema).optional(),
  correctOptionId: IdSchema.optional(),
  choiceMode: ChoiceModeSchema.optional(),
  shuffle: z.boolean().optional(),
  hostNote: z.string().optional(),
  dailyDouble: z.boolean().optional(),
})
export type Clue = z.infer<typeof ClueSchema>

export const CategorySchema = z.object({ id: IdSchema, name: z.string(), clues: z.array(ClueSchema) })
export type Category = z.infer<typeof CategorySchema>

export const RoundSchema = z.object({ id: IdSchema, name: z.string(), categories: z.array(CategorySchema) })
export type Round = z.infer<typeof RoundSchema>

export const FinalSchema = z.object({
  category: z.string(),
  kind: KindSchema,
  question: SideSchema,
  answer: SideSchema,
  options: z.array(OptionSchema).optional(),
  correctOptionId: IdSchema.optional(),
})
export type Final = z.infer<typeof FinalSchema>

export const SettingsSchema = z.object({
  timerSec: z.number().int().min(1).max(600).default(20),
  wrongSubtracts: z.boolean().default(true),
  mcWrongSubtracts: z.boolean().default(false),
  mcSpeedScoring: z.boolean().default(false),
  defaultKind: KindSchema.default('open'),
  defaultChoiceMode: ChoiceModeSchema.default('all'),
  optionsAutoShowSec: z.number().min(0).nullable().default(null),
  buzzOpenMode: z
    .object({ kind: z.enum(['manual', 'onClue', 'afterSec']), sec: z.number().min(0).optional() })
    .default({ kind: 'manual' }),
  buzzLeadMs: z.union([z.number().int().min(0).max(2000), z.literal('auto')]).default('auto'),
  graceMs: z.number().int().min(0).max(5000).default(300),
  earlyBuzzLockoutMs: z.number().int().min(0).max(5000).default(250),
  afterWrong: z.enum(['queue', 'reopen']).default('queue'),
  teamMode: z.boolean().default(false),
})
export type Settings = z.infer<typeof SettingsSchema>
export const DEFAULT_SETTINGS: Settings = SettingsSchema.parse({})

export const GameSchema = z.object({
  id: IdSchema,
  version: z.literal(1),
  title: z.string(),
  rounds: z.array(RoundSchema),
  final: FinalSchema.optional(),
  settings: SettingsSchema.default({}),
})
export type Game = z.infer<typeof GameSchema>

export const AppSettingsSchema = z.object({
  port: z.number().int().min(1).max(65535).default(4000),
  lanIp: z.string().optional(),
  wifi: z
    .object({
      ssid: z.string(),
      password: z.string(),
      security: z.enum(['WPA', 'WEP', 'nopass']),
      hidden: z.boolean().optional(),
    })
    .optional(),
  hostPin: z.string().optional(),
  glass: z
    .object({
      tier: z.union([z.literal('auto'), z.literal(1), z.literal(2), z.literal(3)]).default('auto'),
      highContrast: z.boolean().default(false),
      theme: z.enum(['dark', 'light']).default('dark'),
    })
    .default({}),
  captivePortal: z
    .object({ enabled: z.boolean().default(false), markOnlineAfterJoin: z.boolean().default(false) })
    .default({}),
  lastGameId: IdSchema.optional(),
})
export type AppSettings = z.infer<typeof AppSettingsSchema>
export const DEFAULT_APP_SETTINGS: AppSettings = AppSettingsSchema.parse({})

export const PlayerSchema = z.object({
  id: IdSchema,
  name: z.string().max(64),
  color: z.string().max(32),
  token: z.string(),
  teamId: IdSchema.optional(),
  ip: z.string().optional(),
})
export type Player = z.infer<typeof PlayerSchema>

export const TeamSchema = z.object({ id: IdSchema, name: z.string().max(64), color: z.string().max(32) })
export type Team = z.infer<typeof TeamSchema>

const pid = IdSchema
export const EventPayloadSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('playerJoin'), player: PlayerSchema }),
  z.object({ type: z.literal('playerToken'), playerId: pid, token: z.string(), ip: z.string().optional() }),
  z.object({ type: z.literal('playerRename'), playerId: pid, name: z.string().max(64) }),
  z.object({ type: z.literal('playerColor'), playerId: pid, color: z.string().max(32) }),
  z.object({ type: z.literal('playerKick'), playerId: pid }),
  z.object({ type: z.literal('playerMerge'), from: pid, into: pid }),
  z.object({ type: z.literal('playerReorder'), order: z.array(pid) }),
  z.object({ type: z.literal('teamCreate'), team: TeamSchema }),
  z.object({ type: z.literal('teamAssign'), playerId: pid, teamId: pid.nullable() }),
  z.object({ type: z.literal('roundSet'), index: z.number().int().min(0) }),
  z.object({ type: z.literal('gameStart') }),
  z.object({ type: z.literal('open'), clueId: pid, ddPlayerId: pid.optional() }),
  z.object({ type: z.literal('putBack') }),
  z.object({ type: z.literal('close') }),
  z.object({ type: z.literal('optionsOrder'), order: z.array(pid) }),
  z.object({ type: z.literal('optionsShow') }),
  z.object({ type: z.literal('buzzOpen'), leadMs: z.number().int().min(0) }),
  z.object({
    type: z.literal('buzz'),
    playerId: pid,
    reactionMs: z.number(),
    uncertaintyMs: z.number().min(0),
    late: z.boolean(),
  }),
  z.object({ type: z.literal('buzzLock') }),
  z.object({ type: z.literal('buzzSwap'), a: pid, b: pid }),
  z.object({ type: z.literal('buzzClose') }),
  z.object({
    type: z.literal('choicePick'),
    playerId: pid,
    optionId: pid,
    elapsedMs: z.number().min(0),
    uncertaintyMs: z.number().min(0),
  }),
  z.object({ type: z.literal('answersClose'), reason: z.enum(['host', 'timer', 'all']) }),
  z.object({ type: z.literal('correct'), playerId: pid }),
  z.object({ type: z.literal('wrong'), playerId: pid }),
  z.object({ type: z.literal('judgeOverride'), scorerId: pid, correct: z.boolean() }),
  z.object({ type: z.literal('reveal') }),
  z.object({ type: z.literal('timerStart'), durationMs: z.number().int().min(0) }),
  z.object({ type: z.literal('timerStop') }),
  z.object({ type: z.literal('timerEnd') }),
  z.object({ type: z.literal('ddWager'), playerId: pid, amount: z.number().int().min(0) }),
  z.object({ type: z.literal('ddConfirm') }),
  z.object({ type: z.literal('finalStart') }),
  z.object({ type: z.literal('finalShowQuestion') }),
  z.object({ type: z.literal('finalWager'), playerId: pid, amount: z.number().int().min(0) }),
  z.object({
    type: z.literal('finalAnswer'),
    playerId: pid,
    text: z.string().max(200).optional(),
    optionId: pid.optional(),
  }),
  z.object({ type: z.literal('finalReveal'), scorerId: pid, step: z.enum(['answer', 'wager']) }),
  z.object({ type: z.literal('finalMark'), scorerId: pid, correct: z.boolean() }),
  z.object({ type: z.literal('showPodium') }),
  z.object({ type: z.literal('adjust'), scorerId: pid, delta: z.number().int() }),
  z.object({ type: z.literal('undo'), targetSeq: z.number().int().min(1) }),
])
export type EventPayload = z.infer<typeof EventPayloadSchema>

export const EventBaseSchema = z.object({ seq: z.number().int().min(1), t: z.number(), by: z.string().min(1) })
export const EventSchema = z.intersection(EventBaseSchema, EventPayloadSchema)
export type Event = z.infer<typeof EventSchema>
```

- [ ] **Step 4: Run the tests and the type check**

Run: `export PATH=/opt/homebrew/opt/node@22/bin:$PATH; npx vitest run shared/src/types.test.ts && npm run typecheck`
Expected: 5 tests pass, and no type errors.

- [ ] **Step 5: Commit**

```bash
git add shared/src/types.ts shared/src/types.test.ts
git commit -m "feat(shared): zod data model and event schemas" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Game helpers, state shape and scoring

**Files:**
- Create: `shared/src/game.ts`, `shared/src/state.ts`, `shared/src/scoring.ts`, `shared/src/testing.ts` (only `testGame` for now)
- Test: `shared/src/scoring.test.ts`

**Interfaces:**
- Consumes: the types from Task 2.
- Produces from `game.ts`:
  - `findClue(game, clueId): ClueHit | null` (`ClueHit = { clue, roundIndex, categoryIndex, row }`)
  - `choiceModeOf(game, clue): ChoiceMode`
  - `roundTopValue(game, roundIndex): number`
  - `orderOptions(options, order: Id[] | null): Option[]`
- Produces from `state.ts`:
  - The types `BuzzEntry`, `PickEntry`, `ClueRun`, `FinalAnswer`, `FinalRun`, `TimerState`, `Phase` and `State`.
  - `initialState()`, `idleTimer()`, `newRun(clueId, ddPlayerId)`, `playerById(s, id)`, `scorerOf(game, s, playerId)`, `currentAnswerer(run)`, `isLockedOut(run, scorerId)`, `isDone(run)`, `closeAnswers(game, run)`, `mergePlayers(s, from, into)`.
- Produces from `scoring.ts`: `speedPoints(value, elapsedMs, timerSec)`, `runPoints(game, run)`, `finalPoints(final)`, `scorerIds(game, s)`, `scores(game, s): Record<Id, number>`, `ddMaxWager(game, s, scorerId, clueId)`.
- Produces from `testing.ts`: `testGame(settings?: Partial<Settings>): Game`. It has one round with clues `open100` (open), `all200` (MC Everyone answers, correct `b`), `buzz100` (MC Buzz & choose, correct `c`) and `dd200` (open Daily Double), plus an open final. Every answer text starts with `ANS_SECRET`, and one host note is `NOTE_SECRET`.

- [ ] **Step 1: Write `game.ts`, `state.ts` and the `testGame` fixture**

These are types and small helpers. The scoring tests in Step 2 cover them.

`shared/src/game.ts`:
```ts
import type { ChoiceMode, Clue, Game, Id, Option } from './types'

export interface ClueHit {
  clue: Clue
  roundIndex: number
  categoryIndex: number
  row: number
}

export function findClue(game: Game, clueId: Id): ClueHit | null {
  for (const [roundIndex, round] of game.rounds.entries())
    for (const [categoryIndex, cat] of round.categories.entries())
      for (const [row, clue] of cat.clues.entries()) if (clue.id === clueId) return { clue, roundIndex, categoryIndex, row }
  return null
}

export function choiceModeOf(game: Game, clue: Clue): ChoiceMode {
  return clue.choiceMode ?? game.settings.defaultChoiceMode
}

export function roundTopValue(game: Game, roundIndex: number): number {
  const values = game.rounds[roundIndex]?.categories.flatMap((c) => c.clues.map((x) => x.value)) ?? []
  return values.length ? Math.max(...values) : 0
}

export function orderOptions(options: Option[], order: Id[] | null): Option[] {
  if (!order) return options
  const byId = new Map(options.map((o) => [o.id, o]))
  return order.flatMap((id) => {
    const o = byId.get(id)
    return o ? [o] : []
  })
}
```

`shared/src/state.ts`:
```ts
import { findClue } from './game'
import type { Game, Id, Player, Team } from './types'

export interface BuzzEntry {
  playerId: Id
  scorerId: Id
  reactionMs: number
  uncertaintyMs: number
  late: boolean
}

export interface PickEntry {
  playerId: Id
  scorerId: Id
  optionId: Id
  elapsedMs: number
  uncertaintyMs: number
}

export interface ClueRun {
  clueId: Id
  ddPlayerId: Id | null
  ddWager: number | null
  ddWagerBy: Id | null
  ddConfirmed: boolean
  optionOrder: Id[] | null
  optionsShown: boolean
  buzzOpen: boolean
  buzzLocked: boolean
  queue: BuzzEntry[] // sorted by reactionMs (after the lock, late entries never go before the current answerer)
  greyed: Id[] // options eliminated by wrong picks in Buzz & choose
  picks: PickEntry[]
  answersClosed: boolean
  judgments: Record<Id, boolean> // scorerId -> correct?
  revealed: boolean
}

export interface FinalAnswer {
  text?: string
  optionId?: Id
}

export interface FinalRun {
  stage: 'category' | 'question' | 'reveal'
  eligible: Id[] // scorer ids with score > 0 at finalStart
  wagers: Record<Id, number>
  answers: Record<Id, FinalAnswer>
  revealed: Record<Id, { answer: boolean; wager: boolean }>
  marks: Record<Id, boolean>
  closed: boolean
}

export interface TimerState {
  status: 'idle' | 'running' | 'stopped' | 'ended'
  durationMs: number
}

export type Phase = 'lobby' | 'board' | 'clue' | 'final' | 'podium'

export interface State {
  phase: Phase
  players: Player[] // display order
  kicked: Id[]
  teams: Team[]
  roundIndex: number
  current: ClueRun | null
  runs: ClueRun[] // closed runs; reopening a clue moves its run back to `current`
  played: Id[]
  adjustments: Record<Id, number>
  final: FinalRun | null
  timer: TimerState
}

export const idleTimer = (): TimerState => ({ status: 'idle', durationMs: 0 })

export function initialState(): State {
  return {
    phase: 'lobby',
    players: [],
    kicked: [],
    teams: [],
    roundIndex: 0,
    current: null,
    runs: [],
    played: [],
    adjustments: {},
    final: null,
    timer: idleTimer(),
  }
}

export function newRun(clueId: Id, ddPlayerId: Id | null): ClueRun {
  return {
    clueId,
    ddPlayerId,
    ddWager: null,
    ddWagerBy: null,
    ddConfirmed: false,
    optionOrder: null,
    optionsShown: false,
    buzzOpen: false,
    buzzLocked: false,
    queue: [],
    greyed: [],
    picks: [],
    answersClosed: false,
    judgments: {},
    revealed: false,
  }
}

export const playerById = (s: State, id: Id): Player | undefined => s.players.find((p) => p.id === id)

/** The id that owns points for this player: their team in team mode, otherwise themselves. */
export function scorerOf(game: Game, s: State, playerId: Id): Id {
  const p = playerById(s, playerId)
  return game.settings.teamMode && p?.teamId ? p.teamId : playerId
}

/** First queue entry that hasn't been judged yet. */
export function currentAnswerer(run: ClueRun): BuzzEntry | null {
  return run.queue.find((q) => !(q.scorerId in run.judgments)) ?? null
}

export const isLockedOut = (run: ClueRun, scorerId: Id): boolean => run.judgments[scorerId] === false

/** A clue is done once someone is correct (or, for a Daily Double, once it's judged at all). */
export function isDone(run: ClueRun): boolean {
  const v = Object.values(run.judgments)
  return run.ddPlayerId !== null ? v.length > 0 : v.some(Boolean)
}

/** Close answers and auto-judge every pick that hasn't been judged yet. */
export function closeAnswers(game: Game, run: ClueRun): void {
  if (run.answersClosed) return
  run.answersClosed = true
  const correctId = findClue(game, run.clueId)?.clue.correctOptionId
  for (const p of run.picks) if (!(p.scorerId in run.judgments)) run.judgments[p.scorerId] = p.optionId === correctId
}

function moveKey<T>(rec: Record<Id, T>, from: Id, into: Id, combine?: (a: T, b: T) => T): void {
  if (!(from in rec)) return
  const a = rec[from] as T
  rec[into] = into in rec ? (combine ? combine(rec[into] as T, a) : (rec[into] as T)) : a
  delete rec[from]
}

/** Merge a duplicate join: `from`'s points and device (token, ip) move into `into`; `from` disappears. */
export function mergePlayers(s: State, from: Id, into: Id): void {
  const a = playerById(s, from)
  const b = playerById(s, into)
  if (!a || !b || from === into) return
  b.token = a.token
  if (a.ip) b.ip = a.ip
  s.players = s.players.filter((p) => p.id !== from)
  const re = (id: Id) => (id === from ? into : id)
  for (const r of s.current ? [...s.runs, s.current] : s.runs) {
    for (const q of r.queue) {
      q.playerId = re(q.playerId)
      q.scorerId = re(q.scorerId)
    }
    for (const p of r.picks) {
      p.playerId = re(p.playerId)
      p.scorerId = re(p.scorerId)
    }
    moveKey(r.judgments, from, into)
    if (r.ddPlayerId) r.ddPlayerId = re(r.ddPlayerId)
    if (r.ddWagerBy) r.ddWagerBy = re(r.ddWagerBy)
  }
  moveKey(s.adjustments, from, into, (x, y) => x + y)
  const f = s.final
  if (f) {
    f.eligible = [...new Set(f.eligible.map(re))]
    moveKey(f.wagers, from, into)
    moveKey(f.answers, from, into)
    moveKey(f.revealed, from, into)
    moveKey(f.marks, from, into)
  }
}
```

`shared/src/testing.ts` (Task 4 extends this file):
```ts
import { DEFAULT_SETTINGS, type Game, type Settings } from './types'

const OPTS = [
  { id: 'a', text: 'Alpha' },
  { id: 'b', text: 'Bravo' },
  { id: 'c', text: 'Charlie' },
]

/** Small fixture game. Answers contain ANS_SECRET and one host note is NOTE_SECRET, for the redaction tests. */
export function testGame(settings: Partial<Settings> = {}): Game {
  return {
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
}
```

- [ ] **Step 2: Write the failing scoring test**

`shared/src/scoring.test.ts`:
```ts
import { describe, expect, it } from 'vitest'
import { finalPoints, runPoints, speedPoints } from './scoring'
import { newRun, type ClueRun, type FinalRun } from './state'
import { testGame } from './testing'

const run = (clueId: string, patch: Partial<ClueRun>): ClueRun => ({ ...newRun(clueId, null), ...patch })
const pick = (scorerId: string, optionId: string, elapsedMs: number) => ({ playerId: scorerId, scorerId, optionId, elapsedMs, uncertaintyMs: 0 })

describe('speedPoints', () => {
  it('follows round(value × (0.5 + 0.5 × (1 − t/T)), 10)', () => {
    expect(speedPoints(200, 0, 20)).toBe(200)
    expect(speedPoints(200, 20000, 20)).toBe(100)
    expect(speedPoints(300, 7000, 20)).toBe(250) // 247.5 rounds to 250
    expect(speedPoints(100, 9000, 20)).toBe(80) // 77.5 rounds to 80
  })
  it('clamps t to [0, T]', () => {
    expect(speedPoints(200, -50, 20)).toBe(200)
    expect(speedPoints(200, 99000, 20)).toBe(100)
  })
})

describe('runPoints', () => {
  it('open clue: +value, and -value when wrongSubtracts', () => {
    expect(runPoints(testGame(), run('open100', { judgments: { p1: false, p2: true } }))).toEqual({ p1: -100, p2: 100 })
  })
  it('open clue: wrong is 0 when wrongSubtracts is off', () => {
    expect(runPoints(testGame({ wrongSubtracts: false }), run('open100', { judgments: { p1: false } }))).toEqual({ p1: 0 })
  })
  it('Buzz & choose follows wrongSubtracts', () => {
    expect(runPoints(testGame(), run('buzz100', { judgments: { p1: false, p2: true } }))).toEqual({ p1: -100, p2: 100 })
  })
  it('Everyone answers: wrong is 0 by default, -value with mcWrongSubtracts', () => {
    const r = run('all200', { judgments: { p1: true, p2: false }, picks: [pick('p1', 'b', 1000), pick('p2', 'a', 900)] })
    expect(runPoints(testGame(), r)).toEqual({ p1: 200, p2: 0 })
    expect(runPoints(testGame({ mcWrongSubtracts: true }), r)).toEqual({ p1: 200, p2: -200 })
  })
  it('Everyone answers: speed scoring uses the pick time', () => {
    const r = run('all200', {
      judgments: { p1: true, p2: true, p3: true },
      picks: [pick('p1', 'b', 0), pick('p2', 'b', 10000), pick('p3', 'b', 20000)],
    })
    expect(runPoints(testGame({ mcSpeedScoring: true, timerSec: 20 }), r)).toEqual({ p1: 200, p2: 150, p3: 100 })
  })
  it('Daily Double: ±wager, wrong always subtracts', () => {
    const r = { ...newRun('dd200', 'p1'), ddWager: 150, ddConfirmed: true }
    expect(runPoints(testGame({ wrongSubtracts: false }), { ...r, judgments: { p1: false } })).toEqual({ p1: -150 })
    expect(runPoints(testGame(), { ...r, judgments: { p1: true } })).toEqual({ p1: 150 })
  })
})

describe('finalPoints', () => {
  it('adds or subtracts the wager for each mark', () => {
    const f: FinalRun = {
      stage: 'reveal',
      eligible: ['p1', 'p2', 'p3'],
      wagers: { p1: 100, p2: 50 },
      answers: {},
      revealed: {},
      marks: { p1: true, p2: false, p3: false },
      closed: true,
    }
    expect(finalPoints(f)).toEqual({ p1: 100, p2: -50, p3: 0 })
  })
})
```

- [ ] **Step 3: Run it to see it fail**

Run: `export PATH=/opt/homebrew/opt/node@22/bin:$PATH; npx vitest run shared/src/scoring.test.ts`
Expected: FAIL, because it can't resolve `./scoring`.

- [ ] **Step 4: Implement**

`shared/src/scoring.ts`:
```ts
import { choiceModeOf, findClue, roundTopValue } from './game'
import type { ClueRun, FinalRun, State } from './state'
import type { Game, Id } from './types'

/** round(value × (0.5 + 0.5 × (1 − t/T)), 10), with t clamped to [0, T]. */
export function speedPoints(value: number, elapsedMs: number, timerSec: number): number {
  const T = timerSec * 1000
  const t = Math.min(Math.max(elapsedMs, 0), T)
  return Math.round((value * (0.5 + 0.5 * (1 - t / T))) / 10) * 10
}

export function runPoints(game: Game, run: ClueRun): Record<Id, number> {
  const clue = findClue(game, run.clueId)?.clue
  const out: Record<Id, number> = {}
  if (!clue) return out
  const st = game.settings
  const add = (id: Id, n: number) => {
    out[id] = (out[id] ?? 0) + n
  }
  const judged = Object.entries(run.judgments)
  if (run.ddPlayerId !== null) {
    const w = run.ddWager ?? 0
    for (const [id, ok] of judged) add(id, ok ? w : -w)
    return out
  }
  const all = clue.kind === 'choice' && choiceModeOf(game, clue) === 'all'
  for (const [id, ok] of judged) {
    if (!all) add(id, ok ? clue.value : st.wrongSubtracts ? -clue.value : 0)
    else if (!ok) add(id, st.mcWrongSubtracts ? -clue.value : 0)
    else {
      const pick = run.picks.find((p) => p.scorerId === id)
      add(id, st.mcSpeedScoring && pick ? speedPoints(clue.value, pick.elapsedMs, st.timerSec) : clue.value)
    }
  }
  return out
}

export function finalPoints(f: FinalRun): Record<Id, number> {
  const out: Record<Id, number> = {}
  for (const [id, ok] of Object.entries(f.marks)) {
    const w = f.wagers[id] ?? 0
    out[id] = ok ? w : -w
  }
  return out
}

/** Scoreboard ids in display order: teams with members, then players without a team (team mode), else players. */
export function scorerIds(game: Game, s: State): Id[] {
  if (!game.settings.teamMode) return s.players.map((p) => p.id)
  const out: Id[] = []
  for (const t of s.teams) if (s.players.some((p) => p.teamId === t.id)) out.push(t.id)
  for (const p of s.players) if (!p.teamId) out.push(p.id)
  return out
}

// ponytail: recomputed from all runs on every call; fine for hundreds of clues
export function scores(game: Game, s: State): Record<Id, number> {
  const out: Record<Id, number> = {}
  for (const id of scorerIds(game, s)) out[id] = 0
  const add = (pts: Record<Id, number>) => {
    for (const [id, n] of Object.entries(pts)) if (id in out) out[id] = (out[id] ?? 0) + n
  }
  for (const r of s.runs) add(runPoints(game, r))
  if (s.current) add(runPoints(game, s.current))
  add(s.adjustments)
  if (s.final) add(finalPoints(s.final))
  return out
}

/** Largest Daily Double wager: the larger of the scorer's score and the top value in the clue's round. */
export function ddMaxWager(game: Game, s: State, scorerId: Id, clueId: Id): number {
  const hit = findClue(game, clueId)
  const top = hit ? roundTopValue(game, hit.roundIndex) : 0
  return Math.max(scores(game, s)[scorerId] ?? 0, top)
}
```

- [ ] **Step 5: Run the tests and the type check**

Run: `export PATH=/opt/homebrew/opt/node@22/bin:$PATH; npx vitest run shared/src/scoring.test.ts && npm run typecheck`
Expected: 9 tests pass, and no type errors.

- [ ] **Step 6: Commit**

```bash
git add shared/src/game.ts shared/src/state.ts shared/src/scoring.ts shared/src/testing.ts shared/src/scoring.test.ts
git commit -m "feat(shared): state shape and scoring (open, MC, speed, DD, final, teams)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Guard and reducer (gameplay)

**Files:**
- Create: `shared/src/guard.ts`, `shared/src/reducer.ts`
- Modify: `shared/src/testing.ts` (add the `Log` class)
- Test: `shared/src/reducer.test.ts`

**Interfaces:**
- Consumes: `state.ts`, `game.ts` and `scoring.ts` from Task 3.
- Produces from `guard.ts`: `guard(game: Game, s: State, e: EventPayload, by: string): string | null`, which returns an error code or null. `by` is `'host'`, `'server'` or a player id. It also produces `nameError(s, name, selfId?)`.
  - Error codes: `forbidden`, `duplicate-id`, `bad-name`, `name-taken`, `no-player`, `no-team`, `no-round`, `phase`, `no-clue`, `dd-player`, `not-dd`, `bad-order`, `already`, `dd-unconfirmed`, `no-buzz`, `done`, `closed`, `locked-out`, `no-entry`, `not-shown`, `no-option`, `greyed`, `not-yours`, `too-high`, `not-eligible`, `empty`.
- Produces from `reducer.ts`: `reduce(game, events: Event[]): State` and `applyEvent(game, s, e: EventPayload): void` (mutates `s` and ignores events that don't apply).
- Produces from `testing.ts`: `class Log`, with these members:
  - `game`, `events`
  - `add(by, payload)`, which throws `"<type> by <by>: <code>"` when the guard refuses
  - `raw(by, payload)`
  - `host(p)`, `server(p)`, `join(...names)` (ids `p1`, `p2`, …; token `t-<name>`)
  - `buzz(playerId, reactionMs, late?)`, `pick(playerId, optionId, elapsedMs?)`
  - the getters `state` and `scores`

- [ ] **Step 1: Write the guard and the reducer**

`shared/src/guard.ts`:
```ts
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
      if (run.buzzOpen) return 'already'
      return isDone(run) ? 'done' : null
    case 'buzz': {
      if (!run || !run.buzzOpen) return 'closed'
      if (!playerById(s, e.playerId)) return 'no-player'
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
      return currentAnswerer(run)?.scorerId === id ? null : 'not-yours'
    }
    case 'answersClose':
      if (run) return mode === 'all' && run.optionsShown && !run.answersClosed ? null : 'phase'
      return s.final?.stage === 'question' && !s.final.closed ? null : 'phase'
    case 'correct':
    case 'wrong':
      if (!run) return 'no-clue'
      return playerById(s, e.playerId) ? null : 'no-player'
    case 'judgeOverride':
      return run ?? s.runs.at(-1) ? null : 'no-clue'
    case 'timerStart':
      return s.phase === 'clue' || s.phase === 'final' ? null : 'phase'
    case 'timerStop':
    case 'timerEnd':
      return s.timer.status === 'running' ? null : 'phase'
    case 'ddWager': {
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
    case 'finalMark':
      return s.final?.eligible.includes(e.scorerId) ? null : 'not-eligible'
    case 'showPodium':
      return s.phase === 'final' || s.phase === 'board' ? null : 'phase'
    case 'adjust':
    case 'undo':
      return null
  }
}
```

`shared/src/reducer.ts`:
```ts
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
  type FinalAnswer,
  type State,
} from './state'
import type { Event, EventPayload, Game, Id } from './types'

export function reduce(game: Game, events: Event[]): State {
  const s = initialState()
  for (const e of events) applyEvent(game, s, e)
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
      if (s.played.includes(run.clueId)) s.runs.push(run) // a resumed clue keeps its earlier result
      s.current = null
      s.phase = 'board'
      s.timer = idleTimer()
      return
    case 'close':
      if (!run) return
      s.runs.push(run)
      if (!s.played.includes(run.clueId)) s.played.push(run.clueId)
      s.current = null
      s.phase = 'board'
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
      let at = run.queue.findIndex((q) => q.reactionMs > e.reactionMs)
      if (at === -1) at = run.queue.length
      if (run.buzzLocked) {
        const ans = currentAnswerer(run)
        at = Math.max(at, ans ? run.queue.indexOf(ans) + 1 : run.queue.length)
      }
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
      if (run) run.buzzOpen = false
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
      if (currentAnswerer(run)?.scorerId !== scorerId) return
      run.picks.push(pick)
      run.judgments[scorerId] = correct
      if (correct) run.buzzOpen = false
      else run.greyed.push(e.optionId)
      return
    }
    case 'answersClose':
      if (run) closeAnswers(game, run)
      else if (s.final) s.final.closed = true
      return
    case 'correct':
    case 'wrong':
      if (!run) return
      run.judgments[sc(e.playerId)] = e.type === 'correct'
      if (e.type === 'correct') run.buzzOpen = false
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
      return
    case 'timerStart':
      s.timer = { status: 'running', durationMs: e.durationMs }
      return
    case 'timerStop':
      if (s.timer.status === 'running') s.timer.status = 'stopped'
      return
    case 'timerEnd':
      if (s.timer.status === 'running') s.timer.status = 'ended'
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
```

Add the `Log` class to `shared/src/testing.ts`. Replace the import line at the top and append the class:
```ts
import { guard } from './guard'
import { reduce } from './reducer'
import { scores } from './scoring'
import type { State } from './state'
import { DEFAULT_SETTINGS, type Event, type EventPayload, type Game, type Settings } from './types'
```
```ts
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
```

- [ ] **Step 2: Write the failing gameplay tests**

`shared/src/reducer.test.ts`:
```ts
import { describe, expect, it } from 'vitest'
import { reduce } from './reducer'
import { currentAnswerer } from './state'
import { Log, testGame } from './testing'
import type { Settings } from './types'

const started = (settings: Partial<Settings> = {}) =>
  new Log(testGame(settings)).join('Anna', 'Ben', 'Chris').host({ type: 'gameStart' })

describe('open clue buzzing', () => {
  it('orders buzzes by reaction time, not arrival order', () => {
    const l = started().host({ type: 'open', clueId: 'open100' }).host({ type: 'buzzOpen', leadMs: 200 })
    l.buzz('p2', 480).buzz('p1', 412).buzz('p3', 722)
    expect(l.state.current!.queue.map((q) => q.playerId)).toEqual(['p1', 'p2', 'p3'])
  })

  it('wrong passes to the next in queue; wrongSubtracts applies', () => {
    const l = started().host({ type: 'open', clueId: 'open100' }).host({ type: 'buzzOpen', leadMs: 0 })
    l.buzz('p1', 400).buzz('p2', 450).host({ type: 'wrong', playerId: 'p1' })
    expect(currentAnswerer(l.state.current!)!.playerId).toBe('p2')
    l.host({ type: 'correct', playerId: 'p2' }).host({ type: 'close' })
    expect(l.scores).toEqual({ p1: -100, p2: 100, p3: 0 })
    expect(l.state.played).toEqual(['open100'])
    expect(l.state.phase).toBe('board')
  })

  it('wrong is 0 when wrongSubtracts is off', () => {
    const l = started({ wrongSubtracts: false }).host({ type: 'open', clueId: 'open100' }).host({ type: 'buzzOpen', leadMs: 0 })
    l.buzz('p1', 400).host({ type: 'wrong', playerId: 'p1' })
    expect(l.scores.p1).toBe(0)
  })

  it('a player who answered wrong cannot buzz again after reopen', () => {
    const l = started().host({ type: 'open', clueId: 'open100' }).host({ type: 'buzzOpen', leadMs: 0 })
    l.buzz('p1', 400).host({ type: 'wrong', playerId: 'p1' }).server({ type: 'buzzOpen', leadMs: 200 })
    expect(() => l.buzz('p1', 300)).toThrow(/locked-out/)
    l.buzz('p2', 300)
    expect(l.state.current!.queue.map((q) => q.playerId)).toEqual(['p2'])
  })

  it('refuses buzzes while closed and duplicate buzzes', () => {
    const l = started().host({ type: 'open', clueId: 'open100' })
    expect(() => l.buzz('p1', 100)).toThrow(/closed/)
    l.host({ type: 'buzzOpen', leadMs: 0 }).buzz('p1', 100)
    expect(() => l.buzz('p1', 90)).toThrow(/already/)
  })

  it('a late buzz after the lock never takes #1', () => {
    const l = started().host({ type: 'open', clueId: 'open100' }).host({ type: 'buzzOpen', leadMs: 0 })
    l.buzz('p1', 400).server({ type: 'buzzLock' }).buzz('p2', 300, true)
    expect(l.state.current!.queue.map((q) => [q.playerId, q.late])).toEqual([
      ['p1', false],
      ['p2', true],
    ])
    l.host({ type: 'buzzSwap', a: 'p1', b: 'p2' })
    expect(l.state.current!.queue.map((q) => q.playerId)).toEqual(['p2', 'p1'])
  })

  it('players can only act as themselves; players cannot send host commands', () => {
    const l = started().host({ type: 'open', clueId: 'open100' }).host({ type: 'buzzOpen', leadMs: 0 })
    expect(() => l.add('p2', { type: 'buzz', playerId: 'p1', reactionMs: 1, uncertaintyMs: 1, late: false })).toThrow(/forbidden/)
    expect(() => l.add('host', { type: 'buzz', playerId: 'p1', reactionMs: 1, uncertaintyMs: 1, late: false })).toThrow(/forbidden/)
    expect(() => l.add('p1', { type: 'close' })).toThrow(/forbidden/)
    expect(() => l.add('host', { type: 'buzzLock' })).toThrow(/forbidden/)
  })

  it('apply is lenient: an inapplicable raw event changes nothing', () => {
    const l = started()
    const before = JSON.stringify(l.state)
    l.raw('p1', { type: 'buzz', playerId: 'p1', reactionMs: 1, uncertaintyMs: 1, late: false })
    expect(JSON.stringify(l.state)).toBe(before)
  })
})

describe('MC Buzz & choose', () => {
  it('a wrong pick greys the option and passes to the next in queue', () => {
    const l = started().host({ type: 'open', clueId: 'buzz100' })
    expect(() => l.pick('p1', 'a')).toThrow(/not-shown/)
    l.host({ type: 'optionsShow' }).host({ type: 'buzzOpen', leadMs: 0 }).buzz('p1', 300).buzz('p2', 350)
    expect(() => l.pick('p2', 'c')).toThrow(/not-yours/)
    l.pick('p1', 'a')
    expect(l.state.current!.greyed).toEqual(['a'])
    expect(() => l.pick('p2', 'a')).toThrow(/greyed/)
    l.pick('p2', 'c').host({ type: 'close' })
    expect(l.scores).toEqual({ p1: -100, p2: 100, p3: 0 })
  })
})

describe('MC Everyone answers', () => {
  const openAll = (settings: Partial<Settings> = {}) =>
    started(settings).host({ type: 'open', clueId: 'all200' }).host({ type: 'optionsShow' })

  it('cannot open buzzers', () => {
    expect(() => openAll().host({ type: 'buzzOpen', leadMs: 0 })).toThrow(/no-buzz/)
  })

  it('locks one pick each and judges at close; wrong is 0 by default', () => {
    const l = openAll().pick('p1', 'b').pick('p2', 'a')
    expect(l.state.current!.judgments).toEqual({})
    expect(() => l.pick('p1', 'c')).toThrow(/already/)
    l.server({ type: 'answersClose', reason: 'timer' })
    expect(() => l.pick('p3', 'b')).toThrow(/closed/)
    l.host({ type: 'reveal' }).host({ type: 'close' })
    expect(l.scores).toEqual({ p1: 200, p2: 0, p3: 0 })
  })

  it('mcWrongSubtracts', () => {
    const l = openAll({ mcWrongSubtracts: true }).pick('p2', 'a').host({ type: 'answersClose', reason: 'host' })
    expect(l.scores.p2).toBe(-200)
  })

  it('speed scoring', () => {
    const l = openAll({ mcSpeedScoring: true, timerSec: 20 }).pick('p1', 'b', 0).pick('p2', 'b', 10000).pick('p3', 'b', 20000)
    l.server({ type: 'answersClose', reason: 'all' })
    expect(l.scores).toEqual({ p1: 200, p2: 150, p3: 100 })
  })

  it('reveal closes answers; host override flips a judgement', () => {
    const l = openAll().pick('p2', 'a').host({ type: 'reveal' })
    expect(l.state.current!.answersClosed).toBe(true)
    l.host({ type: 'judgeOverride', scorerId: 'p2', correct: true })
    expect(l.scores.p2).toBe(200)
  })

  it('options can be reordered and must be a permutation', () => {
    const l = started().host({ type: 'open', clueId: 'all200' })
    expect(() => l.host({ type: 'optionsOrder', order: ['a', 'b'] })).toThrow(/bad-order/)
    l.host({ type: 'optionsOrder', order: ['c', 'a', 'b'] })
    expect(l.state.current!.optionOrder).toEqual(['c', 'a', 'b'])
  })
})

describe('Daily Double', () => {
  it('needs a player when opened', () => {
    expect(() => started().host({ type: 'open', clueId: 'dd200' })).toThrow(/dd-player/)
    expect(() => started().host({ type: 'open', clueId: 'open100', ddPlayerId: 'p1' })).toThrow(/not-dd/)
  })

  it('wager is bounded by max(score, top value); wrong subtracts it', () => {
    const l = started().host({ type: 'open', clueId: 'dd200', ddPlayerId: 'p1' })
    expect(() => l.host({ type: 'buzzOpen', leadMs: 0 })).toThrow(/no-buzz/)
    expect(() => l.add('p1', { type: 'ddWager', playerId: 'p1', amount: 201 })).toThrow(/too-high/)
    expect(() => l.add('p2', { type: 'ddWager', playerId: 'p2', amount: 100 })).toThrow(/not-yours/)
    expect(() => l.host({ type: 'ddConfirm' })).toThrow(/phase/)
    l.add('p1', { type: 'ddWager', playerId: 'p1', amount: 50 }).add('p1', { type: 'ddWager', playerId: 'p1', amount: 150 })
    l.host({ type: 'ddConfirm' })
    expect(() => l.add('p1', { type: 'ddWager', playerId: 'p1', amount: 10 })).toThrow(/phase/)
    l.host({ type: 'wrong', playerId: 'p1' }).host({ type: 'close' })
    expect(l.scores.p1).toBe(-150)
  })
})

describe('final round', () => {
  it('only positive scores play; wagers bounded by score; marks apply the wager', () => {
    const l = started()
    l.host({ type: 'open', clueId: 'open100' }).host({ type: 'buzzOpen', leadMs: 0 }).buzz('p1', 300)
    l.host({ type: 'correct', playerId: 'p1' }).host({ type: 'close' })
    l.host({ type: 'open', clueId: 'all200' }).host({ type: 'optionsShow' }).pick('p2', 'b').pick('p1', 'a')
    l.host({ type: 'reveal' }).host({ type: 'close' })
    expect(l.scores).toEqual({ p1: 100, p2: 200, p3: 0 })

    l.host({ type: 'finalStart' })
    expect(l.state.final!.eligible).toEqual(['p1', 'p2'])
    expect(() => l.add('p3', { type: 'finalWager', playerId: 'p3', amount: 0 })).toThrow(/not-eligible/)
    expect(() => l.add('p1', { type: 'finalWager', playerId: 'p1', amount: 101 })).toThrow(/too-high/)
    expect(() => l.add('p1', { type: 'finalAnswer', playerId: 'p1', text: 'x' })).toThrow(/phase/)
    l.add('p1', { type: 'finalWager', playerId: 'p1', amount: 100 }).add('p2', { type: 'finalWager', playerId: 'p2', amount: 50 })
    l.host({ type: 'finalShowQuestion' })
    expect(() => l.add('p1', { type: 'finalAnswer', playerId: 'p1', text: '  ' })).toThrow(/empty/)
    l.add('p1', { type: 'finalAnswer', playerId: 'p1', text: 'Bell' }).add('p2', { type: 'finalAnswer', playerId: 'p2', text: 'Edison' })
    l.host({ type: 'finalReveal', scorerId: 'p1', step: 'answer' }).host({ type: 'finalMark', scorerId: 'p1', correct: true })
    l.host({ type: 'finalReveal', scorerId: 'p2', step: 'answer' }).host({ type: 'finalMark', scorerId: 'p2', correct: false })
    expect(l.scores).toEqual({ p1: 200, p2: 150, p3: 0 })
    l.host({ type: 'showPodium' })
    expect(l.state.phase).toBe('podium')
  })

  it('MC final is auto-marked on answer reveal', () => {
    const game = testGame()
    game.final = {
      category: 'F',
      kind: 'choice',
      question: { text: 'Q' },
      answer: { text: 'ANS_SECRET final' },
      options: [
        { id: 'x', text: 'X' },
        { id: 'y', text: 'Y' },
      ],
      correctOptionId: 'y',
    }
    const l = new Log(game).join('Anna').host({ type: 'gameStart' }).host({ type: 'adjust', scorerId: 'p1', delta: 300 })
    l.host({ type: 'finalStart' }).add('p1', { type: 'finalWager', playerId: 'p1', amount: 100 }).host({ type: 'finalShowQuestion' })
    expect(() => l.add('p1', { type: 'finalAnswer', playerId: 'p1', optionId: 'z' })).toThrow(/no-option/)
    l.add('p1', { type: 'finalAnswer', playerId: 'p1', optionId: 'y' }).host({ type: 'finalReveal', scorerId: 'p1', step: 'answer' })
    expect(l.state.final!.marks).toEqual({ p1: true })
    expect(l.scores.p1).toBe(400)
  })
})

describe('team mode', () => {
  const teams = () =>
    new Log(testGame({ teamMode: true }))
      .join('Anna', 'Ben', 'Chris')
      .host({ type: 'teamCreate', team: { id: 'red', name: 'Red', color: '#f00' } })
      .host({ type: 'teamCreate', team: { id: 'blue', name: 'Blue', color: '#00f' } })
      .host({ type: 'teamAssign', playerId: 'p1', teamId: 'red' })
      .host({ type: 'teamAssign', playerId: 'p2', teamId: 'red' })
      .host({ type: 'teamAssign', playerId: 'p3', teamId: 'blue' })
      .host({ type: 'gameStart' })

  it('one buzz per team, points go to the team', () => {
    const l = teams().host({ type: 'open', clueId: 'open100' }).host({ type: 'buzzOpen', leadMs: 0 }).buzz('p1', 400)
    expect(() => l.buzz('p2', 300)).toThrow(/already/)
    l.buzz('p3', 500).host({ type: 'correct', playerId: 'p1' }).host({ type: 'close' })
    expect(l.scores).toEqual({ red: 100, blue: 0 })
  })

  it('Everyone answers: the first pick counts for the team', () => {
    const l = teams().host({ type: 'open', clueId: 'all200' }).host({ type: 'optionsShow' }).pick('p1', 'a')
    expect(() => l.pick('p2', 'b')).toThrow(/already/)
    l.pick('p3', 'b').host({ type: 'reveal' })
    expect(l.scores).toEqual({ red: 0, blue: 200 })
  })

  it('assigning to an unknown team is refused', () => {
    expect(() => teams().host({ type: 'teamAssign', playerId: 'p1', teamId: 'green' })).toThrow(/no-team/)
  })
})

describe('reopening a played tile', () => {
  it('resumes the earlier run, so points are not counted twice', () => {
    const l = started().host({ type: 'open', clueId: 'open100' }).host({ type: 'buzzOpen', leadMs: 0 }).buzz('p1', 300)
    l.host({ type: 'correct', playerId: 'p1' }).host({ type: 'close' })
    l.host({ type: 'open', clueId: 'open100' })
    expect(l.state.current!.judgments).toEqual({ p1: true })
    l.host({ type: 'putBack' })
    expect(l.scores.p1).toBe(100)
    expect(l.state.runs).toHaveLength(1)
  })
})

describe('reduce', () => {
  it('is deterministic', () => {
    const l = started().host({ type: 'open', clueId: 'open100' })
    expect(reduce(l.game, l.events)).toEqual(reduce(l.game, l.events))
  })
})
```

- [ ] **Step 3: Run the tests**

Run: `export PATH=/opt/homebrew/opt/node@22/bin:$PATH; npx vitest run shared/src/reducer.test.ts`
Expected: all pass. The guard and reducer were written in Step 1, so if anything fails, compare the failing assertion with the rules in the spec (§5.4, §5.5, §6.1, §7) and fix the code, not the test.

- [ ] **Step 4: Run the whole suite and the type check**

Run: `export PATH=/opt/homebrew/opt/node@22/bin:$PATH; npm test && npm run typecheck`
Expected: all tests pass, and no type errors.

- [ ] **Step 5: Commit**

```bash
git add shared/src/guard.ts shared/src/reducer.ts shared/src/testing.ts shared/src/reducer.test.ts
git commit -m "feat(shared): guard and event reducer for open, MC, DD, final and team play" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Undo and roster management

**Files:**
- Create: `shared/src/undo.ts`
- Modify: `shared/src/reducer.ts` (`reduce` skips undone events), `shared/src/testing.ts` (add `Log.undo()`)
- Test: `shared/src/undo.test.ts`, `shared/src/roster.test.ts`

**Interfaces:**
- Consumes: `reduce`, `applyEvent`, `Log` from Task 4.
- Produces from `undo.ts`: `ROSTER_TYPES: Set<string>`, `undoneSeqs(events: Event[]): Set<number>`, `undoTarget(events: Event[]): number | null`. `Log.undo(): this` appends `undo` for `undoTarget` and throws `nothing to undo` when there is none.
- **Rule:** undo targets the latest host event that isn't an `undo` and hasn't already been undone. It also removes every non-host event between the target and the undo, except roster events (joins, tokens, renames, colours, kicks, merges, reorders and team changes).

- [ ] **Step 1: Write the failing tests**

`shared/src/undo.test.ts`:
```ts
import { describe, expect, it } from 'vitest'
import { Log, testGame } from './testing'
import { undoTarget } from './undo'

const started = () => new Log(testGame()).join('Anna', 'Ben', 'Chris').host({ type: 'gameStart' })

describe('undo', () => {
  it('removes the last host event and the player events after it, step by step', () => {
    const l = started().host({ type: 'open', clueId: 'open100' }).host({ type: 'buzzOpen', leadMs: 0 })
    l.buzz('p1', 400).buzz('p2', 450)
    l.undo()
    expect(l.state.current!.buzzOpen).toBe(false)
    expect(l.state.current!.queue).toEqual([])
    l.undo()
    expect(l.state.current).toBeNull()
    l.undo()
    expect(l.state.phase).toBe('lobby')
    expect(() => l.undo()).toThrow(/nothing to undo/)
    expect(l.state.players).toHaveLength(3)
  })

  it('restores a score after undoing a judgement', () => {
    const l = started().host({ type: 'open', clueId: 'open100' }).host({ type: 'buzzOpen', leadMs: 0 }).buzz('p1', 400)
    l.host({ type: 'wrong', playerId: 'p1' })
    expect(l.scores.p1).toBe(-100)
    l.undo()
    expect(l.scores.p1).toBe(0)
    expect(l.state.current!.queue.map((q) => q.playerId)).toEqual(['p1'])
  })

  it('never undoes joins that happened after the target', () => {
    const l = started().host({ type: 'open', clueId: 'open100' }).join('Dan')
    l.undo()
    expect(l.state.current).toBeNull()
    expect(l.state.players.map((p) => p.name)).toEqual(['Anna', 'Ben', 'Chris', 'Dan'])
  })

  it('undoes server events caused after the target (e.g. timer end)', () => {
    const l = started().host({ type: 'open', clueId: 'all200' }).host({ type: 'optionsShow' })
    l.host({ type: 'timerStart', durationMs: 20000 }).server({ type: 'timerEnd' })
    l.undo()
    expect(l.state.timer.status).toBe('idle')
  })

  it('undoTarget skips undo events and already-undone events', () => {
    const l = started().host({ type: 'open', clueId: 'open100' })
    const openSeq = l.events.at(-1)!.seq
    expect(undoTarget(l.events)).toBe(openSeq)
    l.undo()
    expect(undoTarget(l.events)).toBe(openSeq - 1) // gameStart
  })
})
```

`shared/src/roster.test.ts`:
```ts
import { describe, expect, it } from 'vitest'
import { Log, testGame } from './testing'

const started = () => new Log(testGame()).join('Anna', 'Ben', 'Chris').host({ type: 'gameStart' })

describe('roster', () => {
  it('names are trimmed, unique without regard to case, and 1–16 characters', () => {
    const l = new Log(testGame()).join('  Anna ')
    expect(l.state.players[0]!.name).toBe('Anna')
    expect(() => l.join('anna')).toThrow(/name-taken/)
    expect(() => l.join('x'.repeat(17))).toThrow(/bad-name/)
    expect(() => l.join('   ')).toThrow(/bad-name/)
    l.join('x'.repeat(16))
  })

  it('rename checks uniqueness but allows renaming yourself', () => {
    const l = started()
    expect(() => l.host({ type: 'playerRename', playerId: 'p2', name: 'ANNA' })).toThrow(/name-taken/)
    l.host({ type: 'playerRename', playerId: 'p1', name: 'anna' })
    expect(l.state.players[0]!.name).toBe('anna')
  })

  it('kick removes the player and their id cannot rejoin', () => {
    const l = started().host({ type: 'playerKick', playerId: 'p2' })
    expect(l.state.players.map((p) => p.id)).toEqual(['p1', 'p3'])
    expect(() =>
      l.server({ type: 'playerJoin', player: { id: 'p2', name: 'Ben', color: '#000', token: 'x' } }),
    ).toThrow(/duplicate-id/)
  })

  it('reorder puts listed players first, others keep their order', () => {
    const l = started().host({ type: 'playerReorder', order: ['p3', 'p1'] })
    expect(l.state.players.map((p) => p.id)).toEqual(['p3', 'p1', 'p2'])
  })

  it('token and colour updates', () => {
    const l = started().server({ type: 'playerToken', playerId: 'p1', token: 'new', ip: '192.168.1.20' })
    l.host({ type: 'playerColor', playerId: 'p1', color: '#00ff00' })
    expect(l.state.players[0]).toMatchObject({ token: 'new', ip: '192.168.1.20', color: '#00ff00' })
  })

  it('merge moves points and the device into the surviving player', () => {
    const l = new Log(testGame()).join('Anna', 'Ben', 'Anna 2').host({ type: 'gameStart' })
    l.host({ type: 'open', clueId: 'open100' }).host({ type: 'buzzOpen', leadMs: 0 }).buzz('p1', 300)
    l.host({ type: 'correct', playerId: 'p1' }).host({ type: 'close' })
    l.host({ type: 'open', clueId: 'all200' }).host({ type: 'optionsShow' }).pick('p3', 'b').host({ type: 'reveal' }).host({ type: 'close' })
    l.host({ type: 'adjust', scorerId: 'p3', delta: 50 })
    l.host({ type: 'playerMerge', from: 'p3', into: 'p1' })
    expect(l.scores).toEqual({ p1: 350, p2: 0 })
    expect(l.state.players.find((p) => p.id === 'p1')!.token).toBe('t-Anna 2')
    expect(() => l.host({ type: 'playerMerge', from: 'p1', into: 'p1' })).toThrow(/no-player/)
  })

  it('adjust corrects a score', () => {
    const l = started().host({ type: 'adjust', scorerId: 'p2', delta: -40 })
    expect(l.scores.p2).toBe(-40)
  })
})
```

- [ ] **Step 2: Run them to see them fail**

Run: `export PATH=/opt/homebrew/opt/node@22/bin:$PATH; npx vitest run shared/src/undo.test.ts shared/src/roster.test.ts`
Expected: FAIL, because `./undo` can't be resolved. The roster tests may pass already, since Task 4 implemented them. That's fine, as they lock the behaviour in place.

- [ ] **Step 3: Implement**

`shared/src/undo.ts`:
```ts
import type { Event } from './types'

/** Events that are never removed as a side effect of undoing something else. */
export const ROSTER_TYPES = new Set<string>([
  'playerJoin',
  'playerToken',
  'playerRename',
  'playerColor',
  'playerKick',
  'playerMerge',
  'playerReorder',
  'teamCreate',
  'teamAssign',
])

// ponytail: O(undos × events); event logs are hundreds of lines
export function undoneSeqs(events: Event[]): Set<number> {
  const undone = new Set<number>()
  for (const u of events) {
    if (u.type !== 'undo') continue
    undone.add(u.targetSeq)
    for (const e of events)
      if (e.seq > u.targetSeq && e.seq < u.seq && e.by !== 'host' && !ROSTER_TYPES.has(e.type)) undone.add(e.seq)
  }
  return undone
}

/** The latest host event that is not an undo and not already undone. */
export function undoTarget(events: Event[]): number | null {
  const undone = undoneSeqs(events)
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i]!
    if (e.by === 'host' && e.type !== 'undo' && !undone.has(e.seq)) return e.seq
  }
  return null
}
```

In `shared/src/reducer.ts`, add the import and replace `reduce`:
```ts
import { undoneSeqs } from './undo'
```
```ts
export function reduce(game: Game, events: Event[]): State {
  const undone = undoneSeqs(events)
  const s = initialState()
  for (const e of events) if (!undone.has(e.seq)) applyEvent(game, s, e)
  return s
}
```

In `shared/src/testing.ts`, add `import { undoTarget } from './undo'` and this method to `Log`:
```ts
  undo(): this {
    const target = undoTarget(this.events)
    if (target === null) throw new Error('nothing to undo')
    return this.host({ type: 'undo', targetSeq: target })
  }
```

- [ ] **Step 4: Run the whole suite and the type check**

Run: `export PATH=/opt/homebrew/opt/node@22/bin:$PATH; npm test && npm run typecheck`
Expected: all tests pass, and no type errors.

- [ ] **Step 5: Commit**

```bash
git add shared/src/undo.ts shared/src/reducer.ts shared/src/testing.ts shared/src/undo.test.ts shared/src/roster.test.ts
git commit -m "feat(shared): unlimited undo and roster management" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Per-role views (redaction) and WebSocket protocol

**Files:**
- Create: `shared/src/view.ts`, `shared/src/protocol.ts`
- Test: `shared/src/view.test.ts`, `shared/src/protocol.test.ts`

**Interfaces:**
- Consumes: `State`, `scores`, `scorerOf`, `findClue`, `choiceModeOf`, `orderOptions`, `EventPayloadSchema`, `Log`.
- Produces from `view.ts`:
  - `type Role = 'host' | 'board' | 'player'`
  - The types `Grid`, `GridClue`, `PublicPlayer`, `CurrentView`, `FinalView`, `PublicView`, `HostView` and `View`.
  - `viewFor(game, s, role, playerId?): View`
- Produces from `protocol.ts`: `PROTOCOL_VERSION = 1`, `ClientMsgSchema`, `type ClientMsg`, `type ServerMsg`, `parseClientMsg(raw: string)`, which returns `{ ok: true; msg } | { ok: false; error }`.
- **Redaction rules** (spec §10.4). The board and players never get:
  - the answer or `correctOptionId` before `revealed`
  - host notes
  - tokens or IPs
  - `dailyDouble` flags on the grid
  - picks (in Everyone answers mode, and for a Daily Double MC) before reveal; only who has answered is shown
  - final wagers and answers before each one is revealed
  - the final answer before the reveal stage

  Players also get their own `myPick`, `myWager` and `myAnswer`. Public scores leave out final marks whose wager hasn't been revealed yet.

- [ ] **Step 1: Write the failing tests**

`shared/src/view.test.ts`:
```ts
import { describe, expect, it } from 'vitest'
import { Log, testGame } from './testing'
import type { EventPayload } from './types'
import { viewFor, type HostView, type PublicView } from './view'

const started = () => new Log(testGame()).join('Anna', 'Ben', 'Chris').host({ type: 'gameStart' })
const board = (l: Log) => viewFor(l.game, l.state, 'board') as PublicView
const player = (l: Log, id: string) => viewFor(l.game, l.state, 'player', id) as PublicView

describe('viewFor', () => {
  it('board hides answer, correct option, picks and notes until reveal', () => {
    const l = started().host({ type: 'open', clueId: 'all200' }).host({ type: 'optionsShow' }).pick('p1', 'b')
    let v = board(l)
    expect(v.current!.answer).toBeNull()
    expect(v.current!.correctOptionId).toBeNull()
    expect(v.current!.picks).toBeNull()
    expect(v.current!.judgments).toEqual({})
    expect(v.current!.answered).toEqual(['p1'])
    expect(JSON.stringify(v)).not.toMatch(/ANS_SECRET|NOTE_SECRET/)
    l.server({ type: 'answersClose', reason: 'timer' })
    expect(board(l).current!.judgments).toEqual({})
    l.host({ type: 'reveal' })
    v = board(l)
    expect(v.current!.answer!.text).toBe('ANS_SECRET all200')
    expect(v.current!.correctOptionId).toBe('b')
    expect(v.current!.picks).toHaveLength(1)
  })

  it('options appear only once shown, in the stored order', () => {
    const l = started().host({ type: 'open', clueId: 'buzz100' })
    expect(board(l).current!.options).toBeNull()
    l.host({ type: 'optionsOrder', order: ['c', 'a', 'b'] }).host({ type: 'optionsShow' })
    expect(board(l).current!.options!.map((o) => o.id)).toEqual(['c', 'a', 'b'])
  })

  it('players see only their own pick', () => {
    const l = started().host({ type: 'open', clueId: 'all200' }).host({ type: 'optionsShow' }).pick('p1', 'b')
    expect(player(l, 'p1').current!.myPick).toBe('b')
    expect(player(l, 'p2').current!.myPick).toBeNull()
    expect(player(l, 'p1').me).toEqual({ playerId: 'p1', scorerId: 'p1' })
  })

  it('grid hides Daily Double flags; tokens never leave the host view', () => {
    const l = started()
    const json = JSON.stringify(board(l))
    expect(json).not.toContain('dailyDouble')
    expect(json).not.toContain('t-Anna')
    expect(board(l).board.rounds[0]!.categories[1]!.clues[1]).toEqual({ id: 'dd200', value: 200 })
    const host = viewFor(l.game, l.state, 'host') as HostView
    expect(host.state.players[0]!.token).toBe('t-Anna')
  })

  it('DD wager: visible to the DD player before confirm, to everyone after', () => {
    const l = started().host({ type: 'open', clueId: 'dd200', ddPlayerId: 'p1' }).add('p1', { type: 'ddWager', playerId: 'p1', amount: 120 })
    expect(board(l).current!.ddWager).toBeNull()
    expect(player(l, 'p1').current!.ddWager).toBe(120)
    l.host({ type: 'ddConfirm' })
    expect(board(l).current!.ddWager).toBe(120)
    expect(board(l).current!.dailyDouble).toBe(true)
  })

  it('final wagers and answers stay hidden until revealed', () => {
    const l = started().host({ type: 'adjust', scorerId: 'p1', delta: 500 }).host({ type: 'finalStart' })
    expect(board(l).final!.question).toBeNull()
    l.add('p1', { type: 'finalWager', playerId: 'p1', amount: 300 }).host({ type: 'finalShowQuestion' })
    l.add('p1', { type: 'finalAnswer', playerId: 'p1', text: 'Bell' })
    let v = board(l)
    expect(v.final!.wagered).toEqual(['p1'])
    expect(v.final!.answered).toEqual(['p1'])
    expect(v.final!.revealed).toEqual({})
    expect(v.final!.answer).toBeNull()
    expect(player(l, 'p1').final!.myWager).toBe(300)
    l.host({ type: 'finalReveal', scorerId: 'p1', step: 'answer' }).host({ type: 'finalMark', scorerId: 'p1', correct: true })
    v = board(l)
    expect(v.final!.revealed).toEqual({ p1: { answer: { text: 'Bell' } } })
    expect(v.scores.p1).toBe(500) // mark is hidden until the wager is revealed
    l.host({ type: 'finalReveal', scorerId: 'p1', step: 'wager' })
    expect(board(l).final!.revealed.p1!.wager).toBe(300)
    expect(board(l).scores.p1).toBe(800)
  })
})

// Seeded random test: random legal games never leak secrets to the board or phones.
function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

describe('redaction property', () => {
  it('holds over 200 random games of 80 steps', () => {
    for (let g = 0; g < 200; g++) {
      const rng = mulberry32(g + 1)
      const pick = <T,>(a: readonly T[]): T => a[Math.floor(rng() * a.length)]!
      const l = started()
      for (let step = 0; step < 80; step++) {
        const p = pick(['p1', 'p2', 'p3'])
        const proposals: [string, EventPayload][] = [
          ['host', { type: 'open', clueId: pick(['open100', 'all200', 'buzz100']) }],
          ['host', { type: 'open', clueId: 'dd200', ddPlayerId: p }],
          ['host', { type: 'optionsShow' }],
          ['host', { type: 'buzzOpen', leadMs: 0 }],
          [p, { type: 'buzz', playerId: p, reactionMs: rng() * 1000, uncertaintyMs: 3, late: false }],
          [p, { type: 'choicePick', playerId: p, optionId: pick(['a', 'b', 'c']), elapsedMs: rng() * 20000, uncertaintyMs: 3 }],
          [p, { type: 'ddWager', playerId: p, amount: Math.floor(rng() * 200) }],
          ['host', { type: 'ddConfirm' }],
          ['server', { type: 'answersClose', reason: 'timer' }],
          ['host', { type: 'correct', playerId: p }],
          ['host', { type: 'wrong', playerId: p }],
          ['host', { type: 'reveal' }],
          ['host', { type: 'close' }],
          ['host', { type: 'putBack' }],
          ['host', { type: 'adjust', scorerId: p, delta: 100 }],
          ['host', { type: 'finalStart' }],
          [p, { type: 'finalWager', playerId: p, amount: Math.floor(rng() * 100) }],
          ['host', { type: 'finalShowQuestion' }],
          [p, { type: 'finalAnswer', playerId: p, text: 'guess' }],
          ['host', { type: 'finalReveal', scorerId: p, step: pick(['answer', 'wager'] as const) }],
        ]
        const [by, payload] = pick(proposals)
        try {
          if (rng() < 0.05) l.undo()
          else l.add(by, payload)
        } catch {
          // refused by guard, or nothing to undo: fine
        }
        const s = l.state
        const allowed = new Set<string>()
        if (s.current?.revealed) allowed.add(`ANS_SECRET ${s.current.clueId}`)
        if (s.final?.stage === 'reveal') allowed.add('ANS_SECRET final')
        for (const v of [board(l), player(l, 'p1'), player(l, 'p2'), player(l, 'p3')]) {
          const json = JSON.stringify(v)
          expect(json).not.toContain('NOTE_SECRET')
          expect(json).not.toContain('"token"')
          expect(JSON.stringify(v.board)).not.toContain('dailyDouble')
          for (const m of json.match(/ANS_SECRET \w+/g) ?? []) expect(allowed.has(m), `${m} leaked at game ${g} step ${step}`).toBe(true)
          if (v.current && !v.current.revealed) expect(v.current.correctOptionId).toBeNull()
          if (v.current && !v.current.revealed && v.current.choiceMode === 'all') expect(v.current.picks).toBeNull()
          for (const [id, r] of Object.entries(v.final?.revealed ?? {})) {
            if (r.wager !== undefined) expect(s.final!.revealed[id]!.wager).toBe(true)
            if (r.answer !== undefined) expect(s.final!.revealed[id]!.answer).toBe(true)
          }
        }
      }
    }
  })
})
```

`shared/src/protocol.test.ts`:
```ts
import { describe, expect, it } from 'vitest'
import { parseClientMsg } from './protocol'

describe('parseClientMsg', () => {
  it('accepts valid messages', () => {
    const r = parseClientMsg('{"type":"hello","v":1,"role":"player","room":"ABCD"}')
    expect(r).toEqual({ ok: true, msg: { type: 'hello', v: 1, role: 'player', room: 'ABCD' } })
    expect(parseClientMsg('{"type":"buzz","pressAt":1234.5,"uncertaintyMs":3,"seq":1}').ok).toBe(true)
    expect(parseClientMsg('{"type":"cmd","cmd":{"type":"open","clueId":"x"}}').ok).toBe(true)
  })
  it('accepts any protocol version so the server can answer with a version error', () => {
    expect(parseClientMsg('{"type":"hello","v":2,"role":"board"}').ok).toBe(true)
  })
  it('rejects bad JSON, unknown types, bad payloads and oversized input', () => {
    expect(parseClientMsg('nope')).toEqual({ ok: false, error: 'invalid-json' })
    expect(parseClientMsg('{"type":"warp"}').ok).toBe(false)
    expect(parseClientMsg('{"type":"cmd","cmd":{"type":"adjust","scorerId":"p1","delta":1.5}}').ok).toBe(false)
    expect(parseClientMsg('{"type":"wager","amount":-5}').ok).toBe(false)
    expect(parseClientMsg('"' + 'x'.repeat(70000) + '"')).toEqual({ ok: false, error: 'too-large' })
  })
})
```

- [ ] **Step 2: Run them to see them fail**

Run: `export PATH=/opt/homebrew/opt/node@22/bin:$PATH; npx vitest run shared/src/view.test.ts shared/src/protocol.test.ts`
Expected: FAIL, because `./view` and `./protocol` can't be resolved.

- [ ] **Step 3: Implement**

`shared/src/view.ts`:
```ts
import { choiceModeOf, findClue, orderOptions } from './game'
import { scores } from './scoring'
import { scorerOf, type BuzzEntry, type ClueRun, type FinalAnswer, type FinalRun, type Phase, type PickEntry, type State, type TimerState } from './state'
import type { ChoiceMode, Final, Game, Id, Kind, Option, Side, Team } from './types'

export type Role = 'host' | 'board' | 'player'

export interface GridClue {
  id: Id
  value: number
}
export interface Grid {
  title: string
  rounds: { id: Id; name: string; categories: { id: Id; name: string; clues: GridClue[] }[] }[]
  hasFinal: boolean
  timerSec: number
  teamMode: boolean
}
export interface PublicPlayer {
  id: Id
  name: string
  color: string
  teamId?: Id
  scorerId: Id
}
export interface CurrentView {
  clueId: Id
  value: number
  kind: Kind
  choiceMode: ChoiceMode | null
  dailyDouble: boolean
  ddPlayerId: Id | null
  ddWager: number | null
  ddConfirmed: boolean
  question: Side
  options: Option[] | null
  answer: Side | null
  correctOptionId: Id | null
  buzzOpen: boolean
  buzzLocked: boolean
  queue: BuzzEntry[]
  greyed: Id[]
  answered: Id[]
  picks: PickEntry[] | null
  myPick: Id | null
  judgments: Record<Id, boolean>
  answersClosed: boolean
  revealed: boolean
}
export interface FinalView {
  category: string
  stage: FinalRun['stage']
  eligible: Id[]
  wagered: Id[]
  answered: Id[]
  closed: boolean
  question: Side | null
  options: Option[] | null
  answer: Side | null
  correctOptionId: Id | null
  revealed: Record<Id, { answer?: FinalAnswer | null; wager?: number }>
  marks: Record<Id, boolean>
  myWager: number | null
  myAnswer: FinalAnswer | null
}
export interface PublicView {
  role: 'board' | 'player'
  me: { playerId: Id; scorerId: Id } | null
  phase: Phase
  board: Grid
  played: Id[]
  roundIndex: number
  players: PublicPlayer[]
  teams: Team[]
  scores: Record<Id, number>
  current: CurrentView | null
  final: FinalView | null
  timer: TimerState
}
export interface HostView {
  role: 'host'
  game: Game
  state: State
  scores: Record<Id, number>
}
export type View = HostView | PublicView

type Me = PublicView['me']

const pickKeys = <T,>(rec: Record<Id, T>, keep: (id: Id) => boolean): Record<Id, T> =>
  Object.fromEntries(Object.entries(rec).filter(([id]) => keep(id)))

function grid(game: Game): Grid {
  return {
    title: game.title,
    rounds: game.rounds.map((r) => ({
      id: r.id,
      name: r.name,
      categories: r.categories.map((c) => ({ id: c.id, name: c.name, clues: c.clues.map((x) => ({ id: x.id, value: x.value })) })),
    })),
    hasFinal: !!game.final,
    timerSec: game.settings.timerSec,
    teamMode: game.settings.teamMode,
  }
}

function currentView(game: Game, s: State, run: ClueRun, me: Me): CurrentView | null {
  const clue = findClue(game, run.clueId)?.clue
  if (!clue) return null
  const mode = clue.kind === 'choice' ? choiceModeOf(game, clue) : null
  const r = run.revealed
  const secret = !r && (mode === 'all' || (run.ddPlayerId !== null && clue.kind === 'choice'))
  const ddMine = !!me && run.ddPlayerId !== null && me.scorerId === scorerOf(game, s, run.ddPlayerId)
  return {
    clueId: clue.id,
    value: clue.value,
    kind: clue.kind,
    choiceMode: mode,
    dailyDouble: !!clue.dailyDouble,
    ddPlayerId: run.ddPlayerId,
    ddWager: run.ddConfirmed || ddMine ? run.ddWager : null,
    ddConfirmed: run.ddConfirmed,
    question: clue.question,
    options: run.optionsShown && clue.options ? orderOptions(clue.options, run.optionOrder) : null,
    answer: r ? clue.answer : null,
    correctOptionId: r ? (clue.correctOptionId ?? null) : null,
    buzzOpen: run.buzzOpen,
    buzzLocked: run.buzzLocked,
    queue: run.queue,
    greyed: run.greyed,
    answered: [...new Set(run.picks.map((p) => p.scorerId))],
    picks: secret ? null : run.picks,
    myPick: me ? (run.picks.find((p) => p.scorerId === me.scorerId)?.optionId ?? null) : null,
    judgments: secret ? {} : run.judgments,
    answersClosed: run.answersClosed,
    revealed: r,
  }
}

function finalView(final: Final, f: FinalRun, me: Me): FinalView {
  const asked = f.stage !== 'category'
  const revealing = f.stage === 'reveal'
  const revealed: FinalView['revealed'] = {}
  for (const [id, r] of Object.entries(f.revealed)) {
    const entry: FinalView['revealed'][Id] = {}
    if (r.answer) entry.answer = f.answers[id] ?? null
    if (r.wager) entry.wager = f.wagers[id] ?? 0
    revealed[id] = entry
  }
  return {
    category: final.category,
    stage: f.stage,
    eligible: f.eligible,
    wagered: Object.keys(f.wagers),
    answered: Object.keys(f.answers),
    closed: f.closed,
    question: asked ? final.question : null,
    options: asked ? (final.options ?? null) : null,
    answer: revealing ? final.answer : null,
    correctOptionId: revealing ? (final.correctOptionId ?? null) : null,
    revealed,
    marks: pickKeys(f.marks, (id) => !!f.revealed[id]?.answer),
    myWager: me ? (f.wagers[me.scorerId] ?? null) : null,
    myAnswer: me ? (f.answers[me.scorerId] ?? null) : null,
  }
}

/** The state as one role may see it. The host gets everything; the board and players get a redacted copy. */
export function viewFor(game: Game, s: State, role: Role, playerId?: Id): View {
  if (role === 'host') return { role, game, state: s, scores: scores(game, s) }
  const me: Me = role === 'player' && playerId ? { playerId, scorerId: scorerOf(game, s, playerId) } : null
  const f = s.final
  const scoreState: State = f ? { ...s, final: { ...f, marks: pickKeys(f.marks, (id) => !!f.revealed[id]?.wager) } } : s
  return {
    role,
    me,
    phase: s.phase,
    board: grid(game),
    played: s.played,
    roundIndex: s.roundIndex,
    players: s.players.map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      ...(p.teamId ? { teamId: p.teamId } : {}),
      scorerId: scorerOf(game, s, p.id),
    })),
    teams: s.teams,
    scores: scores(game, scoreState),
    current: s.current ? currentView(game, s, s.current, me) : null,
    final: f && game.final ? finalView(game.final, f, me) : null,
    timer: s.timer,
  }
}
```

`shared/src/protocol.ts`:
```ts
import { z } from 'zod'
import { EventPayloadSchema, IdSchema, type Id } from './types'
import type { Role, View } from './view'

export const PROTOCOL_VERSION = 1
const MAX_MESSAGE = 65536

export const ClientMsgSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('hello'),
    v: z.number().int(),
    role: z.enum(['host', 'board', 'player']),
    room: z.string().max(8).optional(),
    token: z.string().max(64).optional(),
  }),
  z.object({ type: z.literal('ping'), t0: z.number() }),
  z.object({ type: z.literal('join'), name: z.string().max(64), color: z.string().max(32) }),
  z.object({ type: z.literal('resume'), playerId: IdSchema }),
  z.object({ type: z.literal('buzz'), pressAt: z.number(), uncertaintyMs: z.number().min(0), seq: z.number().int() }),
  z.object({ type: z.literal('pick'), optionId: IdSchema, pressAt: z.number(), uncertaintyMs: z.number().min(0) }),
  z.object({ type: z.literal('wager'), amount: z.number().int().min(0) }),
  z.object({ type: z.literal('finalAnswer'), text: z.string().max(200).optional(), optionId: IdSchema.optional() }),
  z.object({
    type: z.literal('health'),
    rttMs: z.number().min(0),
    jitterMs: z.number().min(0),
    uncertaintyMs: z.number().min(0),
  }),
  z.object({ type: z.literal('cmd'), cmd: EventPayloadSchema }),
])
export type ClientMsg = z.infer<typeof ClientMsgSchema>

// ponytail: server → client messages come from our own server, so they are typed but not zod-checked
export type ServerMsg =
  | { type: 'welcome'; you: { role: Role; playerId?: Id; token?: string }; view: View }
  | { type: 'pong'; t0: number; ts: number }
  | { type: 'view'; seq: number; view: View }
  | { type: 'resumeOffer'; playerId: Id; name: string }
  | { type: 'error'; code: string; message: string }
  | { type: 'kicked' }

export function parseClientMsg(raw: string): { ok: true; msg: ClientMsg } | { ok: false; error: string } {
  if (raw.length > MAX_MESSAGE) return { ok: false, error: 'too-large' }
  let json: unknown
  try {
    json = JSON.parse(raw)
  } catch {
    return { ok: false, error: 'invalid-json' }
  }
  const r = ClientMsgSchema.safeParse(json)
  return r.success ? { ok: true, msg: r.data } : { ok: false, error: r.error.issues[0]?.message ?? 'invalid' }
}
```

- [ ] **Step 4: Run the whole suite and the type check**

Run: `export PATH=/opt/homebrew/opt/node@22/bin:$PATH; npm test && npm run typecheck`
Expected: all tests pass, and no type errors. If the property test fails, it names the game and step where the leak happened, so you can replay that seed.

- [ ] **Step 5: Commit**

```bash
git add shared/src/view.ts shared/src/protocol.ts shared/src/view.test.ts shared/src/protocol.test.ts
git commit -m "feat(shared): per-role view redaction and WebSocket protocol" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: CSV import/export and clue validation

**Files:**
- Create: `shared/src/csv.ts`, `shared/src/validate.ts`
- Test: `shared/src/csv.test.ts`, `shared/src/validate.test.ts`

**Interfaces:**
- Consumes: `newId` and the types `Round`, `Clue`, `Game`.
- Produces from `csv.ts`:
  - `parseCsv(text): string[][]` (RFC 4180)
  - `toCsv(rows: string[][]): string`
  - `csvToRound(text, name?): { round: Round | null; errors: string[] }`
  - `roundToCsv(round): string`
  - `CSV_HEADER`
- Produces from `validate.ts`:
  - `clueProblems(c: Pick<Clue, 'kind' | 'question' | 'options' | 'correctOptionId'>): string[]`
  - `gameProblems(game): { id: string; problems: string[] }[]` (the id is a clue id or `'final'`)
- **CSV format:** `category,value,type,question,answer,options,correct`.
  - `options` = `text|text|…`, in A–F order. A leading `A) `, `A: ` or `A. ` is stripped. `|` can't appear inside an option.
  - `correct` = a letter.
  - Option ids become `a`–`f`.
  - Categories keep the order they first appear in, and clues are sorted by value.

- [ ] **Step 1: Write the failing tests**

`shared/src/csv.test.ts`:
```ts
import { describe, expect, it } from 'vitest'
import { csvToRound, parseCsv, roundToCsv, toCsv } from './csv'
import { testGame } from './testing'
import type { Round } from './types'

describe('parseCsv / toCsv', () => {
  it('handles quotes, commas, newlines, CRLF and blank lines', () => {
    const text = 'a,"b, c","say ""hi""","line1\nline2"\r\n\r\nx,y,,z\n'
    expect(parseCsv(text)).toEqual([
      ['a', 'b, c', 'say "hi"', 'line1\nline2'],
      ['x', 'y', '', 'z'],
    ])
  })
  it('round-trips through toCsv', () => {
    const rows = [['plain', 'with,comma', 'with "quote"', 'multi\nline', '']]
    expect(parseCsv(toCsv(rows))).toEqual(rows)
  })
})

describe('csvToRound', () => {
  const csv = [
    'category,value,type,question,answer,options,correct',
    'Space,200,open,Red planet?,Mars,,',
    'Space,100,choice,How many planets?,8,A) 7|B) 8|C) 9,B',
    'Food,100,open,"Pizza cheese, usually?",Mozzarella,,',
  ].join('\n')

  it('groups by category in first-seen order and sorts by value', () => {
    const { round, errors } = csvToRound('﻿' + csv, 'Imported')
    expect(errors).toEqual([])
    expect(round!.name).toBe('Imported')
    expect(round!.categories.map((c) => c.name)).toEqual(['Space', 'Food'])
    expect(round!.categories[0]!.clues.map((c) => c.value)).toEqual([100, 200])
    const mc = round!.categories[0]!.clues[0]!
    expect(mc.kind).toBe('choice')
    expect(mc.options!.map((o) => [o.id, o.text])).toEqual([
      ['a', '7'],
      ['b', '8'],
      ['c', '9'],
    ])
    expect(mc.correctOptionId).toBe('b')
    expect(round!.categories[1]!.clues[0]!.question.text).toBe('Pizza cheese, usually?')
  })

  it('reports errors by line number', () => {
    const bad = [
      'category,value,type,question,answer,options,correct',
      ',100,open,Q,A,,',
      'Cat,abc,open,Q,A,,',
      'Cat,100,choice,Q,A,One|Two|Three,D',
      'Cat,100,quiz,Q,A,,',
      'Cat,100,choice,Q,A,Only,A',
      'Cat,100,open,,A,,',
    ].join('\n')
    expect(csvToRound(bad).errors).toEqual([
      'line 2: category is empty',
      'line 3: value "abc" is not a whole number',
      'line 4: correct letter D but only 3 options',
      'line 5: type must be open or choice',
      'line 6: choice needs 2–6 non-empty options',
      'line 7: question is empty',
    ])
    expect(csvToRound(bad).round).toBeNull()
  })

  it('rejects a wrong header and empty files', () => {
    expect(csvToRound('a,b,c\n1,2,3').errors[0]).toMatch(/^line 1: header must be category,value,type/)
    expect(csvToRound('').errors).toEqual(['empty file'])
  })
})

describe('roundToCsv', () => {
  const norm = (r: Round) =>
    r.categories.map((c) => ({
      name: c.name,
      clues: c.clues.map((x) => ({
        value: x.value,
        kind: x.kind,
        q: x.question.text,
        a: x.answer.text,
        options: x.options?.map((o) => o.text) ?? [],
        correct: x.correctOptionId ?? null,
      })),
    }))

  it('round-trips through csvToRound', () => {
    const round = testGame().rounds[0]!
    const back = csvToRound(roundToCsv(round), round.name)
    expect(back.errors).toEqual([])
    expect(norm(back.round!)).toEqual(norm(round))
  })
})
```

`shared/src/validate.test.ts`:
```ts
import { describe, expect, it } from 'vitest'
import { testGame } from './testing'
import type { Option } from './types'
import { clueProblems, gameProblems } from './validate'

const mc = (options: Option[], correctOptionId?: string) => ({
  kind: 'choice' as const,
  question: { text: 'Q' },
  options,
  correctOptionId,
})
const opts = (n: number) => Array.from({ length: n }, (_, i) => ({ id: 'abcdefg'[i]!, text: `opt ${i}` }))

describe('clueProblems', () => {
  it('accepts valid open and MC clues', () => {
    expect(clueProblems({ kind: 'open', question: { text: 'Q' } })).toEqual([])
    expect(clueProblems(mc(opts(2), 'a'))).toEqual([])
    expect(clueProblems(mc(opts(6), 'f'))).toEqual([])
  })
  it('flags every rule', () => {
    expect(clueProblems({ kind: 'open', question: { text: '  ' } })).toEqual(['Question is empty'])
    expect(clueProblems(mc(opts(1), 'a'))).toEqual(['Needs at least 2 options'])
    expect(clueProblems(mc(opts(7), 'a'))).toEqual(['At most 6 options'])
    expect(clueProblems(mc([...opts(2), { id: 'x', text: ' ' }], 'a'))).toEqual(['An option is empty'])
    expect(clueProblems(mc(opts(3)))).toEqual(['Mark the correct option'])
    expect(clueProblems(mc([{ id: 'a', text: '1' }, { id: 'a', text: '2' }], 'a'))).toEqual(['Option ids must be unique'])
  })
  it('an option with only an image is not empty', () => {
    expect(clueProblems(mc([{ id: 'a', text: '', image: 'images/x.webp' }, { id: 'b', text: 'B' }], 'a'))).toEqual([])
  })
})

describe('gameProblems', () => {
  it('is empty for a valid game and names broken clues and the final', () => {
    const g = testGame()
    expect(gameProblems(g)).toEqual([])
    g.rounds[0]!.categories[0]!.clues[1]!.correctOptionId = undefined
    g.final!.question.text = ''
    expect(gameProblems(g)).toEqual([
      { id: 'all200', problems: ['Mark the correct option'] },
      { id: 'final', problems: ['Question is empty'] },
    ])
  })
})
```

- [ ] **Step 2: Run them to see them fail**

Run: `export PATH=/opt/homebrew/opt/node@22/bin:$PATH; npx vitest run shared/src/csv.test.ts shared/src/validate.test.ts`
Expected: FAIL, because `./csv` and `./validate` can't be resolved.

- [ ] **Step 3: Implement**

`shared/src/csv.ts`:
```ts
import { newId } from './ids'
import type { Clue, Round } from './types'

export const CSV_HEADER = ['category', 'value', 'type', 'question', 'answer', 'options', 'correct'] as const
const LETTERS = 'ABCDEF'

/** RFC 4180 parser. Blank lines are dropped. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (quoted) {
      if (c !== '"') field += c
      else if (text[i + 1] === '"') {
        field += '"'
        i++
      } else quoted = false
    } else if (c === '"' && field === '') quoted = true
    else if (c === ',') {
      row.push(field)
      field = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else field += c
  }
  if (field !== '' || row.length) {
    row.push(field)
    rows.push(row)
  }
  return rows.filter((r) => !(r.length === 1 && r[0] === ''))
}

const quote = (f: string) => (/[",\r\n]/.test(f) ? `"${f.replace(/"/g, '""')}"` : f)

export function toCsv(rows: string[][]): string {
  return rows.map((r) => r.map(quote).join(',')).join('\r\n') + '\r\n'
}

export function csvToRound(text: string, name = 'Imported'): { round: Round | null; errors: string[] } {
  const rows = parseCsv(text.replace(/^﻿/, ''))
  if (!rows.length) return { round: null, errors: ['empty file'] }
  const head = rows[0]!.map((h) => h.trim().toLowerCase())
  if (CSV_HEADER.some((h, i) => head[i] !== h))
    return { round: null, errors: [`line 1: header must be ${CSV_HEADER.join(',')}`] }

  const cats = new Map<string, Clue[]>()
  const errors: string[] = []
  rows.slice(1).forEach((r, i) => {
    const line = i + 2
    const fail = (msg: string) => void errors.push(`line ${line}: ${msg}`)
    const [category = '', value = '', type = '', question = '', answer = '', options = '', correct = ''] = r.map((f) => f.trim())
    if (!category) return fail('category is empty')
    const v = Number(value)
    if (value === '' || !Number.isInteger(v) || v < 0) return fail(`value "${value}" is not a whole number`)
    if (type !== 'open' && type !== 'choice') return fail('type must be open or choice')
    if (!question) return fail('question is empty')
    const clue: Clue = { id: newId(), value: v, kind: type, question: { text: question }, answer: { text: answer } }
    if (type === 'choice') {
      const texts = options.split('|').map((o) => o.trim().replace(/^[A-F][).:]\s+/, ''))
      if (texts.length < 2 || texts.length > 6 || texts.some((t) => !t)) return fail('choice needs 2–6 non-empty options')
      const ci = correct.length === 1 ? LETTERS.indexOf(correct.toUpperCase()) : -1
      if (ci < 0 || ci >= texts.length) return fail(`correct letter ${correct || '(empty)'} but only ${texts.length} options`)
      clue.options = texts.map((t, k) => ({ id: LETTERS[k]!.toLowerCase(), text: t }))
      clue.correctOptionId = clue.options[ci]!.id
    }
    const list = cats.get(category) ?? []
    list.push(clue)
    cats.set(category, list)
  })
  if (errors.length) return { round: null, errors }
  return {
    round: {
      id: newId(),
      name,
      categories: [...cats].map(([n, clues]) => ({ id: newId(), name: n, clues: clues.sort((a, b) => a.value - b.value) })),
    },
    errors: [],
  }
}

export function roundToCsv(round: Round): string {
  const rows: string[][] = [[...CSV_HEADER]]
  for (const c of round.categories)
    for (const x of c.clues) {
      const ci = x.options?.findIndex((o) => o.id === x.correctOptionId) ?? -1
      rows.push([
        c.name,
        String(x.value),
        x.kind,
        x.question.text,
        x.answer.text,
        x.options?.map((o) => o.text).join('|') ?? '',
        ci >= 0 ? LETTERS[ci]! : '',
      ])
    }
  return toCsv(rows)
}
```

`shared/src/validate.ts`:
```ts
import type { Clue, Game } from './types'

type Checkable = Pick<Clue, 'kind' | 'question' | 'options' | 'correctOptionId'>

/** Editor validation (spec §8). An empty list means the clue is playable. */
export function clueProblems(c: Checkable): string[] {
  const p: string[] = []
  if (!c.question.text.trim()) p.push('Question is empty')
  if (c.kind !== 'choice') return p
  const o = c.options ?? []
  if (o.length < 2) p.push('Needs at least 2 options')
  if (o.length > 6) p.push('At most 6 options')
  if (o.some((x) => !x.text.trim() && !x.image)) p.push('An option is empty')
  if (new Set(o.map((x) => x.id)).size !== o.length) p.push('Option ids must be unique')
  else if (!o.some((x) => x.id === c.correctOptionId)) p.push('Mark the correct option')
  return p
}

export function gameProblems(game: Game): { id: string; problems: string[] }[] {
  const out: { id: string; problems: string[] }[] = []
  for (const r of game.rounds)
    for (const cat of r.categories)
      for (const clue of cat.clues) {
        const problems = clueProblems(clue)
        if (problems.length) out.push({ id: clue.id, problems })
      }
  if (game.final) {
    const problems = clueProblems(game.final)
    if (problems.length) out.push({ id: 'final', problems })
  }
  return out
}
```

- [ ] **Step 4: Run the whole suite and the type check**

Run: `export PATH=/opt/homebrew/opt/node@22/bin:$PATH; npm test && npm run typecheck`
Expected: all tests pass, and no type errors.

- [ ] **Step 5: Commit**

```bash
git add shared/src/csv.ts shared/src/validate.ts shared/src/csv.test.ts shared/src/validate.test.ts
git commit -m "feat(shared): CSV import/export and clue validation" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Sample game and public exports

**Files:**
- Create: `shared/src/sample.ts`, `shared/src/index.ts`
- Test: `shared/src/sample.test.ts`

**Interfaces:**
- Consumes: `DEFAULT_SETTINGS`, `GameSchema`, `gameProblems`, `Log`.
- Produces: `sampleGame(): { game: Game; images: Record<string, string> }`. The keys of `images` are filenames, referenced from the game as `images/<filename>`, and the values are SVG source. The M2 server writes them to `data/games/sample/images/`.
- Produces `shared/src/index.ts`, which re-exports every module except `testing.ts`.

- [ ] **Step 1: Write the failing test**

`shared/src/sample.test.ts`:
```ts
import { describe, expect, it } from 'vitest'
import { sampleGame } from './sample'
import { Log } from './testing'
import { GameSchema } from './types'
import { gameProblems } from './validate'

const { game, images } = sampleGame()
const clues = game.rounds.flatMap((r) => r.categories.flatMap((c) => c.clues))

describe('sampleGame', () => {
  it('is a valid game with no editor problems', () => {
    expect(GameSchema.parse(game)).toEqual(game)
    expect(gameProblems(game)).toEqual([])
  })
  it('is 5 × 5 with a final, values 100–500', () => {
    expect(game.rounds).toHaveLength(1)
    expect(game.rounds[0]!.categories).toHaveLength(5)
    for (const c of game.rounds[0]!.categories) expect(c.clues.map((x) => x.value)).toEqual([100, 200, 300, 400, 500])
    expect(game.final).toBeDefined()
  })
  it('mixes open and both MC modes, with one Daily Double and a shuffled clue', () => {
    expect(clues.filter((c) => c.kind === 'open').length).toBeGreaterThanOrEqual(10)
    expect(clues.some((c) => c.kind === 'choice' && c.choiceMode === 'all')).toBe(true)
    expect(clues.some((c) => c.kind === 'choice' && c.choiceMode === 'buzz')).toBe(true)
    expect(clues.filter((c) => c.dailyDouble)).toHaveLength(1)
    expect(clues.some((c) => c.shuffle)).toBe(true)
  })
  it('every referenced image exists and is an SVG', () => {
    const refs = clues.flatMap((c) => [c.question.image, c.answer.image]).filter((x): x is string => !!x)
    expect(refs.length).toBeGreaterThanOrEqual(3)
    for (const ref of refs) {
      const name = ref.replace(/^images\//, '')
      expect(images[name], ref).toBeDefined()
      expect(images[name]!.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true)
    }
  })
  it('is playable end to end', () => {
    const l = new Log(game).join('Anna', 'Ben').host({ type: 'gameStart' })
    const dd = clues.find((c) => c.dailyDouble)!
    l.host({ type: 'open', clueId: dd.id, ddPlayerId: 'p1' }).add('p1', { type: 'ddWager', playerId: 'p1', amount: 500 })
    l.host({ type: 'ddConfirm' }).host({ type: 'correct', playerId: 'p1' }).host({ type: 'close' })
    l.host({ type: 'finalStart' })
    expect(l.state.final!.eligible).toEqual(['p1'])
  })
})
```

- [ ] **Step 2: Run it to see it fail**

Run: `export PATH=/opt/homebrew/opt/node@22/bin:$PATH; npx vitest run shared/src/sample.test.ts`
Expected: FAIL, because `./sample` can't be resolved.

- [ ] **Step 3: Implement**

`shared/src/sample.ts`:
```ts
import { DEFAULT_SETTINGS, type ChoiceMode, type Clue, type Game } from './types'

const open = (id: string, value: number, q: string, a: string, extra: Partial<Clue> = {}): Clue => ({
  id,
  value,
  kind: 'open',
  question: { text: q },
  answer: { text: a },
  ...extra,
})

const mc = (id: string, value: number, mode: ChoiceMode, q: string, opts: string[], correct: number, extra: Partial<Clue> = {}): Clue => {
  const options = opts.map((text, i) => ({ id: 'abcdef'[i]!, text }))
  return {
    id,
    value,
    kind: 'choice',
    choiceMode: mode,
    question: { text: q },
    answer: { text: opts[correct]! },
    options,
    correctOptionId: options[correct]!.id,
    ...extra,
  }
}

function hex(cx: number, cy: number, r: number): string {
  return Array.from({ length: 6 }, (_, k) => {
    const a = (Math.PI / 180) * (60 * k - 30)
    return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`
  }).join(' ')
}

const SVG = 'xmlns="http://www.w3.org/2000/svg"'
const IMAGES: Record<string, string> = {
  'planet.svg':
    `<svg ${SVG} viewBox="0 0 400 300"><rect width="400" height="300" fill="#0b1026"/>` +
    `<g transform="rotate(-15 200 150)"><ellipse cx="200" cy="150" rx="170" ry="40" fill="none" stroke="#e8c98a" stroke-width="14"/>` +
    `<circle cx="200" cy="150" r="80" fill="#d9a65b"/>` +
    `<path d="M127 125h146M122 150h156M128 175h144" stroke="#b9853f" stroke-width="10" stroke-linecap="round"/>` +
    `<path d="M30 150A170 40 0 0 0 370 150" fill="none" stroke="#e8c98a" stroke-width="14"/></g></svg>`,
  'honeycomb.svg':
    `<svg ${SVG} viewBox="0 0 400 300"><rect width="400" height="300" fill="#2a1a05"/>` +
    [[200, 150], [96, 150], [304, 150], [148, 60], [252, 60], [148, 240], [252, 240]]
      .map(([x, y]) => `<polygon points="${hex(x!, y!, 58)}" fill="#f4b41a" stroke="#8a5a00" stroke-width="6"/>`)
      .join('') +
    `</svg>`,
  'flag-red-disc.svg': `<svg ${SVG} viewBox="0 0 900 600"><rect width="900" height="600" fill="#ffffff"/><circle cx="450" cy="300" r="180" fill="#bc002d"/></svg>`,
}

/** A ready-to-play 5 × 5 game plus a final, mixing open and MC clues (both modes), with generated SVG images. */
export function sampleGame(): { game: Game; images: Record<string, string> } {
  const game: Game = {
    id: 'sample',
    version: 1,
    title: 'Sample Quiz',
    settings: { ...DEFAULT_SETTINGS },
    rounds: [
      {
        id: 'r1',
        name: 'Round 1',
        categories: [
          {
            id: 'space',
            name: 'Space',
            clues: [
              open('space-100', 100, 'This planet is known as the Red Planet.', 'Mars'),
              mc('space-200', 200, 'all', 'How many planets are in our Solar System?', ['7', '8', '9', '10'], 1),
              open('space-300', 300, 'Name this ringed planet, sixth from the Sun.', 'Saturn', { question: { text: 'Name this ringed planet, sixth from the Sun.', image: 'images/planet.svg' } }),
              mc('space-400', 400, 'buzz', 'What is the closest star to Earth?', ['Proxima Centauri', 'The Sun', 'Sirius', 'Polaris'], 1),
              open('space-500', 500, 'This probe became the first human-made object to reach interstellar space, in 2012.', 'Voyager 1', { hostNote: 'Launched in 1977.' }),
            ],
          },
          {
            id: 'animals',
            name: 'Animals',
            clues: [
              open('animals-100', 100, 'The largest land animal alive today.', 'African elephant'),
              mc('animals-200', 200, 'all', 'How many legs does a spider have?', ['6', '8', '10', '12'], 1),
              open('animals-300', 300, 'This small bird can fly backwards.', 'Hummingbird', { dailyDouble: true }),
              mc('animals-400', 400, 'buzz', 'Which of these mammals can truly fly?', ['Flying squirrel', 'Bat', 'Sugar glider', 'Colugo'], 1),
              open('animals-500', 500, 'Bees build their honeycomb cells in this six-sided shape.', 'Hexagon', { question: { text: 'Bees build their honeycomb cells in this six-sided shape.', image: 'images/honeycomb.svg' } }),
            ],
          },
          {
            id: 'food',
            name: 'Food & Drink',
            clues: [
              open('food-100', 100, 'Botanically a berry, this long yellow fruit grows in bunches.', 'Banana'),
              mc('food-200', 200, 'all', 'Guacamole is made mainly from which fruit?', ['Avocado', 'Lime', 'Tomato', 'Pepper'], 0),
              open('food-300', 300, 'This Italian cheese tops a classic Margherita pizza.', 'Mozzarella'),
              mc('food-400', 400, 'buzz', 'Which nut is the main ingredient of marzipan?', ['Almond', 'Cashew', 'Hazelnut', 'Walnut'], 0),
              open('food-500', 500, 'Taken from the stigmas of a crocus, it is the most expensive spice by weight.', 'Saffron', { hostNote: 'Crocus sativus.' }),
            ],
          },
          {
            id: 'geo',
            name: 'Geography',
            clues: [
              open('geo-100', 100, 'Which country has this flag?', 'Japan', { question: { text: 'Which country has this flag?', image: 'images/flag-red-disc.svg' } }),
              mc('geo-200', 200, 'all', 'What is the capital of Australia?', ['Sydney', 'Melbourne', 'Canberra', 'Perth'], 2),
              open('geo-300', 300, 'The longest river in South America.', 'Amazon'),
              mc('geo-400', 400, 'buzz', 'Which is the largest ocean?', ['Atlantic', 'Indian', 'Arctic', 'Pacific'], 3),
              open('geo-500', 500, 'The smallest country in the world by area.', 'Vatican City', { hostNote: 'About 0.44 km².' }),
            ],
          },
          {
            id: 'science',
            name: 'Science',
            clues: [
              open('science-100', 100, 'H2O is the chemical formula for this.', 'Water'),
              mc('science-200', 200, 'all', 'Which gas do plants take from the air for photosynthesis?', ['Oxygen', 'Carbon dioxide', 'Nitrogen', 'Hydrogen'], 1),
              open('science-300', 300, 'This force keeps the planets in orbit around the Sun.', 'Gravity'),
              mc('science-400', 400, 'buzz', 'Which of these is a noble gas?', ['Oxygen', 'Neon', 'Nitrogen', 'Chlorine', 'Hydrogen', 'Fluorine'], 1, { shuffle: true }),
              open('science-500', 500, 'This scientist set out the three laws of motion.', 'Isaac Newton'),
            ],
          },
        ],
      },
    ],
    final: {
      category: 'Inventions',
      kind: 'open',
      question: { text: 'In 1876 he was granted a U.S. patent for the telephone.' },
      answer: { text: 'Alexander Graham Bell' },
    },
  }
  return { game, images: { ...IMAGES } }
}
```

`shared/src/index.ts`:
```ts
export * from './types'
export * from './ids'
export * from './wifi'
export * from './game'
export * from './state'
export * from './scoring'
export * from './guard'
export * from './reducer'
export * from './undo'
export * from './view'
export * from './protocol'
export * from './csv'
export * from './validate'
export * from './sample'
```

- [ ] **Step 4: Run the whole suite and the type check**

Run: `export PATH=/opt/homebrew/opt/node@22/bin:$PATH; npm test && npm run typecheck`
Expected: every test file passes (wifi, types, scoring, reducer, undo, roster, view, protocol, csv, validate, sample), and no type errors.

- [ ] **Step 5: Commit**

```bash
git add shared/src/sample.ts shared/src/index.ts shared/src/sample.test.ts
git commit -m "feat(shared): sample game and public exports (M1 complete)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## M1 done when

- `npm test` passes, covering every test file listed in Task 8 Step 4, and `npm run typecheck` is clean.
- `git log --oneline` shows the 8 task commits after the spec commit.
- M1 has no UI, so there's nothing to screenshot (spec §13 asks for one per milestone). The milestone report instead shows the test summary output.

## Not in M1 (later plans)

- Buzz-press plausibility, the grace-window timer, the clock sync estimator and the simulation tests belong to M3. `shared/src/buzz.ts` and `clock.ts` are created there.
- `contrast.ts` belongs to M4.
- The server, its storage and the zip format belong to M2 and M6.
