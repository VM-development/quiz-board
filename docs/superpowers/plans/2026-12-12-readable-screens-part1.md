# Readable screens, part 1: foundation, host header and lobby Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give every screen three button levels and a calm host background, then rebuild the host header and the host lobby around "what do I do next".

**Architecture:** The `Glass` component gets a `level` and a `size` prop that map to data attributes; the colours come from `STATE_COLORS` in `shared/src/theme.ts` and are set as CSS variables by `GlassProvider`, like the existing ones. `GlassShell` gets a `calm` flag that dims the mesh and thickens panels on host screens. A small `Menu` component built on `<details>` holds rare actions. The host lobby moves into its own component.

**Tech Stack:** TypeScript, React 18 + Vite, plain CSS, vitest, Playwright. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-12-readable-screens-design.md`, build steps 1 and 2. Steps 3 to 7 (game control, library, editor and forms, TV board, phones) get their own plans after this part is built and looked at.

## Two corrections to the spec

- **Board status needs one server field.** `runtime.host.board` only exists after the board has reported a slow frame rate, so it cannot mean "a board is connected". This plan adds `runtime.host.boards`, the number of connected board screens (Task 3). It is the only server change.
- **Settings stay reachable during a game**, folded under the game controls, because the language field must show its "locked" state there (`e2e/i18n.spec.ts`). The spec's "settings are not shown during a game" becomes "settings are folded during a game".

## Global Constraints

- No new runtime dependency.
- Game rules, the reducer, keyboard shortcuts and the phone's timing code do not change.
- Every existing `data-testid` keeps its name. Tests that find elements by page structure move to a `data-testid` in the same task; the edits to existing tests are listed per task and are the only ones.
- Every new visible text goes into both `uk` and `en` in `shared/src/i18n/host.ts`, with keys starting `host.`.
- Glass tiers 1 to 3, the light theme and high contrast keep working: new colours are set through `--glass-surface`, `--a` and CSS variables, as the header comment of `web/src/glass/glass.css` requires. The one exception is the `quiet` level, which removes the surface and says why in a comment.
- Filled buttons keep text at 4.5:1 or better: their text colour comes from `onColorText`.
- Nothing on a host screen is smaller than 13 px; Correct and Wrong come in part 2.
- No commits, pushes or deploys unless the user asks.
- Node 22 in the shell: `export PATH="/opt/homebrew/opt/node@22/bin:$PATH"`. Unit tests: `npx vitest run <file>`. Types: `npm run typecheck`. Browser tests: `npm run build && npm run e2e`. Screenshots: `E2E_SHOTS="$TMPDIR/quiz-shots" npm run e2e -- <spec>`.

## File Structure

| File | Change | Responsibility |
|---|---|---|
| `shared/src/theme.ts` | modify | `STATE_COLORS.accent` |
| `shared/src/theme.test.ts` | modify | contrast of text on the three filled levels |
| `web/src/glass/GlassProvider.tsx` | modify | sets `--accent`, `--bad` and the three `--on-*` variables; `GlassShell` `calm` |
| `web/src/glass/Glass.tsx` | modify | `level`, `size` props |
| `web/src/glass/glass.css` | modify | level and size rules, calm rules |
| `web/src/ui/Menu.tsx` | create | the "⋯" menu |
| `web/src/ui/game.css` | modify | menu styles |
| `shared/src/protocol.ts`, `server/src/hub.ts` | modify | `runtime.host.boards` |
| `server/src/server.test.ts` | modify | test for `boards` |
| `shared/src/i18n/host.ts` | modify | new texts |
| `web/src/host/HostLobby.tsx` | create | join panel, players, "Ready?", folded buzzer timing |
| `web/src/host/ScoresPanel.tsx` | modify | `PlayersTable` rows with a menu |
| `web/src/host/SettingsForm.tsx` | modify | no heading of its own |
| `web/src/host/HostPage.tsx` | modify | header, calm shell, lobby, folded settings |
| `web/src/account/InvitePage.tsx` | modify | calm shell, `primary` submit |
| `web/src/account/SignInForm.tsx` | modify | `primary` submit |
| `web/src/app.css`, `web/src/host/host.css` | modify | header, lobby and fold styles |
| `e2e/online.spec.ts`, `e2e/accounts.spec.ts`, `e2e/i18n.spec.ts` | modify | selectors named per task |
| `e2e/lobby.spec.ts` | create | the new lobby in a browser |

---

### Task 1: Button levels, sizes and the calm background

**Files:**
- Modify: `shared/src/theme.ts:79`, `shared/src/theme.test.ts`
- Modify: `web/src/glass/GlassProvider.tsx` (the variables effect; `GlassShell`)
- Modify: `web/src/glass/Glass.tsx`
- Modify: `web/src/glass/glass.css`

**Interfaces:**
- Produces:
  - `STATE_COLORS = { good, bad, accent }`
  - CSS variables `--accent`, `--good`, `--bad`, `--on-accent`, `--on-good`, `--on-bad`
  - `Glass` props `level?: 'primary' | 'good' | 'bad' | 'quiet' | 'danger'` and `size?: 'big'`
  - `GlassShell` prop `calm?: boolean`

- [ ] **Step 1: Write the failing test**

Append to `shared/src/theme.test.ts` (it already imports from `./theme` and `./contrast`; add `STATE_COLORS` and `onColorText` to the `./theme` import if they are missing):

```ts
describe('filled button levels', () => {
  for (const [name, hex] of Object.entries(STATE_COLORS)) {
    it(`${name}: the text on a filled button reaches 4.5:1`, () => {
      expect(contrastRatio(hexToRgb(onColorText(hex)), hexToRgb(hex))).toBeGreaterThanOrEqual(4.5)
    })
  }
  it('has an accent for the main action', () => {
    expect(STATE_COLORS.accent).toMatch(/^#[0-9a-f]{6}$/)
  })
})
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx vitest run shared/src/theme.test.ts`
Expected: FAIL: "has an accent for the main action" gets `undefined`.

- [ ] **Step 3: The colour**

`shared/src/theme.ts`:

```ts
/** Filled buttons: green and red only for judging an answer, the accent for the one main action of a screen. */
export const STATE_COLORS = { good: '#1f9d55', bad: '#e25252', accent: '#4f8cff' } as const
```

- [ ] **Step 4: Run the test**

Run: `npx vitest run shared/src/theme.test.ts`
Expected: PASS. If a colour misses 4.5:1 with both black and white text, darken or lighten that colour by one step and say so in the report; do not weaken the test.

- [ ] **Step 5: Variables in `GlassProvider`**

`web/src/glass/GlassProvider.tsx`: add `onColorText` to the import from `@quiz/shared`, and replace the line `root.style.setProperty('--good', STATE_COLORS.good)` with:

```ts
    for (const [name, hex] of Object.entries(STATE_COLORS)) {
      root.style.setProperty(`--${name}`, hex)
      root.style.setProperty(`--on-${name}`, onColorText(hex))
    }
```

`GlassShell` gets the flag:

```tsx
/** Page wrapper: glass provider + the moving mesh content layer. `?fps=1` shows the frame overlay anywhere. */
export function GlassShell(props: {
  settings?: GlassSettings | null
  maxTier?: Tier
  palette?: Palette
  onStepDown?: (tier: Tier, fps: number) => void
  /** Host screens: the colour fields are dimmed and panels are more opaque, so controls read clearly. */
  calm?: boolean
  children: ReactNode
}) {
  const fps = useMemo(() => new URLSearchParams(location.search).get('fps') === '1', [])
  useEffect(() => {
    if (!props.calm) return
    document.documentElement.dataset.calm = ''
    return () => void delete document.documentElement.dataset.calm
  }, [props.calm])
```

The rest of `GlassShell` is unchanged.

- [ ] **Step 6: `Glass` props**

`web/src/glass/Glass.tsx`: add to `GlassProps`:

```tsx
  /** How loud a button is. One `primary` per screen; `good`/`bad` only for judging; `quiet` and `danger` for rare actions. */
  level?: 'primary' | 'good' | 'bad' | 'quiet' | 'danger'
  /** `big`: the main action of a screen. */
  size?: 'big'
```

Destructure `level` and `size` next to `pressable`, and add two attributes to the tag, after `data-tinted`:

```tsx
      data-level={level}
      data-size={size}
```

- [ ] **Step 7: Styles**

`web/src/glass/glass.css`. Put this block directly above the line `/* Motion: liquid press */`, so the `:disabled` rule after it still wins:

```css
/* Button levels (readable-screens spec): one filled main action per screen; green and red only for judging. */
.glass[data-level='primary'] { --glass-surface: var(--accent); --a: 100%; --sheen: transparent; color: var(--on-accent); }
.glass[data-level='good'] { --glass-surface: var(--good); --a: 100%; --sheen: transparent; color: var(--on-good); }
.glass[data-level='bad'] { --glass-surface: var(--bad); --a: 100%; --sheen: transparent; color: var(--on-bad); }
.glass[data-level='danger'] { color: var(--bad); }
/* quiet: no surface at all. The one place that sets background and backdrop-filter directly: a quiet button must not
   show as a blurred patch (tier 2) or a solid block (tier 1). */
.glass[data-level='quiet'], :root[data-glass-tier] .glass[data-level='quiet'] {
  background: none; box-shadow: none; -webkit-backdrop-filter: none; backdrop-filter: none; color: var(--glass-muted);
}
.glass[data-level='quiet']:hover:not(:disabled) { color: var(--glass-text); background: color-mix(in srgb, var(--glass-text) 10%, transparent); }
.glass--button[data-size='big'] { padding: 16px 30px; font-size: 1.2rem; min-height: 52px; }

/* Calm (host screens): dimmer colour fields, more opaque panels. */
:root[data-calm] .mesh .blob { opacity: 0.28; }
:root[data-calm][data-theme='light'] .mesh .blob { opacity: 0.22; }
:root[data-calm] .glass--panel, :root[data-calm] .glass--card { --a: 88%; }
```

- [ ] **Step 8: Use the levels where they are obvious**

- `web/src/account/SignInForm.tsx`: the submit button gets `level="primary"`.
- `web/src/account/InvitePage.tsx`: the submit button gets `level="primary"`, and `<GlassShell settings={undefined} palette={PALETTES[0]}>` gets `calm`.
- `web/src/host/HostPage.tsx`: the `shell` helper's `<GlassShell ...>` gets `calm`.

- [ ] **Step 9: Run the checks**

Run: `npm run typecheck && npx vitest run && npm run build && npm run e2e`
Expected: 0 failed. No test changes.

---

### Task 2: The "⋯" menu

**Files:**
- Create: `web/src/ui/Menu.tsx`
- Modify: `web/src/ui/game.css`

**Interfaces:**
- Produces: `Menu({ label, text?, testId?, children })`. `label` is the accessible name; `text` is what the closed menu shows (default "⋯"); children are plain `<button>` and `<select>` elements.

It has no test of its own; Task 5 uses it in a browser test.

- [ ] **Step 1: Create `web/src/ui/Menu.tsx`**

```tsx
import { useEffect, useRef, type ReactNode } from 'react'

/** Rare actions folded behind one control, on <details>. Closes on a click outside, on Escape, and after a button in it is used. */
export function Menu({ label, text = '⋯', testId, children }: { label: string; text?: ReactNode; testId?: string; children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    const close = (e: Event) => {
      const d = ref.current
      if (!d?.open) return
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !d.contains(e.target as Node)) d.open = false
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', close)
    }
  }, [])
  return (
    <details className="menu" ref={ref}>
      <summary aria-label={label} data-testid={testId}>
        {text}
      </summary>
      <div
        className="menu-items"
        onClick={(e) => {
          if ((e.target as HTMLElement).closest('button') && ref.current) ref.current.open = false
        }}
      >
        {children}
      </div>
    </details>
  )
}
```

- [ ] **Step 2: Styles, appended to `web/src/ui/game.css`**

```css
/* "⋯" menu (Menu.tsx) */
.menu { position: relative; display: inline-block; }
.menu > summary { list-style: none; cursor: pointer; padding: 8px 14px; border-radius: 999px; color: var(--glass-muted); font-weight: 700; user-select: none; }
.menu > summary::-webkit-details-marker { display: none; }
.menu > summary:hover, .menu[open] > summary { color: var(--glass-text); background: color-mix(in srgb, var(--glass-text) 12%, transparent); }
.menu > summary:focus-visible { outline: 3px solid var(--glass-text); outline-offset: 2px; }
.menu-items {
  position: absolute; right: 0; top: calc(100% + 6px); z-index: 20; min-width: 210px; display: grid; gap: 2px; padding: 6px;
  border-radius: 16px; background: var(--glass-base); box-shadow: inset 0 0 0 1px var(--rim-lo), var(--drop); text-align: left;
}
.menu-items button, .menu-items select {
  appearance: none; border: 0; background: none; color: var(--glass-text); font: inherit; font-weight: 600; text-align: left;
  width: 100%; padding: 10px 12px; border-radius: 10px; cursor: pointer;
}
.menu-items button:hover:not(:disabled), .menu-items select:hover:not(:disabled) { background: color-mix(in srgb, var(--glass-text) 12%, transparent); }
.menu-items button:disabled, .menu-items select:disabled { color: var(--glass-muted); cursor: default; }
.menu-items .danger { color: var(--bad); }
/* each glass surface is its own stacking context: lift the one whose menu is open above the panels after it */
.glass:has(.menu[open]) { z-index: 5; }
```

- [ ] **Step 3: Typecheck**

Run: `npm run typecheck`
Expected: PASS.

---

### Task 3: The host learns how many boards are connected

**Files:**
- Modify: `shared/src/protocol.ts` (the `host` block of `Runtime`)
- Modify: `server/src/hub.ts` (`runtime()`)
- Test: `server/src/server.test.ts`

**Interfaces:**
- Produces: `Runtime.host.boards: number`.

- [ ] **Step 1: Write the failing test**

Add to `server/src/server.test.ts`, inside the first `describe` that uses `host(s)` from `./testServer` (add `SimClient` to that import if it is missing):

```ts
  it('tells the host how many board screens are connected', async () => {
    const s = await boot()
    const h = await host(s)
    expect((await h.next('view', (m) => m.runtime.host?.boards === 0)).runtime.host?.boards).toBe(0)
    const b = await SimClient.open(s.port)
    b.send({ type: 'hello', v: 1, role: 'board' }, 0)
    await b.next('welcome')
    await h.next('view', (m) => m.runtime.host?.boards === 1)
    b.ws.close()
    await h.next('view', (m) => m.runtime.host?.boards === 0)
  })
