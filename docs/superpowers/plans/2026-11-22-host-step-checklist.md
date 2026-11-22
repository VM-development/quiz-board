# Host Step Checklist Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The host's clue and final panels show a numbered vertical checklist of their buttons (done / current / available / can't press yet), and disabled host buttons look clearly disabled.

**Architecture:** A pure function in `shared/src/steps.ts` derives the step list and each step's status from `Game` + `State`. A small `StepList` component in `web/src/host/` draws it; `CluePanel` and `FinalPanel` pass it their buttons. Disabled styling is one CSS rule in `web/src/host/host.css`. No server, guard, reducer or keyboard changes.

**Tech Stack:** TypeScript, React 18, Vite, Vitest, Playwright (installed Chrome, `channel: 'chrome'`; never `npx playwright install`).

## Global Constraints

- Spec: `docs/superpowers/specs/2026-11-22-host-step-checklist-design.md`.
- Node 22: prefix every shell with `export PATH="/opt/homebrew/opt/node@22/bin:$PATH"` (default node is 18 and breaks tests).
- Glass rule (web/src/glass/glass.css line 1): customise glass only through `--glass-surface`, `--a`, `--r`, `--player` (or the `tint` prop); never `background`, `opacity`, `filter`, `backdrop-filter` or `mask` on glass or its ancestors.
- Every user-visible text goes through the i18n dictionary (`shared/src/i18n/host.ts`), identical keys and `{placeholders}` in `uk` and `en`. No emojis in files (✓ is already used in host buttons; keep using it).
- Keep every existing `data-testid` (`host-action-*`, `judge-*`, `final-*`) and every keyboard key (`O`, `B`, `A`, `T`, `Space`, `Esc`, `Z`).
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Done = `npm run typecheck && npx vitest run && npm run build && npm run e2e` all pass.

---

### Task 1: `clueSteps` / `finalSteps` in shared

**Files:**
- Create: `shared/src/steps.ts`
- Create: `shared/src/steps.test.ts`
- Modify: `shared/src/index.ts` (add `export * from './steps'` after `export * from './play'`)

**Interfaces:**
- Produces:
  ```ts
  export type StepId = 'options' | 'buzz' | 'judge' | 'closeAnswers' | 'ddConfirm' | 'reveal' | 'close' | 'finalQuestion' | 'finalJudge' | 'podium'
  export type StepStatus = 'done' | 'current' | 'todo'
  export interface Step { id: StepId; status: StepStatus }
  export function clueSteps(game: Game, s: State): Step[]
  export function finalSteps(s: State): Step[]
  ```

