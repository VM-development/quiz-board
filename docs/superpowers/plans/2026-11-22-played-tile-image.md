# Played Tile Image Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The host uploads one image in the game settings. Every played tile on the TV grid then shows it, small and centred.

**Architecture:**
- An optional `settings.playedImage` (`images/<file>` ref) is added to the game.
- `imageRefs` picks it up, so zip export/import and the API's image checks cover it.
- The public grid view copies it.
- The editor's settings form uploads it with the existing `ImageField`.
- The board `Grid` draws it inside played tiles.

**Tech Stack:** TypeScript, zod, React 18, Vite, vitest, Playwright (installed Chrome).

Spec: `docs/superpowers/specs/2026-11-22-played-tile-image-design.md`.

## Global Constraints

- Node 22: run `export PATH="/opt/homebrew/opt/node@22/bin:$PATH"` before any npm/npx command (Node 18 breaks the tests).
- Playwright uses the installed Chrome (`channel: 'chrome'`); never run `npx playwright install`.
- Glass rule (`web/src/glass/glass.css` line 1): customise glass only through `--glass-surface`, `--a`, `--r`, `--player`. Never put background, opacity, filter, backdrop-filter or mask on glass or its ancestors.
- `playedImage` is optional with no default. Old games without it must load unchanged. When unset, the key is absent (not `undefined`, not `null`) in settings and in the grid view.
- New i18n text goes through `shared/src/i18n/editor.ts`, with identical keys in `uk` and `en`:
  - uk «Зображення на зіграних клітинках»;
  - en "Image on played tiles".
- The tile image is decorative: `alt=""`, and the tile keeps its `aria-label` (`board.played`).
- Image CSS: `height: 60%; max-width: 80%; object-fit: contain;` centred in the tile.
- Out of scope: `web/src/host/HostGrid.tsx`, phones, per-clue tile images.
- No emojis in files. Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Done when: `npm run typecheck`, `npx vitest run`, `npm run build` and `npm run e2e` pass.

---

### Task 1: Data, view and API (shared + server)

**Files:**
- Modify: `shared/src/types.ts` (`SettingsSchema`, ~line 48)
- Modify: `shared/src/game.ts:27-31` (`imageRefs`)
- Modify: `shared/src/view.ts` (`Grid` interface ~line 12, `grid()` ~line 96)
- Modify: `shared/src/edit.ts:134-135` (`updateSettings`)
- Test: `shared/src/edit.test.ts`, `shared/src/view.test.ts`, `server/src/api.test.ts`

**Interfaces:**
- Produces:
  - `Settings['playedImage']`: `string | undefined` (optional key).
  - `Grid['playedImage']`: `string | undefined` (optional key, present only when set).
  - `updateSettings(g, { playedImage: undefined })` removes the key.
  - `imageRefs(game)` includes `game.settings.playedImage`.

- [ ] **Step 1: Write the failing shared tests**

Append to `shared/src/edit.test.ts` (it already imports `* as E from './edit'` and `DEFAULT_SETTINGS`, `type Game` from `./types`). Add the imports `GameSchema` from `./types` and `imageRefs` from `./game` to the existing import lines:

```ts
describe('played tile image', () => {
  it('is optional: a game without it parses, and sets / clears without leaving the key', () => {
    const g = E.blankGame('T')
    expect(GameSchema.parse(JSON.parse(JSON.stringify(g))).settings.playedImage).toBeUndefined()
    const set = E.updateSettings(g, { playedImage: 'images/logo.png' })
    expect(set.settings.playedImage).toBe('images/logo.png')
    const cleared = E.updateSettings(set, { playedImage: undefined })
    expect('playedImage' in cleared.settings).toBe(false)
  })
  it('counts as an image ref', () => {
    const g = E.updateSettings(E.blankGame('T'), { playedImage: 'images/logo.png' })
    expect(imageRefs(g)).toContain('images/logo.png')
    expect(imageRefs(E.blankGame('T'))).not.toContain(undefined)
  })
})
```

Append to the `describe('viewFor', …)` block in `shared/src/view.test.ts` (it uses `Log`, `testGame`, `viewFor`, `PublicView`):

```ts
  it('puts the played tile image on the public grid only when set', () => {
    const plain = new Log(testGame())
    expect('playedImage' in (viewFor(plain.game, plain.state, 'board') as PublicView).board).toBe(false)
    const g = testGame()
    const l = new Log({ ...g, settings: { ...g.settings, playedImage: 'images/logo.png' } }).join('Anna')
    expect((viewFor(l.game, l.state, 'board') as PublicView).board.playedImage).toBe('images/logo.png')
    expect((viewFor(l.game, l.state, 'player', 'p1') as PublicView).board.playedImage).toBe('images/logo.png')
  })
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run shared/src/edit.test.ts shared/src/view.test.ts`
Expected: FAIL, because `playedImage` is stripped by zod or missing from the grid, or a type error on `playedImage`.