```

If that file has no `boot` from `useServer()` in scope at that point, put the test in `server/src/library.test.ts`, which has `boot`, `host` and `SimClient`.

- [ ] **Step 2: Run it to see it fail**

Run: `npx vitest run server/src/server.test.ts`
Expected: FAIL: timed out waiting for a view with `boards === 0`.

- [ ] **Step 3: Implement**

`shared/src/protocol.ts`, in `Runtime.host`, after `board`:

```ts
    /** How many board screens are connected right now (a board opened by the host with `?host=1` is not counted). */
    boards: number
```

`server/src/hub.ts`, in `runtime()`, after `board: this.boardHealth,`:

```ts
        boards: [...this.clients.values()].filter((x) => x.role === 'board').length,
```

- [ ] **Step 4: Run the tests**

Run: `npm run typecheck && npx vitest run`
Expected: PASS. A board's hello and its close already broadcast to hosts, so no other change is needed.

---

### Task 4: The host header

**Files:**
- Modify: `shared/src/i18n/host.ts`
- Modify: `web/src/host/HostPage.tsx` (the `<header>` and the tabs panel)
- Modify: `web/src/app.css` (`.host-bar` rules)
- Modify: `e2e/online.spec.ts:34`, `e2e/accounts.spec.ts`

**Interfaces:**
- Consumes: `Menu` (Task 2), `runtime.host.boards` (Task 3).
- Produces: test ids `host-room` (the room code), `host-open-board` (the link), `host-me` (the account menu's summary text). The tab buttons keep `tab-play`, `tab-edit`, `tab-library`. `host-action-start` and `host-new-room` leave the header; Task 5 puts them in the lobby.

- [ ] **Step 1: Texts**

`shared/src/i18n/host.ts`, in `uk` after `'host.room'`:

```ts
    'host.state.lobby': 'Очікування гравців',
    'host.state.playing': 'Гра триває',
    'host.boardOn': 'Табло підключено',
    'host.account': 'Обліковий запис',
