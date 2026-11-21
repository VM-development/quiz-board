# M6 Editor, Images, Library and Import/Export Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The host can build and edit games on the Mac (clues, MC options, images, Daily Doubles, rounds, the final, game settings), keep several games in a library, reset the board and scores, and move games in and out as `.quizboard.zip` and CSV. A Playwright test builds a game with images and MC clues, plays a clue, and round-trips it through export → delete → import.

**Architecture:** Edits are pure functions over `Game` in `shared/src/edit.ts`, so the editor UI only calls them and autosaves. The server gets a small authenticated HTTP API (`server/src/api.ts`) for things that don't fit the WebSocket: saving a game, uploading images, zip export/import, library operations and session reset. The hub swaps games and sessions in place, carrying players and the room code over so phones stay joined. Zip packing uses `fflate` (listed in the spec's stack).

**Tech Stack:** TypeScript, React 18, Vite, `node:http` + `ws`, zod, `fflate`, Vitest, Playwright (installed Chrome).

## Global Constraints

- Spec: `docs/superpowers/specs/2026-11-21-quiz-board-design.md` — §7 (Images, Library, Import/export, Scoring), §8 (Editor), §11.1–§11.4.
- Node 22 (`export PATH="/opt/homebrew/opt/node@22/bin:$PATH"`; the shell default is Node 18). Playwright uses the installed Chrome (`channel: 'chrome'`); never `npx playwright install`.
- One new runtime dependency only: `fflate` (server). No others.
- No Jeopardy name, logo, fonts or music. No Apple logos or icons. No emojis in files.
- Glass rules (unchanged from M5): text only on `<Glass>` surfaces; never `opacity`, `filter` or `mask` on a glass element or any ancestor; state changes via `--glass-surface`, `--a`, `--player`/`tint`; contrast ≥ 4.5:1 per the proof in `shared/src/theme.test.ts`; one `GlassShell` per page; `prefers-reduced-motion` respected.
- Image rules (§7): downscale in the browser so the long edge is ≤ 1920 px, WebP quality 0.85; SVG is uploaded unchanged; stored as `images/<sha256-12>.<ext>`; game JSON references images as `images/<file>`.
- Editing lock: the active game can be edited only while the session phase is `lobby`. Once a game has started, the editor is read-only until "Reset board and scores".
- Opening another game (library) is allowed only in phase `lobby` or `podium`.
- API auth: every `/api/*` request must come from loopback, or carry header `X-Host-Pin` that passes the existing `pinCheck` lockout; every non-GET request must also pass `allowedUpgrade(host, origin)` (same-origin check, `server/src/origin.ts`).
- Each web area owns its CSS file (`editor/editor.css`, `host/library.css`); no new rules in `app.css`.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

### API contract (shared by Tasks 2, 4, 5, 6)

All bodies JSON unless noted. Errors: `{ error: string, issues?: string[] }` with the status shown.

| Method + path | Body | Response |
|---|---|---|
| `GET /api/games` | — | `{ games: GameSummary[], activeId: Id }` |
| `POST /api/games` | `{ title?: string, from?: Id }` | `{ id }` — blank game, or a duplicate of `from` (new ids for game; images copied) |
| `GET /api/games/:id` | — | `Game` |
| `PUT /api/games/:id` | `Game` (its `id` must equal `:id`) | `{ ok: true }`; 400 `invalid` with zod issues; 409 `locked` if it is the active game and phase ≠ `lobby` |
| `DELETE /api/games/:id` | — | `{ ok: true }` (moved to `data/trash/<id>-<ts>/`); 409 `active` |
| `POST /api/games/:id/images` | raw bytes; `Content-Type` one of `image/webp`, `image/png`, `image/jpeg`, `image/gif`, `image/svg+xml`; ≤ 10 MB | `{ path: 'images/<sha12>.<ext>' }`; 415 `type`; 413 `too-large` |
| `GET /api/games/:id/export` | — | zip bytes, `Content-Type: application/zip`, `Content-Disposition: attachment; filename="<title>.quizboard.zip"` (title sanitised to `[A-Za-z0-9 _-]`) |
| `POST /api/import` | raw zip bytes, ≤ 100 MB | `{ id }`; 400 `invalid` with issues |
| `POST /api/games/:id/open` | — | `{ ok: true }`; 409 `phase` |
| `POST /api/session/reset` | — | `{ ok: true }` |

