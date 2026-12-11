# Accounts step 1: groundwork Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Prepare the server and the editor for one game engine per user, with accounts still off and behaviour unchanged except one thing: a library game can be edited without putting it on the board.

**Architecture:** A small `Tenants` registry owns the list of `{ store, hub }` pairs (one pair today) and hands out room codes no hub uses. The HTTP and WebSocket entry points ask it which pair a request belongs to instead of closing over one. Every game gets a revision, so the stale-save check covers library games too, and the editor takes a game by value instead of the hub's live view.

**Tech Stack:** TypeScript, Node 22 `http` + `ws`, zod, React 18 + Vite, vitest, Playwright. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-11-accounts-catalog-design.md`, Next Steps, step 1.

## Global Constraints

- No new runtime dependency.
- Accounts stay off. No sign-in, cookie, `QUIZ_ACCOUNTS`, `who` parameter, room in the WebSocket address or image prefix in this step: those are step 2.
- Every existing unit and browser test passes. The only edit to an existing test is `api.test.ts:55` (Task 3, Step 9). New tests are added to existing files.
- Room codes stay 4 letters by default. The session file accepts 4 to 6.
- New user-visible text goes into both `uk` and `en` dictionaries in `shared/src/i18n/`.
- No commits or pushes unless the user asks. Each task ends with a verification step instead of a commit step.
- Node 22 in the shell: `export PATH="/opt/homebrew/opt/node@22/bin:$PATH"`.
- Run from the repo root. Unit tests: `npx vitest run <file>`. Types: `npm run typecheck`. Browser tests: `npm run build && npm run e2e`.

## File Structure

| File | Change | Responsibility |
|---|---|---|
| `server/src/store.ts` | modify | `gameRev(game)`; `createSession` takes the room code; session pattern 4 to 6 letters |
| `server/src/hub.ts` | modify | uses `gameRev`; stale check for library games; room code generator passed in; `accept(ws, req)` replaces `attach(wss)` |
| `server/src/tenants.ts` | create | the list of `{ store, hub }`, lookup by room, unique room codes |
| `server/src/api.ts` | modify | takes a resolver; `X-Rev` and `rev` for every game |
| `server/src/http.ts` | modify | takes a resolver |
| `server/src/main.ts` | modify | builds `Tenants`, routes upgrades through it |
| `shared/src/ids.ts` | modify | `roomCode(len = 4)` |
| `web/src/editor/Editor.tsx` | modify | props `{ game, rev, started }` |
| `web/src/editor/EditOther.tsx` | create | loads a library game by id and renders `Editor` |
| `web/src/host/HostPage.tsx` | modify | which game the Edit tab shows |
| `web/src/host/library/Library.tsx` | modify | "Edit" button per row |
| `shared/src/i18n/library.ts`, `editor.ts` | modify | three new texts |
| `docs/superpowers/specs/2026-11-21-quiz-board-design.md` | modify | two sentences |

---

### Task 1: A revision for every game

Today only the active game has a revision (`Hub.gameRev()`), `GET /api/games/:id` sends `X-Rev` only for it, and `Hub.setGame` saves any other game without checking `base`.

**Files:**
- Modify: `server/src/store.ts` (add export near `SAFE_FILE`, line 21)
- Modify: `server/src/hub.ts:163-178` (`gameRev`, `setGame`)
- Modify: `server/src/api.ts:108-122` (GET and PUT of one game)
- Modify: `web/src/net/api.ts:58` (comment only)
- Test: `server/src/library.test.ts`, `server/src/api.test.ts`

**Interfaces:**
- Produces: `gameRev(game: Game): string` exported from `server/src/store.ts` (12 hex characters). `Hub.gameRev()` keeps its signature. `PUT /api/games/:id` always answers `{ ok: true, rev }`. `GET /api/games/:id` always sends `X-Rev`.

- [ ] **Step 1: Write the failing tests**

Append inside `describe('hub game swaps', ...)` in `server/src/library.test.ts`:

```ts
  it('refuses a save of a library game made from an older copy', async () => {
    const s = await boot()
    const hub = s.hub
    const other = { ...hub.game, id: 'other', title: 'Other' }
    expect(hub.setGame(other)).toBeNull() // new: nothing to compare with
    const rev0 = gameRev(s.store.loadGame('other'))
    expect(hub.setGame({ ...other, title: 'First' }, rev0)).toBeNull()
    expect(hub.setGame({ ...other, title: 'From an old page' }, rev0)).toBe('stale')
    expect(s.store.loadGame('other').title).toBe('First')
    expect(hub.setGame({ ...other, title: 'Second' }, gameRev(s.store.loadGame('other')))).toBeNull()
    expect(hub.activeId()).toBe('sample')
  })