```

and in `en` after `'host.room'`:

```ts
    'host.state.lobby': 'Lobby',
    'host.state.playing': 'Playing',
    'host.boardOn': 'Board connected',
    'host.account': 'Account',
```

- [ ] **Step 2: The header**

`web/src/host/HostPage.tsx`: import `Menu` from `'../ui/Menu'`. Replace everything from `<Glass variant="panel" as="header" hero className="host-bar">` through the closing tag of the tabs panel (`</Glass>` after the `.map` over `['play', 'edit', 'library']`) with:

```tsx
      <Glass variant="panel" as="header" hero className="host-bar">
        <h1>{s.view.game.title}</h1>
        <span className="h-chip">
          {T(state.phase === 'lobby' ? 'host.state.lobby' : 'host.state.playing')} · {T('host.room')} <b data-testid="host-room">{rt.roomCode}</b>
        </span>
        <nav className="host-tabs" aria-label={T('host.sections')}>
          {(['play', 'edit', 'library'] as const).map((k) => (
            <button key={k} type="button" aria-pressed={tab === k} data-testid={`tab-${k}`} onClick={() => setTab(k)}>
              {T(`host.tab.${k}`)}
            </button>
          ))}
        </nav>
        <span className="grow" />
        {rt.host.boards > 0 && (
          <span className="h-chip on" data-testid="host-board-on">
            <span className="dot good" /> {T('host.boardOn')}
          </span>
        )}
        {board && (
          <Glass variant="pill" as="span" className="h-health" title={T('host.boardHealthHint')}>
            {T('host.boardHealth', { tier: board.tier, fps: Math.round(board.fps) })}
          </Glass>
        )}
        <a className="h-link" data-testid="host-open-board" href={`/board?room=${rt.roomCode}`} target="_blank" rel="noreferrer">
          {T('host.openBoard')}
        </a>
        {me && (
          <Menu label={T('host.account')} text={<><span data-testid="host-me">{me.name}</span> ▾</>}>
            {me.role === 'admin' && (
              <button type="button" data-testid="host-invite" onClick={() => void api.invite().then(({ link }) => window.prompt(T('host.invitePrompt'), link), () => {})}>
                {T('host.invite')}
              </button>
            )}
            <button type="button" data-testid="host-signout" onClick={() => void api.logout().then(() => location.reload())}>
              {T('host.signOut')}
            </button>
          </Menu>
        )}
      </Glass>