```ts
// shared/src/api.ts
export interface GameSummary { id: Id; title: string; rounds: number; clues: number; problems: number; hasFinal: boolean; active: boolean }
```

---

## File Structure

| File | Task | Responsibility |
|---|---|---|
| `shared/src/edit.ts`, `edit.test.ts` | 1 | pure editing operations, value ladder, navigation order |
| `shared/src/csv.ts`, `csv.test.ts` | 1 | real line numbers, `\|` escaping, header-only error |
| `shared/src/api.ts` | 2 | `GameSummary`, API request schemas |
| `shared/src/game.ts` | 2 | `referencedImages(game)` |
| `server/src/zip.ts`, `zip.test.ts` | 2 | export/import with fflate, safety checks |
| `server/src/api.ts`, `api.test.ts` | 2 | HTTP API: auth, origin, body limits, routes |
| `server/src/store.ts` | 2 | summaries, duplicate, trash, `startSession` (archive + seed) |
| `server/src/hub.ts`, `http.ts`, `main.ts` | 2 | `setGame`, `openGame`, `resetSession`, API wiring |
| `web/src/net/api.ts` | 2 | typed fetch client for the API |
| `web/src/editor/Editor.tsx`, `EditorGrid.tsx`, `StructureBar.tsx`, `GameSettingsForm.tsx`, `useAutosave.ts`, `editor.css` | 3 | editor shell, grid, structure, ladder, settings, CSV, autosave |
| `web/src/editor/ClueEditor.tsx`, `OptionsEditor.tsx`, `FinalEditor.tsx`, `ImageField.tsx`, `image.ts`, `Preview.tsx` | 4 | clue side panel, MC options, images, final, preview, navigation |
| `web/src/host/library/Library.tsx`, `library.css`, `web/src/host/HostPage.tsx` | 5 | library, zip import/export, reset, host tabs, start warning |
| `e2e/editor.spec.ts`, `e2e/playwright.config.ts`, `e2e/game.spec.ts` | 6 | build-play-roundtrip test |

## Execution Order (parallel waves)

| Wave | Tasks (parallel) | Needs |
|---|---|---|
| 1 | Task 1 (shared edits + CSV) ‖ Task 2 (server API, zip, hub, web client) | — |
| 1→2 | Controller: merge, add stubs `web/src/editor/Editor.tsx` (exports `Editor`), `web/src/editor/ClueEditor.tsx` (exports `ClueEditor`, `FinalEditor`) with the props below, an empty `web/src/editor/editor.css`, and `npm install` | 1, 2 |
| 2 | Task 3 (editor shell) ‖ Task 4 (clue panel) ‖ Task 5 (library + host tabs) | stubs |
| 3 | Task 6 (end to end) | all |
| 4 | Task 7 (controller: visual check, final review) | all |

---

### Task 1: Pure editing operations and CSV fixes

**Files:**
- Create: `shared/src/edit.ts`, `shared/src/edit.test.ts`
- Modify: `shared/src/csv.ts`, `shared/src/csv.test.ts`, `shared/src/index.ts` (`export * from './edit'`)

**Interfaces:**
- Consumes: `Game`, `Round`, `Category`, `Clue`, `Option`, `Final`, `Kind`, `Settings`, `DEFAULT_SETTINGS` (types.ts), `newId` (ids.ts).
- Produces (exact; Tasks 3 and 4 call these):