- [ ] **Step 1: Write the failing test** — `shared/src/steps.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { clueSteps, finalSteps, type Step } from './steps'
import { Log, testGame } from './testing'

const started = (game = testGame()) => new Log(game).join('Anna', 'Ben', 'Chris').host({ type: 'gameStart' })
const show = (steps: Step[]) => steps.map((s) => `${s.id}:${s.status}`).join(' ')

describe('clueSteps', () => {
  it('is empty with no open clue', () => {
    expect(clueSteps(testGame(), started().state)).toEqual([])
  })

  it('open answer: buzz → judge → reveal → close, a wrong answer keeps judge current', () => {
    const l = started().host({ type: 'open', clueId: 'open100' })
    const st = () => show(clueSteps(l.game, l.state))
    expect(st()).toBe('buzz:current judge:todo reveal:todo close:todo')
    l.host({ type: 'buzzOpen', leadMs: 0 })
    expect(st()).toBe('buzz:done judge:current reveal:todo close:todo')
    l.buzz('p1', 300).buzz('p2', 400).host({ type: 'wrong', playerId: 'p1' })
    expect(st()).toBe('buzz:done judge:current reveal:todo close:todo')
    l.host({ type: 'correct', playerId: 'p2' })
    expect(st()).toBe('buzz:done judge:done reveal:current close:todo')
    l.host({ type: 'reveal' })
    expect(st()).toBe('buzz:done judge:done reveal:done close:current')
  })

  it('skipping ahead: reveal before anyone buzzed makes close current, skipped steps todo', () => {
    const l = started().host({ type: 'open', clueId: 'open100' }).host({ type: 'reveal' })
    expect(show(clueSteps(l.game, l.state))).toBe('buzz:todo judge:done reveal:done close:current')
  })

  it('options in a buzz mode come first', () => {
    const l = started().host({ type: 'open', clueId: 'buzz100' })
    expect(show(clueSteps(l.game, l.state))).toBe('options:current buzz:todo judge:todo reveal:todo close:todo')
    l.host({ type: 'optionsShow' })
    expect(show(clueSteps(l.game, l.state))).toBe('options:done buzz:current judge:todo reveal:todo close:todo')
  })

  it('everyone answers: options → closeAnswers → reveal → close', () => {
    const l = started().host({ type: 'open', clueId: 'all200' })
    expect(show(clueSteps(l.game, l.state))).toBe('options:current closeAnswers:todo reveal:todo close:todo')
    l.host({ type: 'optionsShow' }).pick('p1', 'b')
    expect(show(clueSteps(l.game, l.state))).toBe('options:done closeAnswers:current reveal:todo close:todo')
    l.host({ type: 'answersClose', reason: 'host' })
    expect(show(clueSteps(l.game, l.state))).toBe('options:done closeAnswers:done reveal:current close:todo')
  })

  it('Daily Double, open answer: ddConfirm → judge → reveal → close', () => {
    const l = started().host({ type: 'open', clueId: 'dd200', ddPlayerId: 'p1' })
    expect(show(clueSteps(l.game, l.state))).toBe('ddConfirm:current judge:todo reveal:todo close:todo')
    l.add('p1', { type: 'ddWager', playerId: 'p1', amount: 50 }).host({ type: 'ddConfirm' })
    expect(show(clueSteps(l.game, l.state))).toBe('ddConfirm:done judge:current reveal:todo close:todo')
    l.host({ type: 'correct', playerId: 'p1' })
    expect(show(clueSteps(l.game, l.state))).toBe('ddConfirm:done judge:done reveal:current close:todo')
  })

  it('Daily Double with options: ddConfirm → options → judge → reveal → close', () => {
    const game = testGame()
    game.rounds[0]!.categories[1]!.clues[0]!.dailyDouble = true // buzz100
    const l = started(game).host({ type: 'open', clueId: 'buzz100', ddPlayerId: 'p1' })
    expect(show(clueSteps(l.game, l.state))).toBe('ddConfirm:current options:todo judge:todo reveal:todo close:todo')
  })
})

describe('finalSteps', () => {
  const toFinal = () => {
    const l = started()
    l.host({ type: 'open', clueId: 'open100' }).host({ type: 'buzzOpen', leadMs: 0 }).buzz('p1', 300)
    l.host({ type: 'correct', playerId: 'p1' }).host({ type: 'close' })
    return l.host({ type: 'finalStart' })
  }

  it('is empty with no final', () => {
    expect(finalSteps(started().state)).toEqual([])
  })

  it('finalQuestion → closeAnswers → finalJudge → podium', () => {
    const l = toFinal()
    const st = () => show(finalSteps(l.state))
    expect(st()).toBe('finalQuestion:current closeAnswers:todo finalJudge:todo podium:todo')
    l.add('p1', { type: 'finalWager', playerId: 'p1', amount: 50 }).host({ type: 'finalShowQuestion' })
    expect(st()).toBe('finalQuestion:done closeAnswers:current finalJudge:todo podium:todo')
    l.add('p1', { type: 'finalAnswer', playerId: 'p1', text: 'Bell' }).host({ type: 'answersClose', reason: 'host' })
    expect(st()).toBe('finalQuestion:done closeAnswers:done finalJudge:current podium:todo')
    l.host({ type: 'finalReveal', scorerId: 'p1', step: 'answer' }).host({ type: 'finalMark', scorerId: 'p1', correct: true })
    expect(st()).toBe('finalQuestion:done closeAnswers:done finalJudge:done podium:current')
  })

  it('nobody eligible: judging counts as done, podium is current', () => {
    const l = started().host({ type: 'finalStart' })
    expect(show(finalSteps(l.state))).toBe('finalQuestion:todo closeAnswers:todo finalJudge:done podium:current')
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `export PATH="/opt/homebrew/opt/node@22/bin:$PATH" && npx vitest run shared/src/steps.test.ts`
Expected: FAIL — cannot resolve `./steps`.

If the "nobody eligible" test fails because `finalStart` is refused with no positive scores, check `guard` for `finalStart` (shared/src/guard.ts ~line 139: allowed when `game.final && s.phase === 'board' && !s.final`) and report rather than changing the guard.

- [ ] **Step 3: Write the implementation** — `shared/src/steps.ts`:

```ts
import { choiceModeOf, findClue } from './game'
import type { State } from './state'
import type { Game } from './types'