```

`rt.host` is known to be set here (the early return above checks `s.runtime?.host`); if TypeScript does not narrow `rt.host`, use `s.runtime.host.boards`.

- [ ] **Step 3: Styles**

`web/src/app.css`: replace the three lines `.host-bar { ... }`, `.host-bar h1 { ... }` and `.host-me { ... }` with:

```css
.host-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 16px; padding: 14px 20px; }
.host-bar h1 { font-size: 1.25rem; margin: 0; }
.host-bar .grow { flex: 1; }
.h-chip { display: inline-flex; align-items: center; gap: 6px; padding: 5px 12px; border-radius: 999px; font-size: 0.85rem; font-weight: 600; box-shadow: inset 0 0 0 1px var(--rim-lo); }
.h-chip.on { color: var(--good); box-shadow: inset 0 0 0 1px var(--good); }
.h-link { color: var(--glass-text); font-weight: 700; }
.host-tabs { display: inline-flex; gap: 3px; padding: 3px; border-radius: 999px; box-shadow: inset 0 0 0 1px var(--rim-lo); }
.host-tabs button { border: 0; background: none; color: var(--glass-muted); font: inherit; font-weight: 700; padding: 8px 16px; border-radius: 999px; cursor: pointer; }
.host-tabs button[aria-pressed='true'] { background: var(--glass-text); color: var(--glass-base); }
.host-tabs button:focus-visible { outline: 3px solid var(--glass-text); outline-offset: 2px; }
```

Remove any `.host-tabs` rule in `web/src/host/host.css` that styled the old tabs panel (`grep -n "host-tabs" web/src/host/host.css web/src/app.css`).

- [ ] **Step 4: Tests that used the old structure**

- `e2e/online.spec.ts:34`: `host.locator('.host-bar b')` becomes `host.getByTestId('host-room')`.
- `e2e/accounts.spec.ts`:
  - `roomOf` becomes `async (page: Page) => (await page.getByTestId('host-room').textContent())!.trim()`.
  - Before `await admin.getByTestId('host-invite').click()` add `await admin.getByTestId('host-me').click()` (the menu must be open).
  - Before `await ben.getByTestId('host-signout').click()` add `await ben.getByTestId('host-me').click()`.
  - `ben.locator('.host-bar a').first()` becomes `ben.getByTestId('host-open-board')`.

- [ ] **Step 5: Run the checks**

Run: `grep -rn "host.title\|Quiz Board · host" e2e web/src | grep -v i18n` and move any test that expected the old `<h1>` text to the game title. Then: `npm run typecheck && npm run build && npm run e2e`
Expected: every spec passes except those that click `host-action-start` or `host-new-room`: those two controls return in Task 5. If you execute tasks strictly one at a time, keep both in the header until Task 5 Step 3 moves them.

---

### Task 5: The host lobby

**Files:**
- Modify: `shared/src/i18n/host.ts`
- Create: `web/src/host/HostLobby.tsx`
- Modify: `web/src/host/ScoresPanel.tsx` (`PlayersTable`)
- Modify: `web/src/host/SettingsForm.tsx` (remove its heading)
- Modify: `web/src/host/HostPage.tsx` (the lobby branch, the settings fold)
- Modify: `web/src/app.css`, `web/src/host/host.css`
- Modify: `e2e/i18n.spec.ts`, `e2e/accounts.spec.ts`
- Create: `e2e/lobby.spec.ts`

**Interfaces:**
- Consumes: `Glass` levels (Task 1), `Menu` (Task 2), `runtime.host.boards` (Task 3).
- Produces: `HostLobby({ view, rt, send, problems, onStart, accounts })`; test ids `host-join-link`, `host-copy-link`, `host-ready`, `host-settings-toggle`, `player-menu-<id>`; `host-action-start` and `host-new-room` now live here.

- [ ] **Step 1: Write the failing browser test**

Create `e2e/lobby.spec.ts`:

```ts
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { startServer, type RunningServer } from '../server/src/main'
import { iPhone, shooter, webDir, writeSettings } from './helpers'