```ts
export const OPTION_IDS = ['a', 'b', 'c', 'd', 'e', 'f'] as const
export function blankClue(value: number, kind?: Kind): Clue
export function blankRound(name: string, cats: number, rows: number, start: number, step: number): Round
export function blankGame(title: string): Game
export function blankFinal(): Final
export function addRound(game: Game): Game
export function removeRound(game: Game, ri: number): Game
export function renameRound(game: Game, ri: number, name: string): Game
export function addCategory(game: Game, ri: number): Game
export function removeCategory(game: Game, ri: number, ci: number): Game
export function renameCategory(game: Game, ri: number, ci: number, name: string): Game
export function addRow(game: Game, ri: number): Game
export function removeRow(game: Game, ri: number): Game
export function applyLadder(game: Game, ri: number, start: number, step: number): Game
export function updateClue(game: Game, clueId: string, patch: Partial<Omit<Clue, 'id'>>): Game
export function setKind(game: Game, clueId: string, kind: Kind): Game
export function addOption(c: Clue | Final): Clue | Final
export function removeOption(c: Clue | Final, optionId: string): Clue | Final
export function moveOption(c: Clue | Final, optionId: string, dir: -1 | 1): Clue | Final
export function setFinal(game: Game, final: Final | undefined): Game
export function updateSettings(game: Game, patch: Partial<Settings>): Game
export function addCsvRound(game: Game, round: Round): Game
export function clueOrder(game: Game): string[]
export function neighbour(game: Game, clueId: string, dir: -1 | 1): string | null
```

Rules (one test each):
- Every function returns a new `Game` (input untouched — test with `Object.freeze` deep-frozen input via `structuredClone` then freeze, or compare a JSON snapshot before/after).
- `blankGame(title)`: new id, `version: 1`, one round "Round 1", 5 × 5, values 100…500, `settings: DEFAULT_SETTINGS`, no final.
- `addRound`: same categories count and rows as the last round, values double the last round's values row by row (spec: "each new round defaults to double the previous one"), name `Round <n>`, fresh ids, category names `Category 1..n`.
- `removeRound`/`removeCategory`/`removeRow`: never go below one round / one category / one row (return the game unchanged).
- `addCategory`: rows = the round's row count; values copied from the first category's values (or the ladder 100,200,… if none).
- `addRow`: appends one clue to every category; value = last + (last − second-last), or last + 100 with one row.
- `applyLadder(start, step)`: row r gets `start + r × step` in every category of that round.
- `setKind(…, 'choice')`: if no options, four empty options `a`–`d` with `correctOptionId: 'a'`; keeps existing options. `setKind(…, 'open')`: removes `options`, `correctOptionId`, `choiceMode`, `shuffle`.
- `addOption`: max 6; id = first unused of `OPTION_IDS`; text `''`. `removeOption`: min 2; if the correct option is removed, the first remaining becomes correct. `moveOption`: swaps with the neighbour; no-op at the ends.
- `clueOrder`: round by round, category by category, top to bottom ("Previous/Next move down a category and then on to the next one"). `neighbour` returns the previous/next id in that order or null at the ends.
- `addCsvRound`: appends the round with the CSV import's name.

Implementation outline (complete; keep it this small):

```ts
import { newId } from './ids'
import { DEFAULT_SETTINGS, type Clue, type Final, type Game, type Kind, type Round, type Settings } from './types'

export const OPTION_IDS = ['a', 'b', 'c', 'd', 'e', 'f'] as const
const edit = (g: Game, f: (d: Game) => void): Game => {
  const d = structuredClone(g)
  f(d)
  return d
}
const clueIn = (g: Game, id: string) => {
  for (const r of g.rounds) for (const c of r.categories) for (const x of c.clues) if (x.id === id) return x
  return null
}

export const blankClue = (value: number, kind: Kind = 'open'): Clue => ({ id: newId(), value, kind, question: { text: '' }, answer: { text: '' } })
export const blankRound = (name: string, cats: number, rows: number, start: number, step: number): Round => ({
  id: newId(),
  name,
  categories: Array.from({ length: cats }, (_, i) => ({
    id: newId(),
    name: `Category ${i + 1}`,
    clues: Array.from({ length: rows }, (_, r) => blankClue(start + r * step)),
  })),
})
export const blankGame = (title: string): Game => ({ id: newId(), version: 1, title, rounds: [blankRound('Round 1', 5, 5, 100, 100)], settings: { ...DEFAULT_SETTINGS } })
export const blankFinal = (): Final => ({ category: '', kind: 'open', question: { text: '' }, answer: { text: '' } })
// every other function: `edit(g, (d) => { …mutate d… })`, or for options `structuredClone(c)` then mutate, implementing the rules above
```