/** Host checklist (host-step-checklist spec §1). Pure: derives the steps of the open clue / final from state. */
export type StepId = 'options' | 'buzz' | 'judge' | 'closeAnswers' | 'ddConfirm' | 'reveal' | 'close' | 'finalQuestion' | 'finalJudge' | 'podium'
export type StepStatus = 'done' | 'current' | 'todo'
export interface Step {
  id: StepId
  status: StepStatus
}

/** `current` = first not-done step after the last done one; other not-done steps (skipped or later) are `todo`. */
function withStatus(list: [StepId, boolean][]): Step[] {
  let last = -1
  list.forEach(([, done], i) => {
    if (done) last = i
  })
  const cur = list.findIndex(([, done], i) => !done && i > last)
  return list.map(([id, done], i) => ({ id, status: done ? 'done' : i === cur ? 'current' : 'todo' }))
}

export function clueSteps(game: Game, s: State): Step[] {
  const run = s.current
  const clue = run ? findClue(game, run.clueId)?.clue : undefined
  if (!run || !clue) return []
  // a correct answer (or the reveal) ends judging; a wrong one reopens the buzzers, so judging goes on
  const judged = run.revealed || Object.values(run.judgments).some(Boolean)
  const choice = clue.kind === 'choice'
  const tail: [StepId, boolean][] = [
    ['reveal', run.revealed],
    ['close', false],
  ]
  if (run.ddPlayerId) return withStatus([['ddConfirm', run.ddConfirmed], ...(choice ? [['options', run.optionsShown] as [StepId, boolean]] : []), ['judge', judged], ...tail])
  if (choice && choiceModeOf(game, clue) === 'all') return withStatus([['options', run.optionsShown], ['closeAnswers', run.answersClosed], ...tail])
  // ponytail: buzzers opened and closed again with no buzz read as not done (state keeps no "was opened" flag); reopening is allowed, so the hint stays true
  const buzz: [StepId, boolean][] = [['buzz', run.buzzOpen || run.queue.length > 0], ['judge', judged], ...tail]
  return withStatus(choice ? [['options', run.optionsShown], ...buzz] : buzz)
}

export function finalSteps(s: State): Step[] {
  const f = s.final
  if (!f) return []
  return withStatus([
    ['finalQuestion', f.stage !== 'category'],
    ['closeAnswers', f.closed],
    ['finalJudge', f.eligible.every((id) => id in f.marks)],
    ['podium', false],
  ])
}
```

Add to `shared/src/index.ts` after `export * from './play'`:

```ts
export * from './steps'
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `export PATH="/opt/homebrew/opt/node@22/bin:$PATH" && npx vitest run shared/src/steps.test.ts && npm run typecheck`
Expected: all `steps.test.ts` tests PASS; typecheck clean.

- [ ] **Step 5: Commit**