/** The host lobby: how players join, who has joined, and whether the game is ready to start. */

const shot = shooter()

test('the host lobby shows how to join, folds rare actions into a menu, and says what is not ready', async ({ browser }) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'quiz-e2e-'))
  writeSettings(dataDir, { language: 'en' })
  const srv: RunningServer = await startServer({ dataDir, webDir, port: 0, captive: false })
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'])
    const host = await ctx.newPage()
    await host.goto(`http://127.0.0.1:${srv.port}/host`)

    // 1: how players join
    const link = host.getByTestId('host-join-link')
    await expect(link).toContainText(`/play?room=${srv.hub.session.roomCode}`)
    await host.getByTestId('host-copy-link').click()
    await expect(host.getByTestId('host-copy-link')).toHaveText('Copied')
    expect(await host.evaluate(() => navigator.clipboard.readText())).toBe(srv.hub.joinUrl())

    // 3: not ready yet, and it says why; starting is still possible
    const ready = host.getByTestId('host-ready')
    await expect(ready).toContainText('Nobody has joined yet')
    await expect(ready).toContainText('The board is not open')
    await expect(host.getByTestId('host-board-on')).toHaveCount(0)

    // a board and a phone connect: the checklist turns
    const board = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage()
    await board.goto(`http://127.0.0.1:${srv.port}/board`)
    await expect(host.getByTestId('host-board-on')).toBeVisible()
    await expect(ready).toContainText('The board is open')
    const phone = await (await browser.newContext({ ...iPhone })).newPage()
    await phone.goto(srv.hub.joinUrl().replace(/^http:\/\/[^/]+/, `http://127.0.0.1:${srv.port}`))
    await phone.getByLabel('Your name').fill('Anna')
    await phone.getByRole('button', { name: 'Join', exact: true }).click()
    await expect(ready).toContainText('Everyone is connected')
    await shot(host, 'host-lobby-ready')

    // 2: rare actions sit in the row's menu
    const anna = srv.hub.state.players[0]!.id
    host.once('dialog', (d) => void d.accept())
    await host.getByTestId(`player-menu-${anna}`).click()
    await host.getByRole('button', { name: 'Kick' }).click()
    await expect.poll(() => srv.hub.state.players.length).toBe(0)

    // the main action is the big start button, in the Ready panel
    await expect(ready.getByTestId('host-action-start')).toBeVisible()
    expect((await ready.getByTestId('host-action-start').boundingBox())!.height).toBeGreaterThanOrEqual(52)
  } finally {
    await srv.close()
    rmSync(dataDir, { recursive: true, force: true })
  }
})
```

- [ ] **Step 2: Texts**

`shared/src/i18n/host.ts`, in `uk` after `'host.account'`:

```ts
    'host.joinHere': '1 · Гравці приєднуються тут',
    'host.copyLink': 'Копіювати посилання',
    'host.copied': 'Скопійовано',
    'host.playersStep': '2 · Гравці',
    'host.more': 'Дії для {name}',
    'host.readyStep': '3 · Готові?',
    'host.ready.noProblems': 'У вікторині немає проблем',
    'host.ready.boardOpen': 'Табло відкрито',
    'host.ready.boardClosed': 'Табло не відкрито',
    'host.ready.allOnline': 'Усі підключені',
    'host.ready.offline': 'Не підключені: {names}',
    'host.ready.nobody': 'Ще ніхто не приєднався',
    'host.testBuzzers': 'Спершу перевірити кнопки',
    'host.buzzerTiming': 'Затримки кнопок (для діагностики)',
