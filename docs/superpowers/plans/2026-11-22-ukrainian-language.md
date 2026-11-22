# Ukrainian Language, Wi-Fi as Text, Centred Clues Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Quiz Board is in Ukrainian by default with English selectable in the lobby; the TV lobby shows the Wi-Fi name and password as text; the open clue is centred on the TV.

**Architecture:** A typed dictionary in `shared/src/i18n/` (one file per screen area, both languages per file, compile-time key parity) with `t()`/`tp()` (plurals via `Intl.PluralRules`). The language is an app setting carried to every client in `Runtime.lang`; a React provider exposes `useT()`. Shared functions return message keys instead of English sentences. Screens are translated in parallel, each task owning its area's dictionary file.

**Tech Stack:** TypeScript, React 18, zod, Vitest, Playwright (installed Chrome).

## Global Constraints

- Spec: `docs/superpowers/specs/2026-11-22-ukrainian-language-design.md` (parts 1–5 are binding).
- Node 22 (`export PATH="/opt/homebrew/opt/node@22/bin:$PATH"`). Playwright uses the installed Chrome; never `npx playwright install`.
- No new dependencies. No emojis. No Jeopardy name/logo.
- Glossary (binding): host — ведучий; board/TV — табло; player — гравець; team — команда; round — раунд; final round — фінальний раунд; category — категорія; question — питання; answer — відповідь; option — варіант; buzzer — кнопка; buzz — натиснути; Daily Double — «Подвійна ставка»; wager — ставка; score — рахунок; podium — п'єдестал; reveal — показати відповідь; undo — скасувати; library — бібліотека; editor — редактор; settings — налаштування; lobby — очікування гравців; room — кімната. Use natural, short Ukrainian (imperatives for buttons: «Почати гру», «Відкрити кнопки»); apostrophe is the typographic `'` (U+2019) or ASCII `'` consistently — use ASCII `'`.
- Every user-visible string goes through `t`/`tp`; user content (questions, names), the README, Terminal output, CSV header names, `/style` and the fps overlay stay as they are.
- Glass/board rules unchanged: text only on Glass; no opacity/filter/mask on glass or ancestors; board text ≥ 2.2vh, weight 600–800.
- Ukrainian strings are often 20–40% longer: check buttons, tiles and pills don't overflow at 390 px (phone), 1440×900 (host) and 1920×1080 (board).
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## File Structure

| File | Task | Responsibility |
|---|---|---|
| `shared/src/i18n/define.ts`, `index.ts`, `i18n.test.ts` | 1 | types, `messages()`, `t`, `tp`, merged dictionary, parity tests |
| `shared/src/i18n/common.ts`, `errors.ts` | 1 | shared words, error codes |
| `shared/src/i18n/phone.ts`, `board.ts`, `host.ts`, `library.ts`, `editor.ts` | 1 creates (keys used by Task 1's edits), 3–6 fill | per-area texts |
| `shared/src/types.ts`, `protocol.ts`, `play.ts`, `wifi.ts` (deleted) | 1 | `language`, `Runtime.lang`, `Runtime.wifi`, keys from play helpers |
| `server/src/hub.ts` | 1 | language lock, runtime fields |
| `web/src/i18n.tsx` | 1 | `LangProvider`, `useT`, html lang, localStorage cache |
| `web/src/ui/errors.ts`, `web/src/net/api.ts` | 1 | error text via dictionary |
| `shared/src/sample.ts` | 2 | Ukrainian sample game |
| `web/src/host/**` (incl. library, SettingsForm, HostDock) | 3 | host translation, language select, Wi-Fi fields |
| `web/src/board/**` | 4 | board translation, Wi-Fi text, centred clue |
| `web/src/play/**` | 5 | phone translation |
| `web/src/editor/**` | 6 | editor translation |
| `e2e/**`, `README.md` | 7 | English for existing specs, Ukrainian smoke, README note |

## Execution Order

| Wave | Tasks (parallel) |
|---|---|
| 1 | Task 1 (core) ‖ Task 2 (sample game) |
| 2 | Task 3 (host) ‖ Task 4 (board) ‖ Task 5 (phone) ‖ Task 6 (editor) |
| 3 | Task 7 (e2e + README) |
| 4 | Controller: Ukrainian proofreading, visual check, final review |

---

### Task 1: i18n core, settings, runtime, Wi-Fi data

**Files:** as in the table for Task 1, plus minimal call-site edits in `web/src/play/*`, `web/src/board/*`, `web/src/host/*` only where Task 1's type changes break compilation (render through `useT`; leave the rest of each page's strings to wave 2).

**Interfaces (exact; wave 2 relies on them):**

```ts
// shared/src/i18n/define.ts
export type Lang = 'uk' | 'en'
export const LANGS: Lang[] = ['uk', 'en']
export type Plural = { one: string; few?: string; many?: string; other: string }
export type Entry = string | Plural
/** Both languages with the same keys; a missing or extra key is a type error. */
export function messages<K extends string>(m: { uk: Record<K, Entry>; en: Record<K, Entry> }): { uk: Record<K, Entry>; en: Record<K, Entry> }