```bash
git add shared/src/steps.ts shared/src/steps.test.ts shared/src/index.ts
git commit -m "feat(shared): clueSteps/finalSteps for the host checklist

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Checklist in the clue and final panels

**Files:**
- Create: `web/src/host/StepList.tsx`
- Modify: `web/src/host/CluePanel.tsx` (`Act` gets a `tint` prop; the `.h-actions` block at the end of `CluePanel` is replaced)
- Modify: `web/src/host/FinalPanel.tsx` (the `.h-actions` block is replaced)
- Modify: `shared/src/i18n/host.ts` (new keys, both languages)
- Modify: `web/src/host/host.css` (checklist styles)
- Modify: `e2e/game.spec.ts` (status assertions)

**Interfaces:**
- Consumes: `clueSteps`, `finalSteps`, `Step`, `StepId` from `@quiz/shared` (Task 1).
- Produces: `StepList`, `StepDef`, `DONE_TINT`, `CURRENT_TINT` in `web/src/host/StepList.tsx`; `Act` accepts `tint?: string`. Rows carry `data-testid="step-<id>"` and `data-status="done|current|todo"`.

- [ ] **Step 1: Add the dictionary keys** — in `shared/src/i18n/host.ts`, in the `uk` block right after `'host.cancel': 'Скасувати',` add:

```ts
    // step checklist
    'host.steps': 'Кроки',
    'host.other': 'Інше',
    'host.step.judge': 'Оцінити відповідь',
    'host.step.finalJudge': 'Розкрити й оцінити гравців',
    'host.hint.options': 'гравці побачать варіанти',
    'host.hint.buzz': 'гравці можуть натискати',
    'host.hint.judge': 'у панелі «Порядок натискань»',
    'host.hint.judgeDd': 'у панелі «Подвійна ставка»',
    'host.hint.closeAnswers': 'прийом відповідей завершено',
    'host.hint.ddConfirm': 'ставку гравця прийнято',
    'host.hint.reveal': 'відповідь на табло',
    'host.hint.close': 'назад до таблиці',
    'host.hint.finalQuestion': 'гравці бачать питання',
    'host.hint.finalJudge': 'у таблиці нижче',
    'host.hint.podium': 'підсумки гри',
```

and in the `en` block right after `'host.cancel': 'Cancel',` (check the exact en text of that line first):

```ts
    // step checklist
    'host.steps': 'Steps',
    'host.other': 'Other',
    'host.step.judge': 'Judge the answer',
    'host.step.finalJudge': 'Reveal and judge players',
    'host.hint.options': 'players see the options',
    'host.hint.buzz': 'players can buzz',
    'host.hint.judge': 'in the Buzz order panel',
    'host.hint.judgeDd': 'in the Daily Double panel',
    'host.hint.closeAnswers': 'stop taking answers',
    'host.hint.ddConfirm': "accept the player's wager",
    'host.hint.reveal': 'answer on the TV',
    'host.hint.close': 'back to the grid',
    'host.hint.finalQuestion': 'players see the question',
    'host.hint.finalJudge': 'in the table below',
    'host.hint.podium': 'final results',