```

and in `en` after `'host.account'`:

```ts
    'host.joinHere': '1 · Players join here',
    'host.copyLink': 'Copy link',
    'host.copied': 'Copied',
    'host.playersStep': '2 · Players',
    'host.more': 'More for {name}',
    'host.readyStep': '3 · Ready?',
    'host.ready.noProblems': 'The quiz has no problems',
    'host.ready.boardOpen': 'The board is open',
    'host.ready.boardClosed': 'The board is not open',
    'host.ready.allOnline': 'Everyone is connected',
    'host.ready.offline': 'Not connected: {names}',
    'host.ready.nobody': 'Nobody has joined yet',
    'host.testBuzzers': 'Test the buzzers first',
    'host.buzzerTiming': 'Buzzer timing (for troubleshooting)',
```

- [ ] **Step 3: Create `web/src/host/HostLobby.tsx`**

```tsx
import { useState } from 'react'
import { tp, type HostView, type Runtime } from '@quiz/shared'
import { Glass } from '../glass/Glass'
import { useT } from '../i18n'
import { Qr } from '../ui/Qr'
import { BuzzerTest } from './BuzzerTest'
import type { Send } from './CluePanel'
import { PlayersTable } from './ScoresPanel'
import { TeamsPanel } from './TeamsPanel'