// shared/src/i18n/index.ts
export type MsgKey = /* union of all keys from common, errors, phone, board, host, library, editor */
export type Values = Record<string, string | number>
export function t(lang: Lang, key: MsgKey, values?: Values): string        // '{name}' placeholders; a Plural entry uses .other
export function tp(lang: Lang, key: MsgKey, count: number, values?: Values): string // picks the plural form; {count} available
export function hasKey(k: string): k is MsgKey
export * from './define'

// keys are namespaced by area: 'common.*', 'error.*', 'phone.*', 'board.*', 'host.*', 'library.*', 'editor.*'
```

```ts
// shared/src/play.ts changes
export type PhoneScreen =
  | { kind: 'lobby' }
  | { kind: 'wait'; key: MsgKey }
  | { kind: 'buzz'; armed: boolean; lockedOut: boolean }
  | { kind: 'answering'; name: string }
  | { kind: 'options'; canPick: boolean }
  | { kind: 'ddWager'; max: number; current: number | null }
  | { kind: 'finalWager'; max: number }
  | { kind: 'finalAnswer'; choice: boolean }
  | { kind: 'lockedIn'; key: MsgKey }
  | { kind: 'podium'; place: number | null }
export function progressLine(v: PublicView, connected: string[]): { key: 'board.answered' | 'board.lockedIn'; done: number; total: number } | null
// speedRanking keeps its numeric "1.204 s" / "+0.318 s" text (numbers + 's' are language-neutral)
```

Phone keys (Task 1 creates these in `phone.ts`, Ukrainian / English):
`phone.watch` «Дивіться на табло» / Look at the screen; `phone.correct` «Правильно» / Correct; `phone.wrong` «Неправильно» / Wrong; `phone.noAnswer` «Немає відповіді» / No answer; `phone.getReady` «Приготуйтеся» / Get ready; `phone.outLoud` «Відповідайте вголос» / Answer out loud; `phone.lockedIn` «Відповідь прийнято» / Locked in; `phone.youAnswer` «Ви відповідаєте» / You're answering; `phone.reveal` «Показуємо відповіді» / Reveal; `phone.watchingFinal` «Ви дивитеся фінал» / Watching the final; `phone.wagerLocked` «Ставку прийнято» / Wager locked in; `phone.answerLocked` «Відповідь прийнято» / Answer locked in; `phone.timeUp` «Час вийшов» / Time's up; `phone.answering` «{name} відповідає» / {name} is answering.
Board keys: `board.answered` plural «{done}/{total} відповіли» / «{done}/{total} answered» (count = total); `board.lockedIn` «{done}/{total} зробили ставку…» — use «{done}/{total} готові» / «{done}/{total} locked in».

```ts
// shared/src/types.ts
AppSettings.language: z.enum(['uk', 'en']).default('uk')
AppSettings.wifi: z.object({ ssid: z.string(), password: z.string() }).passthrough().optional() // old security/hidden accepted and ignored
// shared/src/protocol.ts
SettingsPatch.language?: 'uk' | 'en';  SettingsPatch.wifi?: { ssid: string; password: string } | null
Runtime.lang: Lang;  Runtime.wifi: { ssid: string; password: string } | null   // replaces wifiQr; null for players
// shared/src/wifi.ts and its test: deleted (no QR payload anymore)
```

```ts
// web/src/i18n.tsx
export function LangProvider(p: { lang: Lang | undefined; children: ReactNode }): JSX.Element // undefined → cached or 'uk'; caches; sets document.documentElement.lang
export function useT(): { lang: Lang; t: (key: MsgKey, values?: Values) => string; tp: (key: MsgKey, count: number, values?: Values) => string }
// web/src/ui/errors.ts: errorText(code: string | undefined, lang: Lang): string — via 'error.<code>' keys, fallback 'error.unknown'
// web/src/net/api.ts:  apiErrorText(e: unknown, lang: Lang): string — same keys; local Error messages keep their text
```

Server: `hub.updateSettings` — if `patch.language` is set, differs from the current one, and `this.state.phase !== 'lobby'`, answer the host `error 'locked-language'` and apply nothing else from that patch. Runtime: `lang: settings.language`, `wifi` for host and board roles only.

Each page (HostPage, BoardPage, PlayPage, StylePage untouched) wraps its content in `<LangProvider lang={s.runtime?.lang}>` (Task 1 adds the wrappers so `useT` works everywhere).

- [ ] **Step 1: tests first** (`shared/src/i18n/i18n.test.ts`): every area file has identical key sets in `uk` and `en`; for each key the `{placeholder}` sets match (also per plural form); `tp('uk','board.answered', n, …)` picks one/few/many for 1, 2, 5, 11, 21, 22; `t` interpolation; `hasKey`. Server tests: language patch refused outside lobby (`locked-language`), accepted in lobby; an old `settings.json` with `wifi.security`/`hidden` loads; `Runtime.wifi` present for host/board, null for players; `Runtime.lang` present. Update `play.test.ts` to the key-based shapes. Run — fail.
- [ ] **Step 2:** implement; `npx vitest run && npm run typecheck && npm run build` green.
- [ ] **Step 3: Commit** `feat(i18n): typed uk/en dictionary, language setting with lobby lock, runtime lang, Wi-Fi as data`

---

### Task 2: Ukrainian sample game

**Files:** `shared/src/sample.ts` (and `sample.test.ts` only if it asserts English text).

Translate the title, round name, all category names, all 25 questions/answers/options/host notes, and the final into natural Ukrainian (glossary applies). Keep every id, value, kind, choiceMode, dailyDouble flag, correctOptionId, option ids and image references unchanged; keep facts correct and answerable for a Ukrainian audience (adapt only where a question depends on English wordplay, keeping the same answer type and difficulty). `npx vitest run` green. Commit `feat(sample): Ukrainian sample game`.

---

### Task 3: Host translation, language select, Wi-Fi fields

**Files:** `web/src/host/**` (HostPage, GameControl, HostGrid, CluePanel, QueuePanel, PicksPanel, ScoresPanel, TeamsPanel, FinalPanel, BuzzerTest, SettingsForm, HostDock, pin.ts, library/Library.tsx), `shared/src/i18n/host.ts`, `shared/src/i18n/library.ts`.

- Every visible text, `title`/`aria-label`, `window.confirm`/`prompt` text through `useT` (keys `host.*`, `library.*`; reuse `common.*` and `error.*`). Key hints like `(B)` stay.
- SettingsForm: a «Мова / Language» select at the top (Українська / English), disabled when `phase !== 'lobby'` with hint `host.languageLocked` «Можна змінити до початку гри»; sends `settings { language }`. Wi-Fi section: name and password only (remove security and hidden-network controls).
- Plurals with `tp` (players, clues with problems, rounds, clues).
- Check layouts at 1440×900 and in the `/board?host=1` dock for overflow with Ukrainian. Screenshots `docs/screens/i18n/host-*.png`. `npm run typecheck && npm run build && npx vitest run`. Commit `feat(host): Ukrainian and English host screens, language select, Wi-Fi name and password`.

---

### Task 4: Board translation, Wi-Fi text, centred clue

**Files:** `web/src/board/**`, `shared/src/i18n/board.ts`.

- Translate every visible text (lobby, grid round pill, "Buzzers open", "Get ready", Daily Double splash, final stages, podium, image zoom labels, progress line via `progressLine` keys + `tp`).
- Lobby: replace the Wi-Fi QR with large text «Wi-Fi: {ssid}» and «Пароль: {password}» (no password line when empty) on glass, next to the "open the game" QR and URL; the airplane-mode tip translated; captions renumbered (1 · Wi-Fi, 2 · scan).
- Centred clue (spec part 4): card centred horizontally and vertically, width fits content up to ~80vw, text centred; category · value above; image centred; options grid centred under the question; buzz pills in a centred row under the card; countdown, "Buzzers open" and answered-count small in the top-right corner; reveal stays in the centred column; final stages and DD splash centred; the tile→card morph ends in the centre (View Transition and FLIP fallback).
- Screenshots at 1920×1080 and 3840×2160: lobby, open clue, MC clue with options, reveal, final, podium → `docs/screens/i18n/board-*.png`. `npm run typecheck && npm run build && npx vitest run`. Commit `feat(board): Ukrainian board, Wi-Fi name and password in the lobby, centred clue`.

---

### Task 5: Phone translation

**Files:** `web/src/play/**`, `shared/src/i18n/phone.ts`.

- Translate join form, resume offer, kicked/refused, lobby "You're in", buzz button states, status cards (from `PhoneScreen` keys), options panel, wager forms, final answer form, podium place, header, error lines (`errorText(code, lang)`), the auto-lock tip.
- Check 390×844 for overflow (Ukrainian is longer). Screenshots `docs/screens/i18n/phone-*.png`. `npm run typecheck && npm run build && npx vitest run`. Commit `feat(play): Ukrainian and English phone screens`.

---

### Task 6: Editor translation

**Files:** `web/src/editor/**`, `shared/src/i18n/editor.ts`.

- Translate every visible text, tooltips, aria-labels, confirm texts, autosave pill, read-only banner, problem lists (`clueProblems` returns English strings today — map them to keys: change `shared/src/validate.ts` to return problem codes (`'empty-question' | 'few-options' | 'many-options' | 'empty-option' | 'dup-ids' | 'no-correct'`) and translate in the UI; update `validate.test.ts`), CSV import errors (keep `line N:` prefix translated: «рядок N: …»; the CSV error texts come from `shared/src/csv.ts` — return codes + line from csv.ts and translate in the editor; update `csv.test.ts`), image upload errors.
- Check 1440×900 for overflow. Screenshots `docs/screens/i18n/editor-*.png`. `npm run typecheck && npm run build && npx vitest run`. Commit `feat(editor): Ukrainian and English editor`.

Note: Task 6 owns `shared/src/validate.ts` and `shared/src/csv.ts` changes; Task 3 uses `gameProblems(...).length` only (unchanged signature shape: `{ id, problems: string[] }` becomes `{ id, problems: ProblemCode[] }`).

---

### Task 7: End-to-end and README

**Files:** `e2e/game.spec.ts`, `e2e/editor.spec.ts`, `e2e/i18n.spec.ts` (new), `e2e/helpers.ts`, `README.md`.

- Existing specs: write `language: 'en'` into the temp data dir's `settings.json` before starting the server (via `Store.saveSettings`), so English assertions stay valid. Update any assertion affected by the Wi-Fi/centring changes.
- New `i18n.spec.ts`: fresh data dir with Wi-Fi name/password set in settings → board lobby shows Ukrainian text and «Wi-Fi: <ssid>» / «Пароль: <password>»; a phone joins and sees Ukrainian; host switches to English in Settings → board and phone switch without reload; after Start game the language select is disabled.
- README (English): a short "Language" section (Ukrainian default, switch in Settings before the game, applies to all screens) and update the Wi-Fi/QR wording (name and password shown as text; no Wi-Fi QR).
- `npm run build && npm run e2e` (all specs) and `--repeat-each 2`. Commit `test(e2e): language and Wi-Fi checks; README language section`.