- [ ] **Step 3: Implement**

`shared/src/types.ts`, inside `SettingsSchema` after `teamMode`:

```ts
  teamMode: z.boolean().default(false),
  /** `images/<file>` shown on every played board tile (optional). */
  playedImage: z.string().optional(),
```

`shared/src/game.ts`, in `imageRefs`:

```ts
export function imageRefs(game: Game): string[] {
  const clues = game.rounds.flatMap((r) => r.categories.flatMap((c) => c.clues))
  const refs = [...clues, ...(game.final ? [game.final] : [])].flatMap((x) => [x.question.image, x.answer.image, ...(x.options ?? []).map((o) => o.image)])
  return [...new Set([...refs, game.settings.playedImage].filter((s): s is string => !!s))]
}
```

`shared/src/view.ts`, in the `Grid` interface, after `teamMode: boolean`:

```ts
  /** Shown on every played tile; absent when the game has none. */
  playedImage?: string
```

and at the end of the object returned by `grid(game)`, after `teamMode: game.settings.teamMode,`:

```ts
    ...(game.settings.playedImage ? { playedImage: game.settings.playedImage } : {}),
```

`shared/src/edit.ts`:

```ts
export const updateSettings = (g: Game, patch: Partial<Settings>): Game =>
  edit(g, (d) => {
    Object.assign(d.settings, patch)
    // ponytail: playedImage is the only optional setting; clearing it drops the key
    if ('playedImage' in patch && !patch.playedImage) delete d.settings.playedImage
  })
```

- [ ] **Step 4: Run to verify they pass**

Run: `npx vitest run shared/src/edit.test.ts shared/src/view.test.ts`
Expected: PASS.

- [ ] **Step 5: Server tests (expected to pass without server changes, because `server/src/api.ts` uses `imageRefs` / `referencedImages`)**

Add to `server/src/api.test.ts` next to "rejects a PUT whose image is not under images/" (same helpers: `client()`, `call`, `Game`):

```ts
  it('checks the played tile image like any other image', async () => {
    const { s, call } = await client()
    const game = (await (await call('GET', '/api/games/sample')).json()) as Game
    const bad = { ...game, settings: { ...game.settings, playedImage: 'https://evil.example/x.png' } }
    const r = await call('PUT', '/api/games/sample', bad)
    expect(r.status).toBe(400)
    expect(await r.json()).toMatchObject({ error: 'invalid', issues: [expect.stringContaining('evil.example')] })
    s.store.saveGame({ ...game, settings: { ...game.settings, playedImage: 'images/nope.svg' } })
    const r2 = await call('GET', '/api/games/sample/export')
    expect(r2.status).toBe(409)
    expect(await r2.json()).toEqual({ error: 'missing-image', issues: ['images/nope.svg'] })
  })
```

Run: `npx vitest run server/src/api.test.ts`
Expected: PASS. If it fails, fix `server/src/api.ts` so it routes through `imageRefs` / `referencedImages`; don't special-case the field.

- [ ] **Step 6: Full check and commit**

Run: `npm run typecheck && npx vitest run`
Expected: all green; the test count rises by 4.

```bash
git add shared/src/types.ts shared/src/game.ts shared/src/view.ts shared/src/edit.ts shared/src/edit.test.ts shared/src/view.test.ts server/src/api.test.ts
git commit -m "feat(shared): optional played tile image in game settings and the public grid

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Editor field and TV tile

**Files:**
- Modify: `shared/src/i18n/editor.ts` (uk block near `'editor.set.teamMode'` ~line 114; en block ~line 248)
- Modify: `web/src/editor/GameSettingsForm.tsx` (props; first fieldset, after the teamMode label ~line 64)
- Modify: `web/src/editor/Editor.tsx:110`
- Modify: `web/src/board/Grid.tsx`
- Modify: `web/src/board/board.css` (after `.b-tile.played { --a: 8%; }` ~line 23)

**Interfaces:**
- Consumes (Task 1): `Settings['playedImage']`; `Grid['playedImage']` on `view.board`; `updateSettings` clears the key on `undefined`.
- Uses existing:
  - `ImageField` from `web/src/editor/ImageField.tsx`, with props `{ gameId: string; value?: string; readOnly: boolean; onChange: (path: string | undefined) => void; label: string }`.
  - `imageUrl(gameId, path)` from `web/src/board/ImageZoom.tsx`.

- [ ] **Step 1: i18n keys**

In `shared/src/i18n/editor.ts`, after `'editor.set.teamMode'` in each language:

```ts
    'editor.set.playedImage': 'Зображення на зіграних клітинках',
```

```ts
    'editor.set.playedImage': 'Image on played tiles',