```

Add the import at the top of `server/src/library.test.ts`:

```ts
import { gameRev } from './store'
```

Append inside `describe('API', ...)` in `server/src/api.test.ts`:

```ts
  it('gives every game a revision and refuses a stale save of a library game', async () => {
    const { call } = await client()
    const { id } = (await (await call('POST', '/api/games', { from: 'sample', title: 'Copy' })).json()) as { id: string }
    const first = await call('GET', `/api/games/${id}`)
    const rev0 = first.headers.get('X-Rev')!
    expect(rev0).toMatch(/^[0-9a-f]{12}$/)
    const game = (await first.json()) as Game
    const saved = await call('PUT', `/api/games/${id}`, { ...game, title: 'Newer' }, { 'X-Base': rev0 })
    const rev1 = ((await saved.json()) as { rev: string }).rev
    expect(rev1).not.toBe(rev0)
    expect((await call('GET', `/api/games/${id}`)).headers.get('X-Rev')).toBe(rev1)
    const stale = await call('PUT', `/api/games/${id}`, { ...game, title: 'Old page' }, { 'X-Base': rev0 })
    expect([stale.status, await stale.json()]).toEqual([409, { error: 'stale' }])
  })
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run server/src/library.test.ts server/src/api.test.ts`
Expected: FAIL. `library.test.ts` cannot import `gameRev` from `./store`; in `api.test.ts` `rev0` is `null`.

- [ ] **Step 3: Implement**

`server/src/store.ts`: add `createHash` to the imports and, after the `SAFE_FILE` line:

```ts
import { createHash } from 'node:crypto'
```

```ts
/** A game's revision: changes whenever its content does. The one formula for the hub's runtime and the API. */
export const gameRev = (game: Game): string => createHash('sha256').update(JSON.stringify(game)).digest('hex').slice(0, 12)
```

`server/src/hub.ts`: remove the `createHash` import (line 1), change the import from `./store` (line 37), and replace the body of `gameRev()` and the first branch of `setGame`:

```ts
import { gameRev as revOfGame, type SessionFile, type Store } from './store'
```

```ts
  gameRev(): string {
    if (this.revOf?.game !== this.game) this.revOf = { game: this.game, rev: revOfGame(this.game) }
    return this.revOf.rev
  }