/** The lobby in three steps: how players join, who has joined, and whether the game is ready to start. */
export function HostLobby({
  view,
  rt,
  send,
  problems,
  onStart,
  accounts,
}: {
  view: HostView
  rt: Runtime
  send: Send
  problems: number
  onStart: () => void
  /** Accounts on: the host can ask for a new room code. */
  accounts: boolean
}) {
  const { lang, t } = useT()
  const { state } = view
  const [copied, setCopied] = useState(false)
  const [showTest, setShowTest] = useState(false)
  const copy = () =>
    void navigator.clipboard.writeText(rt.joinUrl).then(
      () => {
        setCopied(true)
        window.setTimeout(() => setCopied(false), 2000)
      },
      () => window.prompt(t('host.copyLink'), rt.joinUrl), // no clipboard access (plain http from another device): show it to copy by hand
    )
  const offline = state.players.filter((p) => !rt.connected.includes(p.id)).map((p) => p.name)
  const checks: { ok: boolean; text: string }[] = [
    { ok: problems === 0, text: problems === 0 ? t('host.ready.noProblems') : tp(lang, 'host.problems', problems) },
    { ok: (rt.host?.boards ?? 0) > 0, text: t((rt.host?.boards ?? 0) > 0 ? 'host.ready.boardOpen' : 'host.ready.boardClosed') },
    state.players.length === 0
      ? { ok: false, text: t('host.ready.nobody') }
      : { ok: offline.length === 0, text: offline.length === 0 ? t('host.ready.allOnline') : t('host.ready.offline', { names: offline.join(', ') }) },
  ]

  return (
    <div className="h-lobby">
      <Glass variant="panel" as="section" className="h-join">
        <span className="h-label">{t('host.joinHere')}</span>
        <div className="qr h-qr">
          <Qr text={rt.joinUrl} size={200} />
        </div>
        <div className="h-code">{rt.roomCode}</div>
        <div className="h-joinlink" data-testid="host-join-link">
          {rt.joinUrl}
        </div>
        <div className="h-row">
          <Glass variant="button" as="button" pressable data-testid="host-copy-link" onClick={copy}>
            {copied ? t('host.copied') : t('host.copyLink')}
          </Glass>
          {accounts && (
            <Glass variant="button" as="button" level="quiet" data-testid="host-new-room" onClick={() => window.confirm(t('host.newRoomConfirm')) && send({ type: 'newRoom' })}>
              {t('host.newRoom')}
            </Glass>
          )}
        </div>
      </Glass>

      <div className="h-lobby-main">
        <Glass variant="panel" as="section">
          <h2>
            {t('host.playersStep')} <span className="muted">({state.players.length})</span>
          </h2>
          <PlayersTable state={state} rt={rt} send={send} />
        </Glass>
        {view.game.settings.teamMode && <TeamsPanel state={state} send={send} />}

        <Glass variant="panel" as="section" className="h-ready" data-testid="host-ready">
          <h2>{t('host.readyStep')}</h2>
          <ul className="h-checks">
            {checks.map((c) => (
              <li key={c.text} className={c.ok ? 'ok' : 'todo'}>
                <span aria-hidden="true">{c.ok ? '✓' : '!'}</span> {c.text}
              </li>
            ))}
          </ul>
          <div className="h-row">
            <Glass variant="button" as="button" pressable hero level="primary" size="big" data-testid="host-action-start" onClick={onStart}>
              {t('host.start')}
            </Glass>
            {!rt.buzzTest && (
              <Glass variant="button" as="button" level="quiet" onClick={() => send({ type: 'buzzTest', action: 'on' })}>
                {t('host.testBuzzers')}
              </Glass>
            )}
          </div>
        </Glass>

        <details className="h-fold" open={showTest || !!rt.buzzTest} onToggle={(e) => setShowTest(e.currentTarget.open)}>
          <summary>{t('host.buzzerTiming')}</summary>
          <BuzzerTest state={state} rt={rt} send={send} />
        </details>
      </div>
    </div>
  )
}
```

If `Glass` rejects `data-testid` on a `section`, it does not: `GlassProps` extends `HTMLAttributes`, and the rest props are spread. If `tp` is not exported from `@quiz/shared` under that name, use the `tp` that `useT()` returns (`const { t, tp } = useT()` and `tp('host.problems', problems)`), as `Editor.tsx` does.

- [ ] **Step 4: Player rows with a menu**

`web/src/host/ScoresPanel.tsx`: import `Menu` from `'../ui/Menu'`. In `PlayersTable`, delete the `btn` helper and replace the `<table className="players-table">…</table>` block with:

```tsx
      <ul className="h-players">
        {state.players.map((p, i) => {
          const h = health(rt, p.id)
          return (
            <li key={p.id}>
              <select
                aria-label={t('host.colourFor', { name: p.name })}
                className="swatch-select"
                style={{ '--c': p.color } as CSSProperties}
                value={p.color}
                onChange={(e) => cmd({ type: 'playerColor', playerId: p.id, color: e.target.value })}
              >
                {[...new Set([p.color, ...PLAYER_COLORS])].map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <b className="name">
                {i + 1}. {p.name}
              </b>
              <span className="h-state">
                <span className={`dot ${h.cls}`} /> {t(h.label, { n: h.ms ?? '' })}
              </span>
              <Menu label={t('host.more', { name: p.name })} testId={`player-menu-${p.id}`}>
                <button type="button" disabled={i === 0} onClick={() => move(i, -1)}>
                  {t('host.moveUp')}
                </button>
                <button type="button" disabled={i === ids.length - 1} onClick={() => move(i, 1)}>
                  {t('host.moveDown')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const name = window.prompt(t('host.renamePrompt', { name: p.name }), p.name)
                    if (name && name.trim() !== p.name) cmd({ type: 'playerRename', playerId: p.id, name: name.trim() })
                  }}
                >
                  {t('host.rename')}
                </button>
                <select
                  className="h-merge"
                  aria-label={t('host.mergeLabel', { name: p.name })}
                  value=""
                  disabled={state.players.length < 2}
                  onChange={(e) => {
                    const into = state.players.find((x) => x.id === e.target.value)
                    if (into && window.confirm(t('host.mergeConfirm', { from: p.name, into: into.name })))
                      cmd({ type: 'playerMerge', from: p.id, into: into.id })
                  }}
                >
                  <option value="">{t('host.mergeInto')}</option>
                  {state.players
                    .filter((x) => x.id !== p.id)
                    .map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                </select>
                <button
                  type="button"
                  className="danger"
                  onClick={() => {
                    if (window.confirm(t('host.kickConfirm', { name: p.name }))) cmd({ type: 'playerKick', playerId: p.id })
                  }}
                >
                  {t('host.kick')}
                </button>
              </Menu>
            </li>
          )
        })}
      </ul>
```

The line `{state.players.length === 0 && <p className="muted">…</p>}` after it stays. Remove the `Glass` import from `ScoresPanel.tsx` only if nothing else in the file uses it.

- [ ] **Step 5: Settings lose their own heading**

`web/src/host/SettingsForm.tsx`: delete the line `<h2>{t('host.settings')}</h2>`. The fold in the next step shows that title.

- [ ] **Step 6: `HostPage` uses the lobby and folds the settings**

`web/src/host/HostPage.tsx`: import `HostLobby` from `'./HostLobby'`; the imports of `BuzzerTest`, `PlayersTable` and `TeamsPanel` go if nothing else uses them. Replace the lobby branch

```tsx
      ) : state.phase === 'lobby' ? (
        <>
          …
        </>
      ) : (
```

with

```tsx
      ) : state.phase === 'lobby' ? (
        <HostLobby view={s.view} rt={rt} send={s.send} problems={problems} onStart={() => (problems ? setConfirmStart(true) : start())} accounts={!!s.runtime.imageBase} />
      ) : (
```

and the settings line with

```tsx
      {tab === 'play' && (
        <Glass variant="panel" as="section">
          <details className="h-fold">
            <summary data-testid="host-settings-toggle">
              <h2>{T('host.settings')}</h2>
            </summary>
            <SettingsForm host={s.runtime.host} phase={state.phase} send={s.send} ownServer={!s.runtime.imageBase} />
          </details>
        </Glass>
      )}
```

`SettingsForm` returns a `Glass` panel of its own: change its outer element to `<form className="settings" ...>` (a plain form) so there is no panel inside a panel. In the "start anyway" confirmation panel, the first button gets `level="primary"`.

- [ ] **Step 7: Styles**

Append to `web/src/host/host.css`:

```css
/* Lobby: join here, players, ready */
.h-lobby { display: grid; grid-template-columns: minmax(280px, 340px) minmax(0, 1fr); gap: 24px; align-items: start; }
.h-lobby-main { display: grid; gap: 24px; }
.h-join { display: grid; gap: 12px; justify-items: center; text-align: center; }
.h-label { font-size: 0.8rem; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--glass-muted); }
.h-qr { width: 200px; height: 200px; padding: 10px; border-radius: 16px; }
.h-code { font: 800 2.1rem/1 ui-monospace, SFMono-Regular, Menlo, monospace; letter-spacing: 0.14em; }
.h-joinlink { font: 600 0.85rem/1.3 ui-monospace, SFMono-Regular, Menlo, monospace; color: var(--glass-muted); word-break: break-all; }
.h-row { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.h-join .h-row { justify-content: center; }
.h-players { list-style: none; margin: 12px 0 0; padding: 0; display: grid; gap: 8px; }
.h-players li { display: flex; align-items: center; gap: 12px; padding: 8px 12px; border-radius: 14px; box-shadow: inset 0 0 0 1px var(--rim-lo); }
.h-players .name { font-size: 1.05rem; }
.h-players .h-state { color: var(--glass-muted); font-size: 0.9rem; }
.h-players .menu { margin-left: auto; }
.h-ready { display: grid; gap: 14px; }
.h-ready h2, .h-lobby h2 { margin: 0; font-size: 1.15rem; }
.h-checks { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; font-weight: 600; }
.h-checks li span { display: inline-grid; place-items: center; width: 22px; height: 22px; margin-right: 8px; border-radius: 50%; font-weight: 800; font-size: 0.8rem; }
.h-checks .ok span { background: var(--good); color: var(--on-good); }
.h-checks .todo span { box-shadow: inset 0 0 0 2px #f5c542; color: #f5c542; }
.h-fold > summary { cursor: pointer; list-style: none; display: flex; justify-content: space-between; align-items: center; font-weight: 700; }
.h-fold > summary::-webkit-details-marker { display: none; }
.h-fold > summary::after { content: '▸'; color: var(--glass-muted); }
.h-fold[open] > summary::after { content: '▾'; }
.h-fold > summary h2 { margin: 0; font-size: 1.15rem; }
.h-fold[open] > summary { margin-bottom: 16px; }
@media (max-width: 900px) { .h-lobby { grid-template-columns: 1fr; } }
```

In `web/src/app.css` the `.players-table` rules stay: `TeamsPanel` still uses that table. The `.h-merge` rule in `host.css` (line 84) becomes `.menu-items .h-merge { margin: 0; }`.

- [ ] **Step 8: Tests that need the settings open**

- `e2e/i18n.spec.ts`: directly before the first use of `host.getByTestId('host-language')` (line 26), add `await host.getByTestId('host-settings-toggle').click()`. The fold stays open for the rest of the test, also after the game starts.
- `e2e/accounts.spec.ts`: directly before `await ben.getByTestId('host-language').selectOption('en')`, add `await ben.getByTestId('host-settings-toggle').click()`.

- [ ] **Step 9: Run everything**

Run: `npm run typecheck && npx vitest run && npm run build && npm run e2e`
Expected: 0 failed; 10 browser tests (9 before plus `lobby.spec.ts`).

- [ ] **Step 10: Look at it, in both languages**

Run: `E2E_SHOTS="$TMPDIR/quiz-shots" npm run e2e -- lobby.spec.ts game.spec.ts accounts.spec.ts` and open the screenshots ending in `host-lobby-ready.png`, `host-lobby.png` (Ukrainian or English as the spec sets it) and `accounts-admin-lobby.png` (Ukrainian, with the account menu). Check, and fix in CSS if not:

- the header is one row at 1440 px in English and in Ukrainian;
- the QR code, room code and link are readable and the link does not overflow its panel;
- "Start game" is the only filled blue button on the screen;
- an open "⋯" menu is not covered by the panel below it;
- the colour glow is visibly dimmer than on the board.

- [ ] **Step 11: Report**

Tell the user what changed, the test counts, show the three screenshots, and say that nothing is committed or deployed. Ask whether to go on with part 2 (the game screen).