```

- [ ] **Step 2: Settings form**

`web/src/editor/GameSettingsForm.tsx`:
- Add `import { ImageField } from './ImageField'`.
- Change the signature to:

```tsx
export function GameSettingsForm({ gameId, settings: s, readOnly, onChange }: { gameId: string; settings: Settings; readOnly: boolean; onChange: (patch: Partial<Settings>) => void }) {
```

Then, inside the first `<fieldset>`, right after the teamMode `<label>` and before `</fieldset>`:

```tsx
        <ImageField gameId={gameId} value={s.playedImage} readOnly={readOnly} label={t('editor.set.playedImage')} onChange={(playedImage) => onChange({ playedImage })} />
```

`web/src/editor/Editor.tsx:110`:

```tsx
      <GameSettingsForm gameId={draft.id} settings={draft.settings} readOnly={readOnly} onChange={(p) => update((g) => updateSettings(g, p))} />
```

- [ ] **Step 3: Board tile**

`web/src/board/Grid.tsx`:
- Add `import { imageUrl } from './ImageZoom'`.
- Above `return`, add `const tileImg = imageUrl(view.board.gameId, view.board.playedImage)`.
- Replace the tile child `{played ? null : clue.value}` with:

```tsx
                {played ? tileImg && <img src={tileImg} alt="" /> : clue.value}
```

- Update the doc comment to: `/** The round's categories and value tiles; played tiles are clear glass with the game's played image, if any (spec §7). */`

`web/src/board/board.css`, after `.b-tile.played { --a: 8%; }`:

```css
.b-tile.played img { height: 60%; max-width: 80%; object-fit: contain; }
```

(`.b-tile` is already `display: grid; place-items: center`, so the image is centred.)

- [ ] **Step 4: Check**

Run: `npm run typecheck && npx vitest run shared/src/i18n && npm run build`
Expected: green; the i18n parity tests pass.

Manual check, using a throwaway Playwright script in the scratchpad (not committed):
- Start the server on a temp data dir.
- Set `settings.playedImage: 'images/planet.svg'` on the sample (via `Store` before start, like `e2e/game.spec.ts` does).
- Start the game, then open and close one clue.
- Screenshot `/board` at 1920×1080. Confirm the image sits small and centred in the played tile.
- Open `/host` → library → edit the sample. Confirm the settings form shows the image field with the planet and that Remove works.

- [ ] **Step 5: Commit**

```bash
git add shared/src/i18n/editor.ts web/src/editor/GameSettingsForm.tsx web/src/editor/Editor.tsx web/src/board/Grid.tsx web/src/board/board.css
git commit -m "feat: upload a played tile image in game settings and show it on played board tiles

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: E2E assertion and screenshot

**Files:**
- Modify: `e2e/game.spec.ts` (setup ~line 30; end of step 2 ~line 112)
- Modify: `docs/screens/i18n/board-grid-1080p.png`

**Interfaces:**
- Consumes (Task 2): a played board tile `data-testid="tile-<clueId>"` contains `<img>` when `settings.playedImage` is set.

- [ ] **Step 1: Set the image in the e2e game**

In `e2e/game.spec.ts`, change the `st.saveGame` line to:

```ts
  st.saveGame({ ...g, settings: { ...g.settings, mcSpeedScoring: true, graceMs: 2000, playedImage: 'images/planet.svg' } })
```

(`images/planet.svg` ships with the sample, written by `ensureSample`.)

- [ ] **Step 2: Assert after the first clue closes**

At the end of `test.step('2. open clue with a buzz race', …)`, after `await expect(board.getByTestId('clue-card')).toBeHidden()`:

```ts
      await expect(board.getByTestId(`tile-${OPEN}`).locator('img')).toBeVisible()
      await expect(board.getByTestId(`tile-${RESTART}`).locator('img')).toHaveCount(0) // not played yet
```

- [ ] **Step 3: Run e2e**

Run: `npm run build && npm run e2e`
Expected: 3 passed.

- [ ] **Step 4: Retake the grid screenshot**

Use a throwaway Playwright script in the scratchpad (not committed), with the same approach as the Task 2 manual check:
- Uk language, sample game with `playedImage: 'images/planet.svg'`, two players joined.
- Play and close 4–5 clues in different categories by driving the host page (`host-open-<id>`, then `host-action-close`).
- Screenshot `/board` at 1920×1080 to `docs/screens/i18n/board-grid-1080p.png` (PNG, normal size, not 4K).

Look at the image and confirm that played tiles show the planet small and centred and that unplayed tiles show values.

- [ ] **Step 5: Commit**

```bash
git add e2e/game.spec.ts docs/screens/i18n/board-grid-1080p.png
git commit -m "test(e2e): played board tile shows the game's played image; refresh grid screenshot

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```