```

```ts
  setGame(game: Game, base?: string): 'locked' | 'stale' | null {
    if (game.id !== this.game.id) {
      // a library game: nothing live to re-sync, but an older page must not wipe newer edits either
      if (base !== undefined && this.store.listGames().includes(game.id) && base !== revOfGame(this.store.loadGame(game.id))) return 'stale'
      this.store.saveGame(game)
      return null
    }
```

`server/src/api.ts`: line 7 becomes `import { gameRev, SAFE_FILE, type Store } from './store'`, and the two routes change:

```ts
    if (at('GET', 'games', '*')) {
      need(id)
      const game = store.loadGame(id)
      return send(res, 200, game, { 'X-Rev': gameRev(game) })
    }
```

```ts
      const refused = hub.setGame(parsed.data, typeof base === 'string' ? base : undefined)
      if (refused) throw new HttpError(409, refused)
      return send(res, 200, { ok: true, rev: gameRev(parsed.data) })
```

`web/src/net/api.ts`: the comment above `fresh` becomes:

```ts
  /** A game's copy on the server, with the revision to base a save on. */
```

- [ ] **Step 4: Run the tests**

Run: `npx vitest run server/src/library.test.ts server/src/api.test.ts && npm run typecheck`
Expected: PASS, including the existing test in `api.test.ts` that reads `X-Rev` of `/api/games/sample` (around lines 168-180), which checks that the active game's `X-Rev` from GET equals the `rev` from PUT. If that one fails, the stored and in-memory copies serialise differently: make PUT answer `gameRev(store.loadGame(id))` instead of `gameRev(parsed.data)`.

---

### Task 2: Room codes come from a generator

Today `Store.createSession` calls `roomCode()` itself and the session file accepts exactly 4 letters.

**Files:**
- Modify: `shared/src/ids.ts:18-23`
- Modify: `server/src/store.ts:23` and `:197-200`
- Modify: `server/src/hub.ts:111-122` (constructor)
- Test: `server/src/store.test.ts`

**Interfaces:**
- Produces: `roomCode(len = 4): string`; `Store.createSession(gameId: Id, code: string = roomCode())`; `Hub` constructor gets a sixth parameter `newRoom: () => string = roomCode`.

- [ ] **Step 1: Write the failing test**

Add to `server/src/store.test.ts`, next to "round-trips a session and its events":

```ts
  it('starts a session under the room code it is given, 4 to 6 letters', () => {
    store.ensureSample()
    const code = roomCode(6)
    expect(code).toMatch(/^[A-Z]{6}$/)
    expect(store.createSession('sample', code).session.roomCode).toBe(code)
    expect(store.loadSession('sample')!.session.roomCode).toBe(code)
  })
```

Line 5 of that file becomes `import { DEFAULT_APP_SETTINGS, roomCode, type Event } from '@quiz/shared'`.

- [ ] **Step 2: Run it to see it fail**

Run: `npx vitest run server/src/store.test.ts`
Expected: FAIL: `roomCode(6)` returns 4 letters, so the first `toMatch` fails.

- [ ] **Step 3: Implement**

`shared/src/ids.ts`:

```ts
// ponytail: tiny modulo bias (256 % 24), irrelevant for a party room code
export function roomCode(len = 4): string {
  let out = ''
  for (const b of bytes(len)) out += ROOM_ALPHABET[b % ROOM_ALPHABET.length]
  return out
}
```

`server/src/store.ts`:

```ts
const SessionFileSchema = z.object({ gameId: z.string(), roomCode: z.string().regex(/^[A-Z]{4,6}$/), createdAt: z.number() })
```

```ts
  createSession(gameId: Id, code: string = roomCode()): { session: SessionFile; events: Event[] } {
    if (existsSync(join(this.sessionDir(gameId), 'session.json'))) throw new Error(`session already exists for ${gameId}`)
    return this.startSession(gameId, code, [])
  }
```

`server/src/hub.ts`: add `roomCode` to the import from `@quiz/shared`, add the parameter, and use it:

```ts
  constructor(
    private store: Store,
    private port: () => number,
    readonly pinDelayMs = 1000,
    private graceMs = DISCONNECT_GRACE_MS,
    readonly publicUrl?: URL, // set = online mode: reached through a tunnel or proxy at this address
    newRoom: () => string = roomCode, // several hubs in one server must not share a code: Tenants passes its own
  ) {
```

```ts
    const loaded = store.loadSession(gameId) ?? store.createSession(gameId, newRoom())
```

- [ ] **Step 4: Run the tests**

Run: `npx vitest run server/src/store.test.ts shared && npm run typecheck`
Expected: PASS. `store.test.ts:44` (`/^[A-Z]{4}$/` on a default code) still passes, because the default length is 4.

---

### Task 3: Tenants registry and request routing

Today `main.ts` builds one `Store` and one `Hub`, `createHttpHandler(webDir, store, hub)` and `createApiHandler(store, hub)` close over them, and `hub.attach(wss)` takes every socket.

**Files:**
- Create: `server/src/tenants.ts`
- Create: `server/src/tenants.test.ts`
- Modify: `server/src/hub.ts:265-283` (`attach`)
- Modify: `server/src/api.ts:73-80` and the routes' use of `store`/`hub`
- Modify: `server/src/http.ts:40-44`
- Modify: `server/src/main.ts:23-28`, `:61-85`, `:119-131`
- Modify: `server/src/api.test.ts:55`

**Interfaces:**
- Consumes: `Hub` constructor's `newRoom` parameter (Task 2).
- Produces:
  - `interface Tenant { store: Store; hub: Hub }`
  - `class Tenants { constructor(gen?: () => string); add(t: Tenant): Tenant; all(): readonly Tenant[]; only(): Tenant; byRoom(code: string): Tenant | undefined; newRoom: () => string; close(): void }`
  - `Hub.accept(ws: WebSocket, req: IncomingMessage): void` (replaces `attach`)
  - `createApiHandler(tenant: (req: IncomingMessage) => Tenant)`
  - `createHttpHandler(webDir: string, tenant: (req: IncomingMessage) => Tenant)`
  - `RunningServer` gains `tenants: Tenants`; `hub` and `store` stay.

- [ ] **Step 1: Write the failing test**

Create `server/src/tenants.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { Tenants, type Tenant } from './tenants'

const fake = (roomCode: string) => ({ store: {}, hub: { session: { roomCode } } }) as unknown as Tenant

describe('Tenants', () => {
  it('finds a tenant by room code, in any letter case', () => {
    const t = new Tenants()
    const a = t.add(fake('AAAA'))
    const b = t.add(fake('BBBB'))
    expect(t.byRoom('bbbb')).toBe(b)
    expect(t.byRoom('AAAA')).toBe(a)
    expect(t.byRoom('CCCC')).toBeUndefined()
    expect(t.only()).toBe(a)
    expect(t.all()).toEqual([a, b])
  })

  it('never hands out a room code that a hub already uses', () => {
    const made = ['AAAA', 'BBBB', 'AAAA', 'CCCC']
    const t = new Tenants(() => made.shift()!)
    t.add(fake('AAAA'))
    t.add(fake('BBBB'))
    expect(t.newRoom()).toBe('CCCC')
  })
})
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx vitest run server/src/tenants.test.ts`
Expected: FAIL: cannot find module `./tenants`.

- [ ] **Step 3: Create `server/src/tenants.ts`**

```ts
import { roomCode } from '@quiz/shared'
import type { Hub } from './hub'
import type { Store } from './store'

/** One library and its game engine. With accounts off the server has exactly one. */
export interface Tenant {
  store: Store
  hub: Hub
}

/** Every library this server runs, and the room codes they hold. */
export class Tenants {
  private list: Tenant[] = []
  constructor(private gen: () => string = roomCode) {}

  add(t: Tenant): Tenant {
    this.list.push(t)
    return t
  }
  all(): readonly Tenant[] {
    return this.list
  }
  /** Accounts off: the one library of this server. */
  only(): Tenant {
    return this.list[0]!
  }
  byRoom(code: string): Tenant | undefined {
    const c = code.toUpperCase()
    return this.list.find((t) => t.hub.session.roomCode === c)
  }
  /** A room code no hub here uses. An arrow, so it can be passed to a Hub as is. */
  newRoom = (): string => {
    for (;;) {
      const c = this.gen()
      if (!this.byRoom(c)) return c
    }
  }
  close(): void {
    for (const t of this.list) {
      t.hub.close()
      t.store.close()
    }
  }
}
```

- [ ] **Step 4: Run the test**

Run: `npx vitest run server/src/tenants.test.ts`
Expected: PASS.

- [ ] **Step 5: `Hub.accept` replaces `Hub.attach`**

In `server/src/hub.ts`, change only the wrapper; the body stays line for line:

```ts
  /** Take over one accepted socket: track it, read its messages, clean up when it closes. */
  accept(ws: WebSocket, req: IncomingMessage): void {
    // online every phone arrives from the proxy's address, so an IP says nothing about who it is
    const ip = this.publicUrl ? '' : cleanIp(req.socket.remoteAddress)
    const c: Client = { role: null, ip, loopback: this.trustsLocal(req.socket.remoteAddress), isAlive: true }
    this.clients.set(ws, c)
    ws.on('pong', () => (c.isAlive = true))
    // stamp the receive time before any parsing: it bounds when a press can have happened (spec §5.4)
    ws.on('message', (data) => this.onMessage(ws, c, data.toString(), performance.now()))
    ws.on('error', () => {}) // ws emits 'error' for frames over maxPayload before closing; unhandled it would crash the server
    ws.on('close', () => {
      this.clients.delete(ws)
      if (c.playerId && !this.connectedIds().includes(c.playerId)) this.health.delete(c.playerId)
      if (ws === this.boardSocket) this.boardSocket = this.boardHealth = null // the broadcast below reaches the hosts
      if (c.playerId) this.afterDisconnect(c.playerId)
      if (c.role) this.broadcast()
    })
  }
```

Line 4 becomes `import { WebSocket } from 'ws'`: `WebSocketServer` was only used by `attach`.

- [ ] **Step 6: The API takes a resolver**

`server/src/api.ts`: change the signature and move `exists`/`need` into `route`, after the tenant is known. Nothing else in `route` changes, because the names `store` and `hub` stay:

```ts
import type { Tenant } from './tenants'
```

```ts
/** Answers `/api/*` (spec §11, API contract) and returns true; returns false for any other path. `tenant` says whose library a request is for. */
export function createApiHandler(tenant: (req: IncomingMessage) => Tenant) {
  async function route(req: IncomingMessage, res: ServerResponse, parts: string[]): Promise<void> {
    const { store, hub } = tenant(req)
    const need = (id: string) => {
      if (!store.listGames().includes(id)) throw new HttpError(404, 'not-found')
    }
    const pin = req.headers['x-host-pin']
```

Remove the old `exists` and `need` above `route` (`exists` is used only by `need`). Line 7 keeps its `Store` type import only if something still uses it; typecheck says.

- [ ] **Step 7: The HTTP handler takes a resolver**

`server/src/http.ts`:

```ts
import type { Tenant } from './tenants'
```

```ts
/** Serves the API (the only non-GET routes), the built web app, game images, and the host-screen gate. */
export function createHttpHandler(webDir: string, tenant: (req: IncomingMessage) => Tenant) {
  const root = resolve(webDir)
  const api = createApiHandler(tenant)
  return (req: IncomingMessage, res: ServerResponse): void => {
    if (api(req, res)) return
    if (req.method !== 'GET' && req.method !== 'HEAD') return text(res, 405, 'Method not allowed')
    const { store, hub } = tenant(req)
```

The rest of the function is unchanged. Remove the `Store` and `Hub` type imports if typecheck reports them unused.

- [ ] **Step 8: `main.ts` builds the registry**

```ts
import { Tenants } from './tenants'
```

```ts
export interface RunningServer {
  port: number
  hub: Hub
  store: Store
  tenants: Tenants
  close(): Promise<void>
}
```

In `startServer`, replace from `const hub = new Hub(` through the `upgrade` handler:

```ts
  const tenants = new Tenants()
  const hub = new Hub(store, () => port, o.pinDelayMs ?? (publicUrl ? 5000 : 1000), o.graceMs, publicUrl, tenants.newRoom)
  tenants.add({ store, hub })
  const http = createServer(createHttpHandler(o.webDir, () => tenants.only()))
  const wss = new WebSocketServer({ noServer: true, maxPayload: 65536 })
  hub.startHeartbeat(o.heartbeatMs ?? 10000)
  http.on('upgrade', (req, socket, head) => {
    let pathname = ''
    try {
      pathname = new URL(req.url ?? '/', 'http://x').pathname
    } catch {
      /* malformed target: fall through and destroy */
    }
    if (pathname !== '/ws' || !allowedUpgrade(req.headers.host, req.headers.origin, publicUrl?.host)) return socket.destroy()
    wss.handleUpgrade(req, socket, head, (ws) => tenants.only().hub.accept(ws, req))
  })
```

In the `catch` after `listen` and in `close`, the pair `hub.close()` + `store.close()` becomes `tenants.close()`. The returned object becomes `{ port, hub, store, tenants, close: ... }`.

- [ ] **Step 9: Update the one test that builds the API handler**

`server/src/api.test.ts:55`:

```ts
    const handler = createApiHandler(() => ({ store: s.store, hub: s.hub }))
```

- [ ] **Step 10: Run everything on the server side**

Run: `npm run typecheck && npx vitest run`
Expected: PASS, 443 tests (438 before, plus 2 from Task 1, 1 from Task 2, 2 from this task), 0 failed. No test other than `api.test.ts:55` needed an edit.

---

### Task 4: The editor opens a library game by id

Today `Editor` takes the hub's `view`, so it can only edit the game on the board; "Open" in the library switches the board to that game.

**Files:**
- Modify: `shared/src/i18n/library.ts`, `shared/src/i18n/editor.ts`
- Modify: `web/src/editor/Editor.tsx:1-65`
- Create: `web/src/editor/EditOther.tsx`
- Modify: `web/src/host/HostPage.tsx` (state near line 61; render near lines 181-184)
- Modify: `web/src/host/library/Library.tsx:8` and the row buttons near line 138
- Test: `e2e/editor.spec.ts`

**Interfaces:**
- Consumes: `api.fresh(id)` returning `{ game, rev }` with `rev` set for every game (Task 1).
- Produces: `Editor({ game: Game; rev?: string; started: boolean })`; `EditOther({ id: string; onBack: () => void })`; `Library({ view: HostView; onEdit: (id: string) => void })`.

- [ ] **Step 1: Write the failing browser test**

Append to `e2e/editor.spec.ts`:

```ts
test('a library game is edited without putting it on the board', async ({ browser }) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'quiz-e2e-'))
  writeSettings(dataDir, { language: 'en' })
  const srv: RunningServer = await startServer({ dataDir, webDir, port: 0, captive: false })
  try {
    const other = srv.store.duplicateGame('sample', 'Second quiz')
    const host = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
    await host.goto(`http://127.0.0.1:${srv.port}/host`)
    await host.getByTestId('tab-library').click()
    await host.getByTestId(`lib-edit-${other}`).click()
    await expect(host.getByTestId('editor-other')).toBeVisible()
    const title = host.getByTestId('editor-title')
    await expect(title).toHaveValue('Second quiz')
    await shot(host, 'edit-library-game')
    await title.fill('Second quiz, edited')
    await expect.poll(() => srv.store.loadGame(other).title).toBe('Second quiz, edited')
    expect(srv.hub.activeId()).toBe('sample') // the board did not switch
    // back to the game on the board
    await host.getByTestId('editor-back').click()
    await expect(host.getByTestId('editor-other')).toHaveCount(0)
    await expect(title).toHaveValue(srv.hub.game.title)
    // "Edit" on the active game is the normal editor
    await host.getByTestId('tab-library').click()
    await host.getByTestId('lib-edit-sample').click()
    await expect(title).toHaveValue(srv.hub.game.title)
    await expect(host.getByTestId('editor-other')).toHaveCount(0)
  } finally {
    await srv.close()
    rmSync(dataDir, { recursive: true, force: true })
  }
})
```

- [ ] **Step 2: Run it to see it fail**

Run: `npm run build && npm run e2e -- editor.spec.ts`
Expected: the new test FAILS waiting for `lib-edit-…`; the two existing tests in the file pass.

- [ ] **Step 3: Add the texts**

`shared/src/i18n/library.ts`, in `uk` after `'library.open'` and in `en` after `'library.open'`:

```ts
    'library.edit': 'Редагувати',
```

```ts
    'library.edit': 'Edit',
```

`shared/src/i18n/editor.ts`, in `uk` after `'editor.banner.started'` and in `en` after `'editor.banner.started'`:

```ts
    'editor.banner.other': 'Ви редагуєте гру з бібліотеки. На табло зараз інша гра.',
    'editor.backToBoard': 'До гри на табло',
```

```ts
    'editor.banner.other': 'You are editing a game from the library. The board shows a different game.',
    'editor.backToBoard': 'Back to the game on the board',
```

- [ ] **Step 4: `Editor` takes a game, not a view**

`web/src/editor/Editor.tsx`. The import of `HostView` goes; the head of the component becomes:

```tsx
import { gameProblems, updateSettings, type Game } from '@quiz/shared'
```

```tsx
/**
 * The board-shaped editor (spec §8). Edits a local draft of `game` that autosaves; read-only once that game has started.
 * `game` is the server's copy: for the game on the board it changes with the hub's view, for a library game it never does.
 */
export function Editor({ game, rev, started }: { game: Game; rev?: string; started: boolean }) {
  const { lang, t, tp } = useT()
  const [draft, setDraft] = useState(game)
  const [ri, setRi] = useState(0)
  const [sel, setSel] = useState<string | null>(null) // a clue id or 'final'
  const [locked, setLocked] = useState(false) // the server refused a save: the game has started and those edits are lost
  const [stale, setStale] = useState(false) // the server refused a save made from an older copy: that edit is lost
  const base = useRef(rev) // revision of the server's copy this draft started from
  const readOnly = started || locked
```

The `useAutosave` block is unchanged. The two effects become:

```tsx
  useEffect(() => {
    if (!started) setLocked(false) // after "Reset board and scores"
  }, [started])
  // take the server's copy on a game switch, whenever read-only, and otherwise only with no unsaved or in-flight edits
  useEffect(() => {
    if (game === draft) return
    if (readOnly || game.id !== draft.id || !auto.dirty()) {
      if (auto.dirty()) auto.retryNow() // adopt drops the pending save: send it first (a switch saves to the old game; a start gets 409 and shows the locked banner)
      auto.adopt(game)
      setDraft(game)
      base.current = rev
      if (game.id !== draft.id) setSel(null)
    }
  }, [game, readOnly])
```

Everything below (`const r = ...` to the end) is unchanged: it only uses `draft`, `readOnly`, `locked`, `stale` and `auto`.

- [ ] **Step 5: Create `web/src/editor/EditOther.tsx`**

```tsx
import { useEffect, useState } from 'react'
import type { Game } from '@quiz/shared'
import { api, apiErrorText } from '../net/api'
import { useT } from '../i18n'
import { Glass } from '../glass/Glass'
import { Editor } from './Editor'

/** The editor on a library game that is not on the board: loaded and saved over HTTP by id, with no live view behind it. */
export function EditOther({ id, onBack }: { id: string; onBack: () => void }) {
  const { lang, t } = useT()
  const [loaded, setLoaded] = useState<{ game: Game; rev?: string } | null>(null)
  const [error, setError] = useState<unknown>(null)

  useEffect(() => {
    let live = true
    setLoaded(null)
    setError(null)
    api.fresh(id).then(
      (f) => live && setLoaded(f),
      (e) => live && setError(e),
    )
    return () => {
      live = false
    }
  }, [id])

  return (
    <>
      <Glass variant="pill" as="p" className="ed-banner" role="note" data-testid="editor-other">
        {t('editor.banner.other')}{' '}
        <Glass variant="button" as="button" pressable data-testid="editor-back" onClick={onBack}>
          {t('editor.backToBoard')}
        </Glass>
      </Glass>
      {error ? (
        <p className="warn" role="alert">
          {apiErrorText(error, lang)}
        </p>
      ) : (
        loaded && <Editor key={id} game={loaded.game} rev={loaded.rev} started={false} />
      )}
    </>
  )
}
```

A library game is never "started": the server saves it at any time (`Hub.setGame`, first branch).

- [ ] **Step 6: `HostPage` chooses which game the Edit tab shows**

`web/src/host/HostPage.tsx`. Import `EditOther` next to `Editor`:

```tsx
import { EditOther } from '../editor/EditOther'
```

Next to `const [confirmStart, setConfirmStart] = useState(false)` (it must stay above the early `return shell(...)` lines):

```tsx
  const [editId, setEditId] = useState<string | null>(null) // a library game open in the editor; null = the game on the board
```

Replace the two branches of the tab switch:

```tsx
      {tab === 'edit' ? (
        editId && editId !== s.view.game.id ? (
          <EditOther id={editId} onBack={() => setEditId(null)} />
        ) : (
          <Editor game={s.view.game} rev={s.runtime.host?.gameRev} started={state.phase !== 'lobby'} />
        )
      ) : tab === 'library' ? (
        <Library
          view={s.view}
          onEdit={(id) => {
            setEditId(id)
            setTab('edit')
          }}
        />
      ) : state.phase === 'lobby' ? (
```

When the edited game is opened on the board, `editId === s.view.game.id` and the normal editor takes over by itself.

- [ ] **Step 7: "Edit" button in the library**

`web/src/host/library/Library.tsx`. The signature:

```tsx
export function Library({ view, onEdit }: { view: HostView; onEdit: (id: string) => void }) {
```

Inside `<span className="lib-btns">`, after the "Open" button and before "Duplicate":

```tsx
                  <Glass variant="button" as="button" pressable className="lib-btn" disabled={busy} data-testid={`lib-edit-${g.id}`} onClick={() => onEdit(g.id)}>
                    {t('library.edit')}
                  </Glass>
```

- [ ] **Step 8: Run the checks**

Run: `npm run typecheck && npm run build && npm run e2e`
Expected: PASS, 7 browser tests (6 before plus the new one). The existing "editor holding an older copy" test still passes: it drives the active game through the same `Editor`.

- [ ] **Step 9: Look at it once**

Run: `E2E_SHOTS="$TMPDIR/quiz-shots" npm run e2e -- editor.spec.ts` and open the screenshot whose name ends in `edit-library-game.png`. The banner with its button must sit above the editor header and not overlap it; if it does, give the banner the spacing the other `ed-banner` notes have in `web/src/editor/editor.css`.

---

### Task 5: Spec wording and full verification

**Files:**
- Modify: `docs/superpowers/specs/2026-11-21-quiz-board-design.md:438` and section 8
- Modify: `docs/superpowers/specs/2026-12-11-accounts-catalog-design.md` (Next Steps, step 1)

- [ ] **Step 1: Update the main spec**

Line 438, replace "A save of the active game carries the revision it was edited from" with:

```
A save of any game carries the revision it was edited from
```

In section 8, add as the first bullet:

```
- The Edit tab shows the game on the board. "Edit" on a library row opens that game in the same editor without changing what is on the board; a banner says so and leads back.
```

- [ ] **Step 2: Mark step 1 in the accounts design**

In `docs/superpowers/specs/2026-12-11-accounts-catalog-design.md`, Next Steps, append to item 1: ` Done: see docs/superpowers/plans/2026-12-11-accounts-step1-groundwork.md.`

- [ ] **Step 3: Run everything**

Run: `npm run typecheck && npx vitest run && npm run build && npm run e2e`
Expected: 0 failed in both suites.

- [ ] **Step 4: Check nothing else moved**

Run: `git status --short` and `git diff --stat`.
Expected: only the files in the File Structure table, the two test files, `server/src/tenants.test.ts`, and this plan. `music.App.mp4` stays untracked and untouched.

- [ ] **Step 5: Report**

Tell the user what changed, the test counts, and that nothing is committed or deployed to the Pi. Ask before committing or running `pi/deploy.sh`.