```

Run: `export PATH="/opt/homebrew/opt/node@22/bin:$PATH" && npx vitest run shared/src/i18n` — Expected: PASS (key parity).

- [ ] **Step 2: `Act` takes a tint** — in `web/src/host/CluePanel.tsx`, change `Act`'s props and the `Glass` call:

```tsx
export function Act(p: { view: HostView; send: Send; cmd: EventPayload; testId: string; off?: boolean; label?: string; tint?: string | undefined; children: ReactNode }) {
```

and add to the `<Glass …>` props (spread keeps `tint` absent when undefined):

```tsx
      {...(p.tint ? { tint: p.tint } : {})}
```

- [ ] **Step 3: Create `web/src/host/StepList.tsx`**

```tsx
import type { ReactNode } from 'react'
import { guard, type EventPayload, type HostView, type Step, type StepId } from '@quiz/shared'
import { useT } from '../i18n'
import { Act, type Send } from './CluePanel'

export const DONE_TINT = '#34c759'
export const CURRENT_TINT = '#0a84ff'

/** One step's control: a command button, or (no `cmd`) a text row that points to another panel. */
export interface StepDef {
  label: ReactNode
  hint: string
  cmd?: EventPayload
  testId?: string
  off?: boolean
}

/** Numbered checklist of the host's next actions plus the "Other" group (host-step-checklist spec §2–3). */
export function StepList({ view, send, steps, defs, other }: { view: HostView; send: Send; steps: Step[]; defs: Partial<Record<StepId, StepDef>>; other: ReactNode }) {
  const { t } = useT()
  return (
    <div className="h-flow">
      <ol className="h-steps" aria-label={t('host.steps')}>
        {steps.map((s, i) => {
          const d = defs[s.id]
          if (!d) return null
          // the current step is filled only when it can be pressed; otherwise it shows the dashed "can't press" look
          const live = !!d.cmd && !d.off && guard(view.game, view.state, d.cmd, 'host') === null
          const tint = s.status === 'done' ? DONE_TINT : s.status === 'current' && live ? CURRENT_TINT : undefined
          return (
            <li key={s.id} className="h-step" data-status={s.status} data-testid={`step-${s.id}`}>
              <span className="h-step-n" aria-hidden="true">
                {s.status === 'done' ? '✓' : i + 1}
              </span>
              {d.cmd ? (
                <Act view={view} send={send} cmd={d.cmd} testId={d.testId ?? `step-action-${s.id}`} off={!!d.off} tint={tint}>
                  {d.label}
                </Act>
              ) : (
                <span className="h-step-text">{d.label}</span>
              )}
              <small className="h-step-hint">{d.hint}</small>
            </li>
          )
        })}
      </ol>
      <div className="h-other" role="group" aria-label={t('host.other')}>
        <small className="h-other-head">{t('host.other')}</small>
        {other}
      </div>
    </div>
  )
}
```

- [ ] **Step 4: Use it in `CluePanel`** — in `web/src/host/CluePanel.tsx` add `clueSteps, type StepId` to the `@quiz/shared` import and `import { StepList, type StepDef } from './StepList'`. Replace the whole `<div className="h-actions"> … </div>` block (from `<div className="h-actions">` through its closing `</div>`, just before `</Glass>`) with:

```tsx
      <StepList view={view} send={send} steps={clueSteps(game, state)} defs={defs} other={other} />
```

and, before the `return (`, add:

```tsx
  const defs: Partial<Record<StepId, StepDef>> = {
    ddConfirm: { label: t('host.confirmWager', { wager: run.ddWager ?? '' }), hint: t('host.hint.ddConfirm'), cmd: { type: 'ddConfirm' }, testId: 'host-action-dd-confirm' },
    options: { label: <>{t('host.showOptions')} <kbd>O</kbd></>, hint: t('host.hint.options'), cmd: { type: 'optionsShow' }, testId: 'host-action-options' },
    buzz: { label: <>{t('host.openBuzzers')} <kbd>B</kbd></>, hint: t('host.hint.buzz'), cmd: { type: 'buzzOpen', leadMs: 0 }, testId: 'host-action-buzz' },
    closeAnswers: { label: <>{t('host.closeAnswers')} <kbd>A</kbd></>, hint: t('host.hint.closeAnswers'), cmd: { type: 'answersClose', reason: 'host' }, testId: 'host-action-close-answers' },
    judge: { label: t('host.step.judge'), hint: t(dd ? 'host.hint.judgeDd' : 'host.hint.judge') },
    reveal: { label: <>{t('host.reveal')} <kbd>Space</kbd></>, hint: t('host.hint.reveal'), cmd: { type: 'reveal' }, testId: 'host-action-reveal', off: run.revealed },
    close: { label: <>{t('host.close')} <kbd>Esc</kbd></>, hint: t('host.hint.close'), cmd: { type: 'close' }, testId: 'host-action-close' },
  }
  const other = (
    <>
      <TimerControl view={view} send={send} runtime={runtime} clock={clock} />
      <Act {...a} cmd={{ type: 'putBack' }} testId="host-action-put-back" label={t('host.putBackHint')}>
        {t('host.putBack')}
      </Act>
      <Act {...a} cmd={{ type: 'undo', targetSeq: 1 }} testId="host-action-undo">
        {t('host.undo')} <kbd>Z</kbd>
      </Act>
    </>
  )
```

(The `mode` variable is still used by the header; keep it.)

- [ ] **Step 5: Use it in `FinalPanel`** — in `web/src/host/FinalPanel.tsx` change the first import to `import { finalSteps, type HostView, type Runtime, type StepId } from '@quiz/shared'`, add `import { StepList, type StepDef } from './StepList'`, and replace the `<div className="h-actions"> … </div>` block (the one with `host-action-final-question`, `TimerControl`, `host-action-close-answers`, `host-action-podium`) with:

```tsx
      <StepList view={view} send={send} steps={finalSteps(state)} defs={defs} other={<TimerControl view={view} send={send} runtime={runtime} clock={clock} />} />
```

and before `return (` add:

```tsx
  const defs: Partial<Record<StepId, StepDef>> = {
    finalQuestion: { label: t('host.showQuestion'), hint: t('host.hint.finalQuestion'), cmd: { type: 'finalShowQuestion' }, testId: 'host-action-final-question' },
    closeAnswers: { label: <>{t('host.closeAnswers')} <kbd>A</kbd></>, hint: t('host.hint.closeAnswers'), cmd: { type: 'answersClose', reason: 'host' }, testId: 'host-action-close-answers' },
    finalJudge: { label: t('host.step.finalJudge'), hint: t('host.hint.finalJudge') },
    podium: { label: t('host.podium'), hint: t('host.hint.podium'), cmd: { type: 'showPodium' }, testId: 'host-action-podium' },
  }
```

If `a` (`const a = { view, send }`) is now unused in `FinalPanel`, keep it only if the table still uses it (it does: `final-reveal-*`, `final-mark-*`).

- [ ] **Step 6: Styles** — in `web/src/host/host.css`, after the `.h-timer` line add:

```css
/* Step checklist (host-step-checklist spec §2–3): steps on the left, "Other" beside them; wraps below in narrow panels (the 520px board dock) */
.h-flow { display: flex; flex-wrap: wrap; gap: 12px 20px; margin-top: 12px; align-items: flex-start; }
.h-steps { flex: 1 1 340px; list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.h-step { display: grid; grid-template-columns: 1.9em auto minmax(0, 1fr); align-items: center; gap: 10px; }
.h-step-n { width: 1.9em; height: 1.9em; border-radius: 50%; display: grid; place-items: center; font-size: 0.85rem; font-weight: 800; border: 1.5px solid var(--glass-muted); color: var(--glass-muted); }
.h-step[data-status='current'] .h-step-n { background: #0a84ff; border-color: #0a84ff; color: #ffffff; }
.h-step[data-status='done'] .h-step-n { background: #34c759; border-color: #34c759; color: #0b0d12; }
.h-step[data-status='current'] .h-act { font-weight: 800; }
.h-step-text { font-weight: 700; padding: 8px 0; }
.h-step-hint { color: var(--glass-muted); font-size: 0.85rem; }
.h-other { flex: 0 0 auto; display: flex; flex-direction: column; align-items: flex-start; gap: 8px; }
.h-other-head { color: var(--glass-muted); font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.06em; }
```

(`.h-step-n` is a plain span, not glass, so `background` is allowed there.)

- [ ] **Step 7: E2E assertions** — in `e2e/game.spec.ts`, in test step `'2. open clue with a buzz race'`, right after the first `await host.getByTestId('host-action-buzz').click()` (around line 89) add:

```ts
      await expect(host.getByTestId('step-buzz')).toHaveAttribute('data-status', 'done')
      await expect(host.getByTestId('step-judge')).toHaveAttribute('data-status', 'current')
      await expect(host.getByTestId('step-reveal')).toHaveAttribute('data-status', 'todo')
```

- [ ] **Step 8: Run everything**

Run: `export PATH="/opt/homebrew/opt/node@22/bin:$PATH" && npm run typecheck && npx vitest run && npm run build && npm run e2e`
Expected: typecheck clean; all unit tests pass; 3 e2e specs pass.

- [ ] **Step 9: Look at it** — with a throwaway Playwright script in the scratchpad (not committed), open a clue on the host page at 1440×900 and `/board?host=1` at 1920×1080 with the dock open, screenshot both, and check: steps numbered in order, current row blue, done rows green with ✓, «Інше» beside the steps on the host page and below them in the dock, no text overflow. Fix CSS if not.

- [ ] **Step 10: Commit**

```bash
git add web/src/host/StepList.tsx web/src/host/CluePanel.tsx web/src/host/FinalPanel.tsx web/src/host/host.css shared/src/i18n/host.ts e2e/game.spec.ts
git commit -m "feat(host): numbered step checklist in the clue and final panels

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Clear disabled look for every host button, refreshed screenshots

**Files:**
- Modify: `web/src/host/host.css` (the rule under `/* Disabled controls … */`, currently `.h-game .glass:disabled, .h-dock .glass:disabled, .h-teams .glass:disabled { … }`)
- Modify: `docs/screens/i18n/host-game-uk.png`, `docs/screens/i18n/host-dock-uk.png`; create `docs/screens/i18n/host-final-uk.png`

**Interfaces:**
- Consumes: `StepList` rows from Task 2 (done/current buttons are tinted glass, `data-tinted` attribute set by `Glass`).

- [ ] **Step 1: Replace the disabled rule** — in `web/src/host/host.css` replace the comment line and rule

```css
/* Disabled controls: flat (no rim or drop) with muted text; no opacity, so text keeps its contrast */
.h-game .glass:disabled, .h-dock .glass:disabled, .h-teams .glass:disabled { color: var(--glass-muted); box-shadow: inset 0 0 0 1.5px var(--rim-lo); }
```

with

```css
/* Disabled controls (host-step-checklist spec §3): see-through, dashed outline, muted text, not-allowed cursor.
   No opacity, so text keeps its contrast. Tinted glass (a done step) keeps its tint and stays solid. */
.host .glass:disabled:not([data-tinted]), .h-dock .glass:disabled:not([data-tinted]) {
  --a: 0%;
  color: var(--glass-muted);
  box-shadow: none;
  outline: 1.5px dashed var(--glass-muted);
  outline-offset: -1.5px;
  cursor: not-allowed;
}
```

`.host` is the host page root (`web/src/host/HostPage.tsx` line ~128) and covers the lobby, settings, teams, library and editor; `.h-dock` is the board dock. Check in the browser that a disabled button inside a tinted ancestor (e.g. ✓/✗ inside a player pill in the queue panel) still shows the dashed outline — the `:not([data-tinted])` applies to the button itself, not its ancestors, so it should.

- [ ] **Step 2: Check the look** — extend the throwaway scratchpad Playwright script from Task 2 (or write one): host page 1440×900 with an open clue after buzzers open (judge current, reveal available, «Повернути» etc.), and with a revealed clue (reveal done = green, buzz dashed); queue panel with a judged player (one of ✓/✗ disabled). Confirm at a glance: dashed = can't press, green ✓ = done, blue = current, normal glass = available. Check both the light and dark glass themes if the settings offer them.

- [ ] **Step 3: Re-take the screenshots** (same script, PNG at normal size, Ukrainian):
  - `docs/screens/i18n/host-game-uk.png` — host page 1440×900, open clue, buzzers open, one buzz in the queue
  - `docs/screens/i18n/host-dock-uk.png` — `/board?host=1` 1920×1080, dock open on the same clue
  - `docs/screens/i18n/host-final-uk.png` — host page 1440×900, final round after answers close (finalJudge current)

  Keep `docs/screens/i18n/` under 40 MB (`du -sh docs/screens/i18n`).

- [ ] **Step 4: Run everything**

Run: `export PATH="/opt/homebrew/opt/node@22/bin:$PATH" && npm run typecheck && npx vitest run && npm run build && npm run e2e`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add web/src/host/host.css docs/screens/i18n/host-game-uk.png docs/screens/i18n/host-dock-uk.png docs/screens/i18n/host-final-uk.png
git commit -m "feat(host): dashed, see-through disabled buttons; refresh host screenshots

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```
