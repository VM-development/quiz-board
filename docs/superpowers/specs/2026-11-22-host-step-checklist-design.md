# Host step checklist and clear disabled buttons — design

Date: 2026-11-22. Extends `2026-11-21-quiz-board-design.md` and `2026-11-22-ukrainian-language-design.md`. Approved by the user in conversation (layout option C, "vertical checklist", picked from three drawn options).

## Goal

While a question is open, the host sees the order of their buttons as a numbered checklist, with done, current, available and not-yet-possible steps looking clearly different. The same applies to the final round. Disabled buttons look disabled everywhere on the host page.

Out of scope: game rules, the server, the guard, keyboard shortcuts, the board (TV) and phone screens, the buzz-order panel's contents.

## 1. Steps per question type

A pure function in `shared/` derives the steps from the game and state; the panels only draw them.

```ts
type StepStatus = 'done' | 'current' | 'todo'
interface Step { id: StepId; status: StepStatus }
function clueSteps(game: Game, state: State): Step[]   // [] when no clue is open
function finalSteps(state: State): Step[]              // [] when no final is running
```

Step lists (ids in brackets) and when each step counts as done:

| Question type | Steps |
|---|---|
| Open answer, buzz | `buzz` → `judge` → `reveal` → `close` |
| Options, buzz modes (anything but "everyone answers") | `options` → `buzz` → `judge` → `reveal` → `close` |
| Options, "everyone answers" | `options` → `closeAnswers` → `reveal` → `close` |
| Daily Double, open answer | `ddConfirm` → `judge` → `reveal` → `close` |
| Daily Double with options | `ddConfirm` → `options` → `judge` → `reveal` → `close` (the guard needs the wager confirmed before options show) |
| Final round | `finalQuestion` → `closeAnswers` → `finalJudge` → `podium` |

Done when:
- `options`: `run.optionsShown`
- `buzz`: `run.buzzOpen || run.queue.length > 0`
- `judge`: `run.revealed`, or some judgment in `run.judgments` is `true` (a correct answer ends judging). A wrong answer that reopens the buzzers leaves `judge` not done, except on a Daily Double (no buzzers): any judgment there, right or wrong, makes `judge` done.
- `closeAnswers` (clue): `run.answersClosed`
- `ddConfirm`: `run.ddConfirmed`
- `reveal`: `run.revealed`
- `close`, `podium`: never done (the panel goes away when they happen)
- `finalQuestion`: `final.stage !== 'category'`
- `closeAnswers` (final): `final.closed`
- `finalJudge`: every id in `final.eligible` has an entry in `final.marks` (true when `eligible` is empty)

Status: `done` as above; `current` is the first not-done step after the last done step; every other not-done step is `todo`. The host may skip ahead (e.g. reveal before anyone buzzed): then `buzz` is `todo`, `judge` and `reveal` are `done` (the reveal ends judging), and `close` is `current`.

## 2. Checklist layout

The clue panel (`web/src/host/CluePanel.tsx`) and the final panel (`web/src/host/FinalPanel.tsx`) replace their `.h-actions` button row with:

- A numbered vertical list, one row per step: number · button (or text) · short hint. Keyboard keys stay on the buttons (`O`, `B`, `A`, `Space`, `Esc`).
- Step `judge` has no button: its row reads «Оцінити відповідь» with the hint «у панелі «Порядок натискань»» (en: "Judge the answer" / "in the Buzz order panel"). On a Daily Double the hint names the Daily Double panel instead. ✓/✗, swaps and later corrections stay in the queue panel as today.
- Step `finalJudge` has no button: its row reads «Розкрити й оцінити гравців» with the hint «у таблиці нижче». The per-player reveal/mark table stays below the checklist.
- An «Інше» / "Other" group holds the buttons that are not steps: Таймер (with its countdown ring), Повернути, Відмінити for clues; Таймер for the final. On the host page it is a column to the right of the checklist; where the panel is narrower than 640px (the host dock on `/board?host=1` is 520px) it wraps below the checklist.
- Everything else in the panels (header, question, answer, note, options, secrets peek, wager line) is unchanged.

Hints (uk / en), one line each, shown in muted text:
- `options`: «гравці побачать варіанти» / "players see the options"
- `buzz`: «гравці можуть натискати» / "players can buzz"
- `closeAnswers`: «прийом відповідей завершено» / "stop taking answers"
- `ddConfirm`: «ставку гравця прийнято» / "accept the player's wager"
- `reveal`: «відповідь на табло» / "answer on the TV"
- `close`: «назад до таблиці» / "back to the grid"
- `finalQuestion`: «гравці бачать питання» / "players see the question"
- `podium`: «підсумки гри» / "final results"

All new texts go through the `host` dictionary in `shared/src/i18n/host.ts` with identical keys and placeholders in both languages (existing i18n tests enforce this). Existing button labels are reused.

## 3. Four looks

| Look | When | Style |
|---|---|---|
| Done | step status `done` | green tint, ✓ before the label, still pressable only if the guard allows (most are not) |
| Current | step status `current` and the guard allows it | solid accent fill, bold label |
| Available | status `todo`, guard allows it (e.g. reveal when nobody buzzed) | the normal glass button |
| Can't press yet | the guard refuses (any status) | dashed 1.5px outline, transparent surface, muted text, `cursor: not-allowed`, no press animation; tooltip keeps the reason as today |

If the guard refuses the current step's button, it shows the "can't press" look with the current-row marker (accent number) so the host still sees where they are.

The "can't press" style replaces today's `.glass:disabled` look for every host button (`Act`), including ✓/✗ in the queue panel, the final table buttons, settings, teams and the dock — one CSS rule in the glass/host styles. Text contrast for muted labels stays readable on glass (existing contrast rules apply).

## 4. Testing

- Unit (`shared/src/steps.test.ts`): each question type's step list; done/current/todo after each command in a played sequence (show options, open buzzers, buzz, wrong, buzz, correct, reveal); reveal without judging; Daily Double confirm; "everyone answers" close; final stages including empty `eligible`.
- E2E: existing specs keep their `host-action-*` test ids and keys, so they pass unchanged. Add assertions in the game spec that the checklist marks steps: after opening buzzers the `buzz` row has `data-status="done"` and `judge` has `data-status="current"`.
- Visual: re-take host screenshots (`docs/screens/i18n/host-game-uk.png`, `host-dock-uk.png`, a final-round shot) at 1440×900 and the dock at 1080p; disabled vs enabled buttons must be told apart at a glance.

## Done when

The clue and final panels show the numbered checklist with the «Інше» group; the four looks are distinct; disabled host buttons are dashed and muted everywhere; `npm run typecheck`, `npx vitest run`, `npm run build` and `npm run e2e` pass.