- [ ] **Step 1:** Write `edit.test.ts` with one test per rule above; run `npx vitest run shared/src/edit.test.ts` — fails (module missing).
- [ ] **Step 2:** Implement `edit.ts`; run the tests — pass.
- [ ] **Step 3: CSV fixes (TDD), `shared/src/csv.ts`:**
  - Real line numbers: `parseCsv` gains a sibling `parseCsvRows(text): { cells: string[]; line: number }[]` (line of the row's first character, counting newlines inside quoted fields); `csvToRound` reports `line N` from it. Test: a quoted multi-line question in row 2 makes an error in row 3 report the right physical line.
  - Options keep `|`: export escapes `|` inside option text as `\|` (and `\` as `\\`); import splits on unescaped `|` and unescapes. Test: round trip of an option text `A|B` and `C\D`.
  - Header only: returns `{ round: null, errors: ['no clues: add rows under the header'] }`.
- [ ] **Step 4:** `npx vitest run && npm run typecheck` — green.
- [ ] **Step 5: Commit** `feat(shared): pure editing operations, value ladder, clue navigation; CSV line numbers, pipe escaping, header-only error`

---

### Task 2: Server API, zip, library and session swaps

**Files:**
- Create: `shared/src/api.ts`, `server/src/zip.ts`, `server/src/zip.test.ts`, `server/src/api.ts`, `server/src/api.test.ts`, `web/src/net/api.ts`
- Modify: `shared/src/game.ts` (`referencedImages`), `shared/src/index.ts` (`export * from './api'`), `server/src/store.ts`, `server/src/hub.ts`, `server/src/http.ts`, `server/src/main.ts`, `server/package.json` (`fflate`)

**Interfaces:**
- Produces:

```ts
// shared/src/game.ts
/** Every `images/<file>` the game references (question/answer sides, options, final), unique, in order. */
export function referencedImages(game: Game): string[]

// server/src/zip.ts
export function exportZip(game: Game, readImage: (name: string) => Uint8Array): Uint8Array
export function importZip(bytes: Uint8Array, takenIds: Set<string>): { game: Game; images: Record<string, Uint8Array> } // throws ZipError(message)
export class ZipError extends Error {}

// server/src/store.ts additions
summaries(activeId: Id): GameSummary[]
duplicateGame(from: Id, title?: string): Id
trashGame(id: Id): void
readImage(gameId: Id, name: string): Uint8Array
/** Archive any existing session.json/events.jsonl (events-<ts>.jsonl) and start a new session with the given room code and seed events. */
startSession(gameId: Id, roomCode: string, seed: EventPayload[]): { session: SessionFile; events: Event[] }

// server/src/hub.ts additions
setGame(game: Game): 'locked' | null              // active game only; saves, re-reduces, re-syncs timers, broadcasts
openGame(id: Id): 'phase' | null                  // lobby|podium only; new session for id seeded with current players/teams, same room code
resetSession(): void                              // openGame(activeId) without the phase check
activeId(): Id

// web/src/net/api.ts — one function per API row, throwing ApiError{status, error, issues}
export const api: {
  games(): Promise<{ games: GameSummary[]; activeId: string }>
  create(body: { title?: string; from?: string }): Promise<{ id: string }>
  game(id: string): Promise<Game>
  save(game: Game): Promise<void>
  remove(id: string): Promise<void>
  uploadImage(gameId: string, blob: Blob): Promise<string>   // returns 'images/<file>'
  exportZip(id: string): Promise<{ blob: Blob; filename: string }>
  importZip(file: Blob): Promise<{ id: string }>
  open(id: string): Promise<void>
  reset(): Promise<void>
}
// sends X-Host-Pin from web/src/host/pin.ts readPin() when set
```

Behaviour:
- **Seed events** for a new session (§11.1): `teamCreate` for every team, then `playerJoin` for every non-kicked player (same id, name, colour, token, ip, teamId), in display order. Scores start at 0, phones keep their tokens, and the room code stays the same, so connected phones stay joined — after the swap the hub re-sends `welcome`-equivalent views to everyone (a broadcast to all clients is enough if each client's `playerId` is still valid). Buzzer and Flow timers are closed and re-synced for the new state.
- **`setGame`** for a non-active game is just `store.saveGame`. For the active game: `'locked'` unless phase `lobby`; otherwise save, `this.game = game`, `this.state = reduce(game, events)`, re-sync, broadcast.
- **Zip export** (§11.3): `game.json` (pretty JSON) plus only `referencedImages(game)` under `images/`. **Import:** reject names containing `..`, starting with `/` or containing `\`; sum of declared `originalSize` ≤ 200 MB (use fflate's `unzipSync` `filter` to check before inflating, and re-check actual lengths after); `game.json` parsed with `GameSchema`; every referenced image present (and only safe names, `/^[A-Za-z0-9_-][A-Za-z0-9._-]{0,127}$/`); id kept unless taken, else `newId()`. Errors throw `ZipError` with a readable message.
- **API** (`server/src/api.ts`, `createApiHandler(store, hub, opts)` returning `(req, res) => boolean` that answers `/api/*` and returns false otherwise; `http.ts` calls it first and allows non-GET only for `/api/*`): auth and origin rules from Global Constraints; JSON bodies ≤ 2 MB; images ≤ 10 MB; zip ≤ 100 MB; `sha256` of the image bytes → first 12 hex chars + extension from the content type (`webp`, `png`, `jpg`, `gif`, `svg`). Image GET stays at `/games/:id/images/:file` (already served).
- `main.ts` builds the API handler with the same store/hub. `npm install fflate -w server`.

- [ ] **Step 1: zip tests first** (`server/src/zip.test.ts`): round trip of the sample game (with its SVG images): `importZip(exportZip(g, read), new Set())` deep-equals `g` and every image is byte-identical; a taken id gets a new id; `../x`, `/x`, `a\\b` entries → `ZipError`; a missing referenced image → `ZipError`; declared size over the cap → `ZipError` (build the zip with fflate and patch the filter path by passing a tiny cap through an optional third parameter `limitBytes = 200 * 1024 * 1024`). Run: fails.
- [ ] **Step 2:** Implement `referencedImages`, `zip.ts`; tests pass.
- [ ] **Step 3: store + hub tests** (extend `server/src/store.test.ts`, `server/src/server.test.ts` or a new `server/src/library.test.ts`): `startSession` archives the old log and writes the seed; `duplicateGame` copies images and gets new ids; `trashGame` moves the folder; `hub.openGame` keeps players, tokens, teams and room code, scores 0, refused mid-game; `setGame` locked after `gameStart`, applied in lobby and broadcast.
- [ ] **Step 4: API tests** (`server/src/api.test.ts`, real server on port 0): list/create/get/put/delete; PUT locked → 409; image upload returns a path that `GET /games/<id>/images/<file>` serves with the same bytes; unsupported type → 415; export → import round trip over HTTP; open/reset; a non-GET without an allowed Origin → 403; the pure `apiAuth(remoteAddress, pinHeader, hostPin, …)` unit-tested for non-loopback without/with wrong/with right PIN.
- [ ] **Step 5:** Implement store, hub, api, http, main, `web/src/net/api.ts`; `npx vitest run && npm run typecheck` green.
- [ ] **Step 6: Commit** `feat(server): game library API, image upload, zip import/export, session reset and game switch keeping players`

---

### Task 3: Editor shell (grid, structure, ladder, settings, CSV, autosave)

**Files:**
- Create/replace: `web/src/editor/Editor.tsx` (replaces the controller stub), `EditorGrid.tsx`, `StructureBar.tsx`, `GameSettingsForm.tsx`, `useAutosave.ts`, `editor.css`

**Interfaces:**
- Consumes: Task 1 edit functions; `clueProblems`, `gameProblems`, `csvToRound`, `roundToCsv`; `api.save`; `ClueEditor`/`FinalEditor` from `./ClueEditor` (stub until Task 4).
- Produces: `export function Editor(p: { view: HostView }): JSX.Element` — Task 5 renders it in the host's Edit tab.

Stub props (exact, created by the controller before this wave):

```ts
// web/src/editor/ClueEditor.tsx
export function ClueEditor(p: { game: Game; clueId: string; readOnly: boolean; onChange: (g: Game) => void; onNavigate: (clueId: string | null) => void }): JSX.Element
export function FinalEditor(p: { game: Game; readOnly: boolean; onChange: (g: Game) => void; onClose: () => void }): JSX.Element
```

Behaviour (§8):
- Draft = local copy of `view.game` taken on mount and whenever the server's game changes while there are no unsaved local edits. `useAutosave(draft, save, 500)` debounces `api.save`; shows "Saving…/Saved/Couldn't save: <error>" in a pill; a 409 `locked` switches to read-only.
- Read-only when `view.state.phase !== 'lobby'`: a banner "The game has started. Reset the board and scores to edit." (reset lives in the Library tab).
- **Grid:** the round selector (tabs per round), category headers (inline rename), value tiles with: Daily Double badge, "MC" badge, and a warning badge with the problem count from `clueProblems` (title lists the problems); click opens the `ClueEditor` side panel. A "Final round" tile (add/remove final; opens `FinalEditor`).
- **Structure bar:** add/remove round, add/remove category, add/remove row, rename round, value ladder (start + step inputs, Apply) — via Task 1 functions.
- **Game title** inline rename.
- **Game settings form** (`GameSettingsForm`): every field of `Settings` with sensible controls (timer seconds, wrong subtracts, MC wrong subtracts, speed scoring, default kind, default choice mode, options auto-show seconds or manual, buzz open mode + seconds, lead auto or ms, grace ms, early-buzz lockout ms, after-wrong, team mode).
- **CSV:** "Import CSV round" (file input; `csvToRound`; errors listed `line N: …`; success → `addCsvRound`); "Export round CSV" (download `roundToCsv` of the current round as `<title>-<round>.csv`).
- Validation summary: total problems from `gameProblems` shown at the top.
- All controls are Glass; inputs keyboard-accessible; no host keys fire while typing (they are only mounted in game control anyway).

- [ ] **Step 1:** Build the components; `npm run typecheck && npm run build` green.
- [ ] **Step 2: Manual run** (throwaway Playwright script or the in-app browser; see `e2e/game.spec.ts` for starting a server in-process): open `/host`, Edit tab (after Task 5 merges, or temporarily render `<Editor>` from a scratch page you don't commit), add a round, apply a ladder, import a CSV with an error and a fixed one, see autosave land (reload shows the change). Screenshots to `docs/screens/m6/editor-*.png`.
- [ ] **Step 3: Commit** `feat(editor): board-style editor with structure, value ladder, game settings, CSV round import/export, validation badges, autosave`

---

### Task 4: Clue side panel, MC options, images, final, preview

**Files:**
- Create/replace: `web/src/editor/ClueEditor.tsx` (replaces the stub), `OptionsEditor.tsx`, `FinalEditor.tsx` (re-exported from `ClueEditor.tsx` to keep the stub's import path), `ImageField.tsx`, `image.ts`, `Preview.tsx`; styles go in `editor.css` under a `.ce-` prefix (Task 3 owns the file's other rules: append only a clearly delimited `/* ClueEditor */` block at the end to avoid conflicts).

**Interfaces:**
- Consumes: Task 1 (`updateClue`, `setKind`, `addOption`, `removeOption`, `moveOption`, `neighbour`, `setFinal`, `blankFinal`), `clueProblems`, `api.uploadImage`, board `ClueCard` (`web/src/board/ClueCard.tsx`, props `{ view: PublicView; runtime: Runtime; clock: ServerClock; gameId?: string }`) and `viewFor`, `newRun`, `initialState` for the preview.
- Produces: the stub props above, plus:

```ts
// web/src/editor/image.ts
/** Long edge ≤ 1920 px, WebP 0.85; SVG and images already small enough in WebP are returned unchanged. */
export async function downscale(file: Blob): Promise<Blob>
// web/src/editor/ImageField.tsx
export function ImageField(p: { gameId: string; value?: string; readOnly: boolean; onChange: (path: string | undefined) => void; label: string }): JSX.Element
```

Behaviour (§7 Images, §8):
- Side panel (`Glass variant="panel"`) with: question text + image, answer text + image, host note, value, Daily Double toggle, Open / Multiple choice switch (`setKind`), and for MC: `OptionsEditor` (add, remove, up/down reorder, radio for correct, per-option image), mode select (Inherit / Buzz & choose / Everyone answers → `choiceMode` undefined/'buzz'/'all'), shuffle toggle. Problems from `clueProblems` listed at the top of the panel.
- `ImageField`: file picker, drag and drop onto the field, and paste (when the field or panel has focus); shows a thumbnail from `/games/<gameId>/<path>`; Remove button. Upload: `downscale` then `api.uploadImage`; shows progress/error.
- `downscale`: `createImageBitmap(file)` → canvas (OffscreenCanvas when available) scaled so the long edge ≤ 1920 → `convertToBlob({ type: 'image/webp', quality: 0.85 })`; `image/svg+xml` returned as is; GIF: first frame only is acceptable (note it in the UI tooltip).
- Navigation: Previous / Next buttons (`neighbour`) and keyboard `Alt+ArrowUp/Down` while the panel is open.
- **Preview as board:** a toggle that renders the board's `ClueCard` at reduced scale inside the panel, using `viewFor(game, { ...initialState(), phase: 'clue', current: { ...newRun(clueId, null), optionsShown: true, revealed: <toggle> } }, 'board')`, a runtime stub with `buzz: { openAt: null, optionsShownAt: 0 }`, `timer: { endsAt: null }`, and a clock whose `now()` returns `performance.now()`. A second toggle shows the revealed state.
- `FinalEditor`: category, Open/MC, question/answer with images, options (reuse `OptionsEditor`), remove final.
- Read-only mode disables every control.

- [ ] **Step 1:** Build the components; `npm run typecheck && npm run build` green.
- [ ] **Step 2: Manual run** as in Task 3: edit a clue's text, switch to MC, add/reorder options, mark correct, upload a PNG (check the stored file is WebP and ≤ 1920 px), paste an image, preview, navigate with Previous/Next. Screenshots `docs/screens/m6/clue-*.png`.
- [ ] **Step 3: Commit** `feat(editor): clue side panel with MC options, images (downscale, drop, paste), final editor, board preview, navigation`

---

### Task 5: Library, zip import/export, reset, host tabs

**Files:**
- Create: `web/src/host/library/Library.tsx`, `web/src/host/library/library.css`
- Modify: `web/src/host/HostPage.tsx`, `web/src/host/GameControl.tsx` or wherever the Start button lives (start warning only)

**Interfaces:**
- Consumes: `api` (Task 2), `Editor` (stub until Task 3), `gameProblems`.
- Produces: host tabs.

Behaviour (§7 Library, Import/export):
- **Host tabs** at the top of `/host`: Play (today's lobby/game control, unchanged), Edit (`<Editor view={view} />`), Library. Remember the tab in `localStorage` (try/catch).
- **Library:** list from `api.games()` with title, rounds, clues, a problems badge, an "Active" badge. Actions per game: Open (confirm; disabled with a reason unless phase is `lobby` or `podium`), Duplicate, Rename (inline; saves via `api.game` + `api.save`), Export (`.quizboard.zip` download via a blob link), Delete (confirm "Move to trash?"; disabled for the active game). Top actions: New game (title prompt → `api.create` → optional Open), Import `.quizboard.zip` (file input `accept=".zip"` → `api.importZip` → list refresh; errors shown inline), Reset board and scores (confirm "Scores go back to 0, players stay joined, the old log is archived").
- Refresh the list after every action and when the host view's active game changes.
- **Start warning:** when the host presses Start (`host-action-start`) and `gameProblems(view.game)` is non-empty, show an inline confirm "N clues have problems. Start anyway?" with Start anyway / Edit buttons (Edit switches to the Edit tab).
- Test ids: `tab-play`, `tab-edit`, `tab-library`, `lib-new`, `lib-import`, `lib-reset`, `lib-open-<id>`, `lib-export-<id>`, `lib-delete-<id>`, `lib-duplicate-<id>`, `lib-row-<id>`.

- [ ] **Step 1:** Build; `npm run typecheck && npm run build` green.
- [ ] **Step 2: Manual run:** new game, open it (phones stay joined — check one `ws` player client keeps its id), export, delete another game, import the export, reset after a played clue (scores 0, players kept). Screenshots `docs/screens/m6/library-*.png`.
- [ ] **Step 3: Commit** `feat(host): library (new, open, duplicate, rename, delete), zip import/export, reset board and scores, host tabs, start warning`

---

### Task 6: End-to-end: build, play, round-trip

**Files:**
- Create: `e2e/editor.spec.ts`
- Modify: `e2e/playwright.config.ts` (`testMatch: '*.spec.ts'`), `e2e/game.spec.ts` (wait ~500 ms after the Daily Double dialog is visible before its screenshot: the board is mid view-transition)

Steps (`test.step` each; same in-process server pattern as `game.spec.ts`; `E2E_SHOTS` supported):
1. Host opens Library, creates "E2E Quiz", opens it.
2. Edit tab: rename category 1 to "Pictures"; clue 1: question text, answer text, upload `docs/screens/m5/e2e/01-board-lobby.png` as the question image (`setInputFiles`); assert the stored file (via `api.game`) ends in `.webp` and the image is ≤ 1920 px (`sharp` is not available — read the WebP header width/height from the bytes, or check `naturalWidth` of the thumbnail). Clue 2: Multiple choice, 3 options, correct B, mode Everyone answers. Add a final (open). Assert the warning badges disappear once required fields are filled.
3. One phone joins; host starts; opens clue 1 → the board shows the question image (`img` with `naturalWidth > 0`); closes; opens clue 2, shows options, the phone picks B, reveal → score = value.
4. Export the zip (capture the download), Reset is not needed; open the sample game (phase must be podium or lobby: use Reset first, then Open sample), delete "E2E Quiz", import the downloaded zip, and assert via the API that the imported `game.json` deep-equals the exported one and every image is byte-identical (fetch both).

Run: `npm run build && npm run e2e` — both specs pass. Commit `test(e2e): build a game with images and MC in the editor, play it, and round-trip it through zip export/import`.

---

### Task 7: Controller visual check and final review (no subagent)

- [ ] Look at `docs/screens/m6/*` and the e2e screenshots: glass rules, legibility, editor usability at 1440×900.
- [ ] Whole-branch review on the most capable model with the ledger's Minor findings; one fix wave.
- [ ] Send the best screenshots to the user; ledger; "Overall progress: 95%".

---

## Deferred / dropped (with reason)

- Drag-to-reorder options: up/down buttons satisfy §8 ("drag, or up/down buttons").
- Editing a non-active game: the editor edits the active game; open another game from the Library to edit it.
- Unused image cleanup on disk: export already includes only referenced images.
- Merge dedupe, team points before assignment: no user-visible need yet.
