# M2 Server, Lobby and Joining Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Run the Quiz Board server on the Mac. It serves the web app, keeps a WebSocket hub and saves every event to disk (restored after a restart). The board shows a lobby with two QR codes (Wi-Fi and game). Phones join with a name and colour and reconnect by token or IP address. The host screen manages players and settings. A captive-portal spike (DNS on port 53 and HTTP on port 80) is ready to test on real phones.

**Architecture:**
- `server/` uses plain `node:http` plus `ws`, run with `tsx`. A `Store` owns `data/` (atomic JSON writes, an append-only `events.jsonl` fsynced per event). A `Hub` holds the live game: it runs every command through `guard`, appends it, re-runs `reduce`, and sends each client its own `viewFor(role)` plus a `Runtime` envelope (room code, join URL, Wi-Fi QR payload, who is connected, and host-only details).
- `web/` is one Vite + React app routed by `location.pathname`. A single `useServer` hook manages the socket, reconnect and health pings. M2 styling is plain CSS; Liquid Glass is M4.

**Tech Stack:** Node 22, TypeScript strict, `ws` 8, `tsx` 4, Vite 5, React 18, `qrcode` 1.5, Vitest 2.

**Spec:** `docs/superpowers/specs/2026-11-21-quiz-board-design.md`, chiefly §3, §4, §10, §11.2, §11.5, §12.3 and §13 M2. **Builds on:** M1 `shared/` (`guard`, `reduce`, `viewFor`, `undoTarget`, `parseClientMsg`, `sampleGame`, `wifiQrString`, `roomCode`, `newId`, `newToken`).

## Global Constraints

- Node 22 is keg-only. **Start every shell command with `export PATH=/opt/homebrew/opt/node@22/bin:$PATH;`**.
- LAN only at runtime: no CDNs and no remote fonts. The font stack in M2 is `system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`. Bundled Inter arrives in M4.
- No show name, logo or Apple assets. No emojis in files.
- **Server:** `node:http` and `ws`, run with `tsx`. The WebSocket path is `/ws`, and `maxPayload` is 65536 bytes. The default port is 4000 (`AppSettings.port`); if it's busy, try the next 9 ports. `PORT` in the environment overrides it.
- **Host access:**
  - The `host` role is allowed from loopback (`127.0.0.1`, `::1`, `::ffff:127.0.0.1`).
  - From another device it needs `hello.pin === settings.hostPin`, and only when a PIN is set.
  - HTTP `GET /host` from a non-loopback address returns 403 when no PIN is set.
- **Persistence:**
  - `data/` is gitignored.
  - Each event is appended to `data/games/<id>/session/events.jsonl` and fsynced before it is broadcast.
  - JSON files are written atomically (temp file, fsync, rename).
  - A half-written last event line is dropped with a warning. A corrupt line elsewhere is an error.
- **Undo:** the server computes the undo target with `undoTarget(events)` and ignores the client's `targetSeq`.
- **Rooms and reconnecting:**
  - The room code is 4 letters and stays the same across restarts (`session.json`).
  - The token is stored in `localStorage` under `quiz:token:<ROOM>`.
  - The client reconnects with backoff starting at 500 ms, doubling up to a 5 s cap, and reconnects immediately when the page becomes visible again.
- **Health colours:** green under 50 ms, amber under 150 ms, red at 150 ms and above, grey when offline.
- **What each role gets in the Runtime envelope:**
  - The Wi-Fi QR payload goes to the board and host only, never to players.
  - App settings, including the Wi-Fi password and host PIN, go to the host only.
- **Captive portal:** off by default (`captivePortal.enabled`). It is read when the server starts. If ports 53 or 80 can't be bound, log a warning and carry on.
- `buzz`, `pick`, `wager` and `finalAnswer` from phones are answered with `error {code:'unsupported'}` in M2 (they arrive in M3/M5).
- Commit after each task with a message ending in `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Stage files by name; never `git add -A`.

## File Structure

```
package.json                 workspaces: shared, server, web; scripts test/typecheck/build/start/dev:*
tsconfig.base.json           + allowSyntheticDefaultImports
vitest.config.ts             include shared + server tests
shared/src/protocol.ts       + hello.pin, settings message, SettingsPatch, Runtime, CaptiveStatus; welcome/view carry runtime
shared/src/types.ts          finite() on event timing fields
shared/src/guard.ts          bad-amount checks (wagers, adjust)
server/package.json  server/tsconfig.json
server/src/
  store.ts       data dir: settings, games, images, session, events
  lan.ts         lanIps, isLoopback, cleanIp
  dns.ts         dnsAnswer (pure) + startDns
  captive.ts     captiveResponse (pure) + startCaptive
  hub.ts         Hub (live game, clients, messages, views) + hostAccess
  http.ts        static web app, images, /host gate
  main.ts        startServer() + CLI entry
  *.test.ts
web/package.json  web/tsconfig.json  web/vite.config.ts  web/index.html
web/src/
  main.tsx                route by pathname
  app.css                 base dark styles + phone basics
  net/useServer.ts        socket hook: hello, reconnect, ping/health, token storage
  ui/Qr.tsx  ui/colors.ts  ui/errors.ts
  board/BoardPage.tsx  board/Lobby.tsx
  play/PlayPage.tsx
  host/HostPage.tsx  host/SettingsForm.tsx  host/pin.ts
docs/captive-portal-test.md   phone test procedure + results table
```

## Execution order

Task 1 first. Then **Tasks 2, 3 and 4 in parallel**, since their files are disjoint. Then Task 5, which needs Tasks 2 and 3. Task 6 is the controller's browser check and the handover for the user's phone test.

---

### Task 1: Workspaces, dependencies and shared protocol additions

**Files:**
- Modify: `package.json`, `tsconfig.base.json`, `vitest.config.ts`, `shared/src/protocol.ts`, `shared/src/types.ts`, `shared/src/guard.ts`, `shared/src/protocol.test.ts`
- Create: `server/package.json`, `server/tsconfig.json`, `web/package.json`, `web/tsconfig.json`, `web/vite.config.ts`, `web/index.html`, `web/src/main.tsx` (placeholder), `shared/src/hardening.test.ts`

**Interfaces:**
- Produces from `@quiz/shared` (`protocol.ts`):
  - `SettingsPatchSchema` / `type SettingsPatch = { lanIp?: string; wifi?: {ssid,password,security,hidden?} | null; hostPin?: string | null; captivePortal?: {enabled, markOnlineAfterJoin} }`
  - `type CaptiveStatus = { dns: 'off'|'on'|'failed'; http: 'off'|'on'|'failed' }`
  - `interface Runtime { roomCode; joinUrl; wifiQr: string|null; connected: Id[]; host?: { lanIps: string[]; lanIp: string; port: number; rttMs: Record<Id,number>; settings: AppSettings; captive: CaptiveStatus } }`
- Changed messages:
  - `ClientMsg` gains `hello.pin?: string` and `{ type:'settings', patch: SettingsPatch }`.
  - `ServerMsg` `welcome` is now `{ you, view, runtime }` and `view` is now `{ seq, view, runtime }`.
- New guard code: `bad-amount`, returned for non-integer or negative `ddWager`/`finalWager` amounts and non-integer `adjust` deltas.

- [ ] **Step 1: Write the config and package files**

`package.json` (replace):
```json
{
  "name": "quiz-board",
  "private": true,
  "type": "module",
  "engines": { "node": ">=22" },
  "workspaces": ["shared", "server", "web"],
  "scripts": {
    "test": "vitest run",
    "typecheck": "tsc -p shared && tsc -p server && tsc -p web",
    "build": "npm run build -w web",
    "start": "npm start -w server",
    "dev:server": "npm run dev -w server",
    "dev:web": "npm run dev -w web"
  },
  "devDependencies": {
    "typescript": "^5.6.3",
    "vitest": "^2.1.8"
  }
}
```

In `tsconfig.base.json`, add `"allowSyntheticDefaultImports": true` inside `compilerOptions`.

`vitest.config.ts` (replace):
```ts
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: { include: ['shared/src/**/*.test.ts', 'server/src/**/*.test.ts'] },
})
```

`server/package.json`:
```json
{
  "name": "@quiz/server",
  "private": true,
  "type": "module",
  "scripts": {
    "start": "tsx src/main.ts",
    "dev": "tsx watch src/main.ts"
  },
  "dependencies": {
    "@quiz/shared": "*",
    "tsx": "^4.19.2",
    "ws": "^8.18.0",
    "zod": "^3.23.8"
  },
  "devDependencies": {
    "@types/node": "^22.10.0",
    "@types/ws": "^8.5.13"
  }
}
```

`server/tsconfig.json`:
```json
{
  "extends": "../tsconfig.base.json",
  "compilerOptions": { "lib": ["ES2023"], "types": ["node"], "esModuleInterop": true },
  "include": ["src"]
}
```

`web/package.json`:
```json
{
  "name": "@quiz/web",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "vite build"
  },
  "dependencies": {
    "@quiz/shared": "*",
    "qrcode": "^1.5.4",
    "react": "^18.3.1",
    "react-dom": "^18.3.1"
  },
  "devDependencies": {
    "@types/qrcode": "^1.5.5",
    "@types/react": "^18.3.12",
    "@types/react-dom": "^18.3.1",
    "@vitejs/plugin-react": "^4.3.4",
    "vite": "^5.4.11"
  }
}
```

`web/tsconfig.json`:
```json
{
  "extends": "../tsconfig.base.json",
  "compilerOptions": { "jsx": "react-jsx", "types": ["vite/client"] },
  "include": ["src"]
}
```

`web/vite.config.ts`:
```ts
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Dev: run the server on :4000 (npm run dev:server) and Vite on :5173 (npm run dev:web).
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/ws': { target: 'ws://localhost:4000', ws: true },
      '/games': 'http://localhost:4000',
    },
  },
  build: { outDir: 'dist', emptyOutDir: true },
})
```

`web/index.html`:
```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover" />
    <meta name="theme-color" content="#0b0d12" />
    <title>Quiz Board</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
```

`web/src/main.tsx` (a placeholder that Task 4 replaces):
```tsx
import { createRoot } from 'react-dom/client'

createRoot(document.getElementById('root')!).render(<p>Quiz Board</p>)
```

- [ ] **Step 2: Install**

Run: `export PATH=/opt/homebrew/opt/node@22/bin:$PATH; npm install`
Expected: finishes, with `node_modules/@quiz/server` and `node_modules/@quiz/web` symlinked.

- [ ] **Step 3: Write the failing shared tests**

Append to `shared/src/protocol.test.ts`, inside `describe('parseClientMsg', …)`:
```ts
  it('accepts a host PIN and settings patches', () => {
    expect(parseClientMsg('{"type":"hello","v":1,"role":"host","pin":"1234"}').ok).toBe(true)
    const r = parseClientMsg(
      JSON.stringify({ type: 'settings', patch: { wifi: { ssid: 'Quiz', password: 'pw', security: 'WPA' }, hostPin: null, lanIp: '192.168.1.10' } }),
    )
    expect(r.ok).toBe(true)
    expect(parseClientMsg(JSON.stringify({ type: 'settings', patch: { wifi: { ssid: 'Q', password: 'p', security: 'WPA3' } } })).ok).toBe(false)
    expect(parseClientMsg(JSON.stringify({ type: 'settings', patch: { hostPin: '' } })).ok).toBe(false)
  })
```

`shared/src/hardening.test.ts`:
```ts
import { describe, expect, it } from 'vitest'
import { Log, testGame } from './testing'
import { EventSchema } from './types'

const started = () => new Log(testGame()).join('Anna', 'Ben').host({ type: 'gameStart' })

describe('guard: amounts', () => {
  it('refuses negative or fractional Daily Double wagers', () => {
    const l = started().host({ type: 'open', clueId: 'dd200', ddPlayerId: 'p1' })
    expect(() => l.add('p1', { type: 'ddWager', playerId: 'p1', amount: -5 })).toThrow(/bad-amount/)
    expect(() => l.add('p1', { type: 'ddWager', playerId: 'p1', amount: 10.5 })).toThrow(/bad-amount/)
  })
  it('refuses negative or fractional final wagers', () => {
    const l = started().host({ type: 'adjust', scorerId: 'p1', delta: 100 }).host({ type: 'finalStart' })
    expect(() => l.add('p1', { type: 'finalWager', playerId: 'p1', amount: -1 })).toThrow(/bad-amount/)
    expect(() => l.add('p1', { type: 'finalWager', playerId: 'p1', amount: 0.5 })).toThrow(/bad-amount/)
  })
  it('refuses fractional score adjustments', () => {
    expect(() => started().host({ type: 'adjust', scorerId: 'p1', delta: 2.5 })).toThrow(/bad-amount/)
  })
})

describe('event schema: timing fields are finite', () => {
  it('rejects Infinity and NaN', () => {
    const base = { seq: 1, t: 0, by: 'p1', type: 'buzz', playerId: 'p1', uncertaintyMs: 1, late: false }
    expect(EventSchema.safeParse({ ...base, reactionMs: Infinity }).success).toBe(false)
    expect(EventSchema.safeParse({ ...base, reactionMs: 5, uncertaintyMs: NaN }).success).toBe(false)
    expect(EventSchema.safeParse({ ...base, reactionMs: 5, t: Infinity }).success).toBe(false)
  })
})
```

Run: `export PATH=/opt/homebrew/opt/node@22/bin:$PATH; npx vitest run shared/src/protocol.test.ts shared/src/hardening.test.ts`
Expected: FAIL. The new protocol test fails (`settings` is unknown), as do the `bad-amount` and finite tests.

- [ ] **Step 4: Implement the shared changes**

In `shared/src/types.ts`, change these number fields:
- in `buzz`: `reactionMs: z.number().finite()` and `uncertaintyMs: z.number().finite().min(0)`
- in `choicePick`: `elapsedMs: z.number().finite().min(0)` and `uncertaintyMs: z.number().finite().min(0)`
- in `EventBaseSchema`: `t: z.number().finite()`

In `shared/src/guard.ts`:
- Insert this as the first line inside `case 'ddWager': {` and also as the first line inside `case 'finalWager': {`:
  ```ts
      if (!Number.isInteger(e.amount) || e.amount < 0) return 'bad-amount'
  ```
- Replace
  ```ts
    case 'adjust':
    case 'undo':
      return null
  ```
  with
  ```ts
    case 'adjust':
      return Number.isInteger(e.delta) ? null : 'bad-amount'
    case 'undo':
      return null
  ```

Replace `shared/src/protocol.ts` with:
```ts
import { z } from 'zod'
import { AppSettingsSchema, EventPayloadSchema, IdSchema, type AppSettings, type Id } from './types'
import type { Role, View } from './view'

export const PROTOCOL_VERSION = 1
const MAX_MESSAGE = 65536
const num = () => z.number().finite()

export const SettingsPatchSchema = z.object({
  lanIp: z.string().max(64).optional(),
  wifi: AppSettingsSchema.shape.wifi.unwrap().nullable().optional(),
  hostPin: z.string().min(1).max(32).nullable().optional(),
  captivePortal: z.object({ enabled: z.boolean(), markOnlineAfterJoin: z.boolean() }).optional(),
})
export type SettingsPatch = z.infer<typeof SettingsPatchSchema>

export const ClientMsgSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('hello'),
    v: z.number().int(),
    role: z.enum(['host', 'board', 'player']),
    room: z.string().max(8).optional(),
    token: z.string().max(64).optional(),
    pin: z.string().max(32).optional(),
  }),
  z.object({ type: z.literal('ping'), t0: num() }),
  z.object({ type: z.literal('join'), name: z.string().max(64), color: z.string().max(32) }),
  z.object({ type: z.literal('resume'), playerId: IdSchema }),
  z.object({ type: z.literal('buzz'), pressAt: num(), uncertaintyMs: num().min(0), seq: z.number().int() }),
  z.object({ type: z.literal('pick'), optionId: IdSchema, pressAt: num(), uncertaintyMs: num().min(0) }),
  z.object({ type: z.literal('wager'), amount: z.number().int().min(0) }),
  z.object({ type: z.literal('finalAnswer'), text: z.string().max(200).optional(), optionId: IdSchema.optional() }),
  z.object({ type: z.literal('health'), rttMs: num().min(0), jitterMs: num().min(0), uncertaintyMs: num().min(0) }),
  z.object({ type: z.literal('cmd'), cmd: EventPayloadSchema }),
  z.object({ type: z.literal('settings'), patch: SettingsPatchSchema }),
])
export type ClientMsg = z.infer<typeof ClientMsgSchema>

export interface CaptiveStatus {
  dns: 'off' | 'on' | 'failed'
  http: 'off' | 'on' | 'failed'
}

/** Live, non-event facts sent next to every view. `wifiQr` goes to board and host only; `host` to the host only. */
export interface Runtime {
  roomCode: string
  joinUrl: string
  wifiQr: string | null
  connected: Id[]
  host?: {
    lanIps: string[]
    lanIp: string
    port: number
    rttMs: Record<Id, number>
    settings: AppSettings
    captive: CaptiveStatus
  }
}

// ponytail: server → client messages come from our own server, so they are typed but not zod-checked
export type ServerMsg =
  | { type: 'welcome'; you: { role: Role; playerId?: Id; token?: string }; view: View; runtime: Runtime }
  | { type: 'pong'; t0: number; ts: number }
  | { type: 'view'; seq: number; view: View; runtime: Runtime }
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

- [ ] **Step 5: Run the tests, typecheck and build**

Run: `export PATH=/opt/homebrew/opt/node@22/bin:$PATH; npm test && npm run typecheck && npm run build`
Expected: all tests pass, `tsc` is clean for shared, server (which has no `src` files yet, so `tsc` may report "No inputs were found"; see below) and web, and `vite build` writes `web/dist/index.html`.
If `tsc -p server` or `tsc -p web` can't resolve `@quiz/shared` (its `exports` points at a `.ts` file), add `"allowImportingTsExtensions": true` to `tsconfig.base.json` (it's allowed because `noEmit` is on) and note it in your report.
`tsc -p server` fails with TS18003 when `server/src` is empty. Create `server/src/main.ts` containing `export {}` as a placeholder, which Task 5 replaces.

- [ ] **Step 6: Commit**

```bash
git add package.json package-lock.json tsconfig.base.json vitest.config.ts server/package.json server/tsconfig.json server/src/main.ts web/package.json web/tsconfig.json web/vite.config.ts web/index.html web/src/main.tsx shared/src/protocol.ts shared/src/protocol.test.ts shared/src/types.ts shared/src/guard.ts shared/src/hardening.test.ts
git commit -m "chore: server and web workspaces; protocol settings, runtime envelope, amount checks" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Store (data directory)

**Files:**
- Create: `server/src/store.ts`
- Test: `server/src/store.test.ts`

**Interfaces:**
- Consumes from `@quiz/shared`: `AppSettingsSchema`, `GameSchema`, `EventSchema`, `sampleGame`, `roomCode`, and the types `AppSettings`, `Event`, `Game`, `Id`.
- Produces:
  ```ts
  interface SessionFile { gameId: Id; roomCode: string; createdAt: number }
  class Store {
    constructor(dir: string)                       // creates <dir>/games
    loadSettings(): AppSettings                    // defaults when missing
    saveSettings(s: AppSettings): void             // atomic
    listGames(): Id[]                              // sorted ids that have game.json
    loadGame(id: Id): Game                         // zod-parsed; throws on invalid
    saveGame(game: Game): void                     // atomic; creates images/
    imagePath(gameId: Id, name: string): string    // throws on unsafe id/name
    writeImage(gameId: Id, name: string, data: string | Buffer): void
    ensureSample(): Id                             // writes sample game + images once; returns 'sample'
    loadSession(gameId: Id): { session: SessionFile; events: Event[] } | null
    createSession(gameId: Id): { session: SessionFile; events: Event[] }
    appendEvent(gameId: Id, e: Event): void        // append + fsync
  }
  ```
- Safe ids match `/^[A-Za-z0-9_-]{1,64}$/`. Safe file names match `/^[A-Za-z0-9_-][A-Za-z0-9._-]{0,127}$/`.

- [ ] **Step 1: Write the failing test**

`server/src/store.test.ts`:
```ts
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_APP_SETTINGS, type Event } from '@quiz/shared'
import { Store } from './store'

let dir: string
let store: Store
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'quiz-store-'))
  store = new Store(dir)
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const ev = (seq: number): Event => ({ seq, t: 1, by: 'host', type: 'adjust', scorerId: 'p1', delta: seq })

describe('Store', () => {
  it('returns default settings and saves them atomically', () => {
    expect(store.loadSettings()).toEqual(DEFAULT_APP_SETTINGS)
    store.saveSettings({ ...DEFAULT_APP_SETTINGS, lanIp: '192.168.1.10' })
    expect(store.loadSettings().lanIp).toBe('192.168.1.10')
    expect(readdirSync(dir).filter((f) => f.endsWith('.tmp'))).toEqual([])
  })

  it('seeds the sample game and its images once', () => {
    expect(store.ensureSample()).toBe('sample')
    expect(store.listGames()).toEqual(['sample'])
    expect(store.loadGame('sample').title).toBe('Sample Quiz')
    expect(readFileSync(store.imagePath('sample', 'planet.svg'), 'utf8')).toMatch(/^<svg /)
    const g = store.loadGame('sample')
    store.saveGame({ ...g, title: 'Edited' })
    store.ensureSample()
    expect(store.loadGame('sample').title).toBe('Edited')
  })

  it('round-trips a session and its events', () => {
    store.ensureSample()
    expect(store.loadSession('sample')).toBeNull()
    const created = store.createSession('sample')
    expect(created.session.roomCode).toMatch(/^[A-Z]{4}$/)
    store.appendEvent('sample', ev(1))
    store.appendEvent('sample', ev(2))
    const loaded = store.loadSession('sample')!
    expect(loaded.session).toEqual(created.session)
    expect(loaded.events).toEqual([ev(1), ev(2)])
  })

  it('drops a half-written last line and rewrites the file', () => {
    store.ensureSample()
    store.createSession('sample')
    store.appendEvent('sample', ev(1))
    const path = join(dir, 'games', 'sample', 'session', 'events.jsonl')
    writeFileSync(path, readFileSync(path, 'utf8') + '{"seq":2,"t":1,"by":"ho')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(store.loadSession('sample')!.events).toEqual([ev(1)])
    expect(warn).toHaveBeenCalledOnce()
    warn.mockRestore()
    expect(readFileSync(path, 'utf8')).toBe(JSON.stringify(ev(1)) + '\n')
  })

  it('refuses to load a log with a corrupt line in the middle', () => {
    store.ensureSample()
    store.createSession('sample')
    const path = join(dir, 'games', 'sample', 'session', 'events.jsonl')
    writeFileSync(path, `${JSON.stringify(ev(1))}\nnot json\n${JSON.stringify(ev(3))}\n`)
    expect(() => store.loadSession('sample')).toThrow(/line 2/)
  })

  it('rejects unsafe game ids and image names', () => {
    expect(() => store.loadGame('../etc')).toThrow(/unsafe/)
    expect(() => store.imagePath('sample', '../game.json')).toThrow(/unsafe/)
    expect(() => store.imagePath('sample', '.hidden')).toThrow(/unsafe/)
  })
})
```

- [ ] **Step 2: Run it to see it fail**

Run: `export PATH=/opt/homebrew/opt/node@22/bin:$PATH; npx vitest run server/src/store.test.ts`
Expected: FAIL, because `./store` can't be resolved.

- [ ] **Step 3: Implement**

`server/src/store.ts`:
```ts
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { AppSettingsSchema, EventSchema, GameSchema, roomCode, sampleGame, type AppSettings, type Event, type Game, type Id } from '@quiz/shared'

const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/
const SAFE_FILE = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,127}$/

const SessionFileSchema = z.object({ gameId: z.string(), roomCode: z.string().regex(/^[A-Z]{4}$/), createdAt: z.number() })
export type SessionFile = z.infer<typeof SessionFileSchema>

/** Write to a temp file, fsync, then rename over the target, so a crash never leaves a half-written file. */
function atomicWrite(path: string, data: string | Buffer): void {
  const tmp = `${path}.tmp`
  const fd = openSync(tmp, 'w')
  try {
    writeFileSync(fd, data)
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
  renameSync(tmp, path)
}

// ponytail: synchronous fs on purpose; events arrive at human speed and must hit disk before the broadcast
export class Store {
  constructor(readonly dir: string) {
    mkdirSync(join(dir, 'games'), { recursive: true })
  }

  private gameDir(id: Id): string {
    if (!SAFE_ID.test(id)) throw new Error(`unsafe game id: ${id}`)
    return join(this.dir, 'games', id)
  }
  private sessionDir(gameId: Id): string {
    return join(this.gameDir(gameId), 'session')
  }

  loadSettings(): AppSettings {
    const p = join(this.dir, 'settings.json')
    return AppSettingsSchema.parse(existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : {})
  }
  saveSettings(s: AppSettings): void {
    atomicWrite(join(this.dir, 'settings.json'), JSON.stringify(AppSettingsSchema.parse(s), null, 2))
  }

  listGames(): Id[] {
    return readdirSync(join(this.dir, 'games'), { withFileTypes: true })
      .filter((d) => d.isDirectory() && SAFE_ID.test(d.name) && existsSync(join(this.dir, 'games', d.name, 'game.json')))
      .map((d) => d.name)
      .sort()
  }
  loadGame(id: Id): Game {
    return GameSchema.parse(JSON.parse(readFileSync(join(this.gameDir(id), 'game.json'), 'utf8')))
  }
  saveGame(game: Game): void {
    const d = this.gameDir(game.id)
    mkdirSync(join(d, 'images'), { recursive: true })
    atomicWrite(join(d, 'game.json'), JSON.stringify(GameSchema.parse(game), null, 2))
  }

  imagePath(gameId: Id, name: string): string {
    if (!SAFE_FILE.test(name)) throw new Error(`unsafe image name: ${name}`)
    return join(this.gameDir(gameId), 'images', name)
  }
  writeImage(gameId: Id, name: string, data: string | Buffer): void {
    mkdirSync(join(this.gameDir(gameId), 'images'), { recursive: true })
    atomicWrite(this.imagePath(gameId, name), data)
  }

  ensureSample(): Id {
    const { game, images } = sampleGame()
    if (!existsSync(join(this.gameDir(game.id), 'game.json'))) {
      this.saveGame(game)
      for (const [name, svg] of Object.entries(images)) this.writeImage(game.id, name, svg)
    }
    return game.id
  }

  loadSession(gameId: Id): { session: SessionFile; events: Event[] } | null {
    const d = this.sessionDir(gameId)
    const sp = join(d, 'session.json')
    if (!existsSync(sp)) return null
    const session = SessionFileSchema.parse(JSON.parse(readFileSync(sp, 'utf8')))
    const ep = join(d, 'events.jsonl')
    const lines = (existsSync(ep) ? readFileSync(ep, 'utf8') : '').split('\n').filter((l) => l.trim() !== '')
    const events: Event[] = []
    for (const [i, line] of lines.entries()) {
      try {
        events.push(EventSchema.parse(JSON.parse(line)))
      } catch (err) {
        if (i !== lines.length - 1) throw new Error(`events.jsonl line ${i + 1} is corrupt: ${(err as Error).message}`)
        console.warn(`[store] dropped a half-written last event in ${ep}`)
        atomicWrite(ep, lines.slice(0, -1).map((l) => `${l}\n`).join(''))
      }
    }
    return { session, events }
  }

  createSession(gameId: Id): { session: SessionFile; events: Event[] } {
    const d = this.sessionDir(gameId)
    mkdirSync(d, { recursive: true })
    const session: SessionFile = { gameId, roomCode: roomCode(), createdAt: Date.now() }
    atomicWrite(join(d, 'session.json'), JSON.stringify(session, null, 2))
    atomicWrite(join(d, 'events.jsonl'), '')
    return { session, events: [] }
  }

  appendEvent(gameId: Id, e: Event): void {
    const fd = openSync(join(this.sessionDir(gameId), 'events.jsonl'), 'a')
    try {
      writeFileSync(fd, `${JSON.stringify(e)}\n`)
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
  }
}
```

- [ ] **Step 4: Run the tests and the type check**

Run: `export PATH=/opt/homebrew/opt/node@22/bin:$PATH; npx vitest run server/src/store.test.ts && npm run typecheck`
Expected: 6 tests pass, and typecheck is clean.

- [ ] **Step 5: Commit**

```bash
git add server/src/store.ts server/src/store.test.ts
git commit -m "feat(server): data store with atomic writes and fsynced event log" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: LAN helpers, DNS responder and captive-portal HTTP

**Files:**
- Create: `server/src/lan.ts`, `server/src/dns.ts`, `server/src/captive.ts`, `docs/captive-portal-test.md`
- Test: `server/src/lan.test.ts`, `server/src/dns.test.ts`, `server/src/captive.test.ts`

**Interfaces:**
- From `lan.ts`:
  - `lanIps(): string[]` returns the non-internal IPv4 addresses.
  - `isLoopback(addr?: string): boolean`
  - `cleanIp(addr?: string): string` strips the `::ffff:` prefix.
- From `dns.ts`:
  - `dnsAnswer(query: Buffer, ip: string): Buffer | null` answers every A query with `ip`. Other query types get an empty answer, and malformed packets get `null`.
  - `startDns(getIp: () => string, port = 53): Promise<Socket>`
- From `captive.ts`:
  - `interface CaptiveOptions { playUrl: () => string; markOnline: () => boolean; hasJoined: (ip: string) => boolean }`
  - `captiveResponse(host: string | undefined, path: string, clientIp: string, o: CaptiveOptions): { status: number; headers: Record<string, string>; body: string }`
  - `startCaptive(o: CaptiveOptions, port = 80): Promise<Server>`
- **Captive rule:**
  - When `markOnline()` is on and `hasJoined(ip)` is true:
    - an Apple check (a path containing `hotspot-detect` or `library/test/success`, or the host `captive.apple.com`) gets 200 with the Apple `Success` page
    - `/generate_204` or `/gen_204` gets 204
    - `connecttest.txt` gets 200 `Microsoft Connect Test`
  - Everything else gets a 302 to `playUrl()`.
  - Every response carries `Cache-Control: no-store`.

- [ ] **Step 1: Write the failing tests**

`server/src/lan.test.ts`:
```ts
import { describe, expect, it } from 'vitest'
import { cleanIp, isLoopback, lanIps } from './lan'

describe('lan', () => {
  it('recognises loopback in all its forms', () => {
    expect(isLoopback('127.0.0.1')).toBe(true)
    expect(isLoopback('::1')).toBe(true)
    expect(isLoopback('::ffff:127.0.0.1')).toBe(true)
    expect(isLoopback('192.168.1.20')).toBe(false)
    expect(isLoopback(undefined)).toBe(false)
  })
  it('strips the IPv4-mapped prefix', () => {
    expect(cleanIp('::ffff:192.168.1.20')).toBe('192.168.1.20')
    expect(cleanIp(undefined)).toBe('')
  })
  it('lists IPv4 LAN addresses only', () => {
    for (const ip of lanIps()) expect(ip).toMatch(/^\d+\.\d+\.\d+\.\d+$/)
    expect(lanIps()).not.toContain('127.0.0.1')
  })
})
```

`server/src/dns.test.ts`:
```ts
import { createSocket } from 'node:dgram'
import { describe, expect, it } from 'vitest'
import { dnsAnswer, startDns } from './dns'

function query(name: string, qtype: number, id = 0x1234): Buffer {
  const labels = name.split('.').flatMap((l) => [l.length, ...Buffer.from(l)])
  const q = Buffer.from([...labels, 0, 0, 0, 0, 0])
  q.writeUInt16BE(qtype, labels.length + 1)
  q.writeUInt16BE(1, labels.length + 3)
  const h = Buffer.alloc(12)
  h.writeUInt16BE(id, 0)
  h.writeUInt16BE(0x0100, 2) // RD
  h.writeUInt16BE(1, 4)
  return Buffer.concat([h, q])
}

describe('dnsAnswer', () => {
  it('answers an A query with the given IP', () => {
    const r = dnsAnswer(query('captive.apple.com', 1), '192.168.1.10')!
    expect(r.readUInt16BE(0)).toBe(0x1234)
    expect(r.readUInt16BE(2) & 0x8000).toBe(0x8000) // QR: response
    expect(r.readUInt16BE(6)).toBe(1) // one answer
    expect([...r.subarray(r.length - 4)]).toEqual([192, 168, 1, 10])
  })
  it('gives no answers for AAAA and null for garbage', () => {
    const r = dnsAnswer(query('example.com', 28), '192.168.1.10')!
    expect(r.readUInt16BE(6)).toBe(0)
    expect(dnsAnswer(Buffer.from([1, 2, 3]), '1.2.3.4')).toBeNull()
  })
  it('answers over UDP', async () => {
    const server = await startDns(() => '10.0.0.5', 0)
    const port = server.address().port
    const client = createSocket('udp4')
    const reply = await new Promise<Buffer>((resolve) => {
      client.once('message', resolve)
      client.send(query('connectivitycheck.gstatic.com', 1), port, '127.0.0.1')
    })
    client.close()
    server.close()
    expect([...reply.subarray(reply.length - 4)]).toEqual([10, 0, 0, 5])
  })
})
```

`server/src/captive.test.ts`:
```ts
import { describe, expect, it } from 'vitest'
import { captiveResponse, startCaptive, type CaptiveOptions } from './captive'

const opts = (markOnline: boolean, joined: boolean): CaptiveOptions => ({
  playUrl: () => 'http://192.168.1.10:4000/play?room=ABCD',
  markOnline: () => markOnline,
  hasJoined: () => joined,
})

describe('captiveResponse', () => {
  it('redirects everything to the play page by default', () => {
    const r = captiveResponse('captive.apple.com', '/hotspot-detect.html', '192.168.1.50', opts(false, true))
    expect(r.status).toBe(302)
    expect(r.headers.Location).toBe('http://192.168.1.10:4000/play?room=ABCD')
    expect(r.headers['Cache-Control']).toBe('no-store')
  })
  it('redirects players who have not joined even with markOnline', () => {
    expect(captiveResponse('connectivitycheck.gstatic.com', '/generate_204', '192.168.1.50', opts(true, false)).status).toBe(302)
  })
  it('reports "online" to joined players when markOnline is on', () => {
    const apple = captiveResponse('captive.apple.com', '/hotspot-detect.html', '192.168.1.50', opts(true, true))
    expect(apple.status).toBe(200)
    expect(apple.body).toContain('Success')
    expect(captiveResponse('connectivitycheck.gstatic.com', '/generate_204', 'x', opts(true, true)).status).toBe(204)
    expect(captiveResponse('www.msftconnecttest.com', '/connecttest.txt', 'x', opts(true, true)).body).toBe('Microsoft Connect Test')
    expect(captiveResponse('example.com', '/news', 'x', opts(true, true)).status).toBe(302)
  })
  it('serves the redirect over HTTP', async () => {
    const server = await startCaptive(opts(false, false), 0)
    const addr = server.address()
    const port = typeof addr === 'object' && addr ? addr.port : 0
    const res = await fetch(`http://127.0.0.1:${port}/generate_204`, { redirect: 'manual' })
    server.close()
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('http://192.168.1.10:4000/play?room=ABCD')
  })
})
```

- [ ] **Step 2: Run them to see them fail**

Run: `export PATH=/opt/homebrew/opt/node@22/bin:$PATH; npx vitest run server/src/lan.test.ts server/src/dns.test.ts server/src/captive.test.ts`
Expected: FAIL, because the modules can't be resolved.

- [ ] **Step 3: Implement**

`server/src/lan.ts`:
```ts
import { networkInterfaces } from 'node:os'

/** Non-internal IPv4 addresses of this Mac, for the QR code. */
export function lanIps(): string[] {
  return Object.values(networkInterfaces())
    .flat()
    .filter((i) => i !== undefined && i.family === 'IPv4' && !i.internal)
    .map((i) => i!.address)
}

export function isLoopback(addr: string | undefined): boolean {
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1'
}

export function cleanIp(addr: string | undefined): string {
  return (addr ?? '').replace(/^::ffff:/, '')
}
```

`server/src/dns.ts`:
```ts
import { createSocket, type Socket } from 'node:dgram'

/** Build a DNS response that answers every A query with `ip` (other types: no answers). Null for malformed packets. */
export function dnsAnswer(query: Buffer, ip: string): Buffer | null {
  if (query.length < 12 || query.readUInt16BE(4) !== 1) return null
  let o = 12
  while (o < query.length && query[o] !== 0) o += query[o]! + 1
  if (o + 5 > query.length) return null
  const qtype = query.readUInt16BE(o + 1)
  const isA = qtype === 1
  const header = Buffer.alloc(12)
  query.copy(header, 0, 0, 2) // id
  header.writeUInt16BE(0x8480 | (query.readUInt16BE(2) & 0x0100), 2) // QR + AA + RA, copy RD
  header.writeUInt16BE(1, 4) // questions
  header.writeUInt16BE(isA ? 1 : 0, 6) // answers
  const question = query.subarray(12, o + 5)
  if (!isA) return Buffer.concat([header, question])
  const answer = Buffer.alloc(16)
  answer.writeUInt16BE(0xc00c, 0) // name: pointer to the question
  answer.writeUInt16BE(1, 2) // type A
  answer.writeUInt16BE(1, 4) // class IN
  answer.writeUInt32BE(60, 6) // TTL
  answer.writeUInt16BE(4, 10)
  ip.split('.').forEach((part, i) => answer.writeUInt8(Number(part), 12 + i))
  return Buffer.concat([header, question, answer])
}

export function startDns(getIp: () => string, port = 53): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const sock = createSocket('udp4')
    sock.on('message', (msg, rinfo) => {
      const reply = dnsAnswer(msg, getIp())
      if (reply) sock.send(reply, rinfo.port, rinfo.address)
    })
    sock.once('error', reject)
    sock.bind(port, () => {
      sock.off('error', reject)
      sock.on('error', (e) => console.warn(`[dns] ${e.message}`))
      resolve(sock)
    })
  })
}
```

`server/src/captive.ts`:
```ts
import { createServer, type Server } from 'node:http'
import { cleanIp } from './lan'

export interface CaptiveOptions {
  playUrl: () => string
  markOnline: () => boolean
  hasJoined: (ip: string) => boolean
}

const APPLE_SUCCESS = '<HTML><HEAD><TITLE>Success</TITLE></HEAD><BODY>Success</BODY></HTML>'

/** Answer a phone's connectivity check: redirect to the game, or say "online" to players who already joined. */
export function captiveResponse(
  host: string | undefined,
  path: string,
  clientIp: string,
  o: CaptiveOptions,
): { status: number; headers: Record<string, string>; body: string } {
  const base = { 'Cache-Control': 'no-store' }
  if (o.markOnline() && o.hasJoined(clientIp)) {
    if (/hotspot-detect|library\/test\/success/i.test(path) || /captive\.apple\.com/i.test(host ?? ''))
      return { status: 200, headers: { ...base, 'Content-Type': 'text/html' }, body: APPLE_SUCCESS }
    if (/\/(generate_204|gen_204)$/.test(path)) return { status: 204, headers: base, body: '' }
    if (/connecttest\.txt$/.test(path))
      return { status: 200, headers: { ...base, 'Content-Type': 'text/plain' }, body: 'Microsoft Connect Test' }
  }
  const url = o.playUrl()
  return { status: 302, headers: { ...base, Location: url, 'Content-Type': 'text/html' }, body: `<a href="${url}">Open the quiz</a>` }
}

export function startCaptive(o: CaptiveOptions, port = 80): Promise<Server> {
  const server = createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://x').pathname
    const r = captiveResponse(req.headers.host, path, cleanIp(req.socket.remoteAddress), o)
    res.writeHead(r.status, r.headers)
    res.end(r.body)
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '0.0.0.0', () => {
      server.off('error', reject)
      resolve(server)
    })
  })
}
```

`docs/captive-portal-test.md`:
```markdown
# Captive-portal test (M2 spike)

Goal: find out whether scanning the Wi-Fi QR code opens the join page by itself on real phones, and whether
"report online after join" keeps phones on Wi-Fi. Keep the portal only if it works on both iOS and Android.

## Setup
1. Router: WAN unplugged. In the router's DHCP settings, set the DNS server to the Mac's LAN IP. Save, then
   forget and rejoin the network on each phone (or toggle Wi-Fi) so they pick up the new DNS.
2. Start the server (`npm run build && npm start`). On the host screen, under Settings, turn on
   "Captive portal", leave "Report online after join" off, save, and restart the server.
3. On the host screen, check the captive status reads DNS on and HTTP on. If either says failed, macOS
   refused the port (see the server log); note it below and stop.
4. Allow incoming connections if the macOS firewall asks.

## For each phone
| # | Step | What to record |
|---|---|---|
| 1 | Airplane mode on, Wi-Fi on, scan the Wi-Fi QR | Does a sign-in sheet open with the join page? |
| 2 | Join with a name | Does the page work inside the sheet (live player list on the TV updates)? |
| 3 | Lock the screen for 30 s, unlock | Is the sheet still there? Does it reconnect as the same player? |
| 4 | Close the sheet, open the Play QR in the browser | Does "Continue as <name>?" appear? |
| 5 | Repeat 1–3 with "Report online after join" on | Does the sheet show "Done"? Does the phone stay on Wi-Fi with airplane mode off? |

## Results
| Phone (model, OS) | 1 sheet opens | 2 works in sheet | 3 survives lock | 4 resume offer | 5 stays on Wi-Fi | Notes |
|---|---|---|---|---|---|---|
|  |  |  |  |  |  |  |

Decision (fill in after testing): keep the portal on by default / keep off by default / remove.
```

- [ ] **Step 4: Run the tests and the type check**

Run: `export PATH=/opt/homebrew/opt/node@22/bin:$PATH; npx vitest run server/src/lan.test.ts server/src/dns.test.ts server/src/captive.test.ts && npm run typecheck`
Expected: 10 tests pass, and typecheck is clean.

- [ ] **Step 5: Commit**

```bash
git add server/src/lan.ts server/src/dns.ts server/src/captive.ts server/src/lan.test.ts server/src/dns.test.ts server/src/captive.test.ts docs/captive-portal-test.md
git commit -m "feat(server): LAN helpers, catch-all DNS and captive-portal responder (spike)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Web app (lobby, join, host)

**Files:**
- Replace: `web/src/main.tsx`
- Create:
  - `web/src/app.css`
  - `web/src/net/useServer.ts`
  - `web/src/ui/Qr.tsx`, `web/src/ui/colors.ts`, `web/src/ui/errors.ts`
  - `web/src/board/BoardPage.tsx`, `web/src/board/Lobby.tsx`
  - `web/src/play/PlayPage.tsx`
  - `web/src/host/HostPage.tsx`, `web/src/host/SettingsForm.tsx`, `web/src/host/pin.ts`

**Interfaces:**
- Consumes from `@quiz/shared` (Task 1): `PROTOCOL_VERSION`, `ClientMsg`, `ServerMsg`, `Runtime`, `View`, `PublicView`, `HostView`, `Role` and `EventPayload`.
- Produces `useServer(role, { room?, pin? })`, which returns `{ status: 'connecting'|'open'|'closed'|'kicked'|'refused'; view; runtime; playerId; resumeOffer; error; rttMs; send(msg) }`.
- Pages: `/board` (and `/board?host=1`), `/play?room=CODE` and `/host`. Any other path shows links to `/host` and `/board`.
- This task has no automated tests. The UI is verified by `tsc`, `vite build` and Task 6's browser check, and Playwright arrives in M5. The protocol itself is covered by Task 5's integration tests.

- [ ] **Step 1: Write the files**

`web/src/ui/colors.ts`:
```ts
/** Player colours: vivid, distinct, readable on the dark board. */
export const PLAYER_COLORS = [
  '#ef4444', '#f97316', '#eab308', '#84cc16', '#22c55e', '#14b8a6',
  '#06b6d4', '#3b82f6', '#6366f1', '#a855f7', '#ec4899', '#f43f5e',
] as const
```

`web/src/ui/errors.ts`:
```ts
const TEXT: Record<string, string> = {
  'name-taken': 'That name is already taken. Try another.',
  'bad-name': 'Use 1 to 16 characters for your name.',
  room: 'This game code is not running. Scan the QR code on the TV again.',
  version: 'The game was updated. Please reload the page.',
  'local-only': 'The host screen only opens on the quiz Mac. Set a host PIN there to allow other devices.',
  'pin-required': 'Enter the host PIN.',
  'bad-pin': 'Wrong PIN. Try again.',
  'no-resume': 'Could not continue as that player. Join as someone new.',
}

export const errorText = (code?: string): string => (code && TEXT[code]) || 'Something went wrong. Please try again.'
```

`web/src/host/pin.ts`:
```ts
const PIN_KEY = 'quiz:pin'

export function readPin(): string | undefined {
  try {
    return sessionStorage.getItem(PIN_KEY) ?? undefined
  } catch {
    return undefined
  }
}

export function savePin(pin: string): void {
  try {
    sessionStorage.setItem(PIN_KEY, pin)
  } catch {
    // private mode: the PIN lasts until the page reloads
  }
}
```

`web/src/net/useServer.ts`:
```ts
import { useCallback, useEffect, useRef, useState } from 'react'
import { PROTOCOL_VERSION, type ClientMsg, type Role, type Runtime, type ServerMsg, type View } from '@quiz/shared'

export type ConnStatus = 'connecting' | 'open' | 'closed' | 'kicked' | 'refused'

export interface ServerState {
  status: ConnStatus
  view: View | null
  runtime: Runtime | null
  playerId: string | null
  resumeOffer: { playerId: string; name: string } | null
  error: { code: string; message: string } | null
  rttMs: number | null
}

const INITIAL: ServerState = { status: 'connecting', view: null, runtime: null, playerId: null, resumeOffer: null, error: null, rttMs: null }

/** Error codes after which the server closes the socket and retrying cannot help. */
const REFUSED = new Set(['version', 'room', 'local-only', 'pin-required', 'bad-pin'])

export const tokenKey = (room: string) => `quiz:token:${room}`

export const local = {
  get(k: string): string | null {
    try {
      return localStorage.getItem(k)
    } catch {
      return null
    }
  },
  set(k: string, v: string): void {
    try {
      localStorage.setItem(k, v)
    } catch {
      // private mode: reconnect falls back to the server's resume-by-IP offer
    }
  },
  del(k: string): void {
    try {
      localStorage.removeItem(k)
    } catch {
      // ignore
    }
  },
}

function jitter(xs: number[]): number {
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length
  return Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / xs.length)
}

/** One WebSocket to the quiz server: hello, reconnect with backoff, ping/health, token storage. */
export function useServer(role: Role, opts: { room?: string; pin?: string } = {}) {
  const [state, setState] = useState<ServerState>(INITIAL)
  const wsRef = useRef<WebSocket | null>(null)
  const { room, pin } = opts

  const send = useCallback((m: ClientMsg) => {
    const ws = wsRef.current
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m))
  }, [])

  useEffect(() => {
    let stopped = false
    let refused = false
    let retry = 500
    let retryTimer: number | undefined
    let pinger: number | undefined
    let lastHealth = 0
    const rtts: number[] = []

    const connect = () => {
      window.clearTimeout(retryTimer)
      const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`)
      wsRef.current = ws
      setState((s) => ({ ...s, status: 'connecting' }))

      ws.onopen = () => {
        retry = 500
        const token = room ? (local.get(tokenKey(room)) ?? undefined) : undefined
        const hello: ClientMsg = { type: 'hello', v: PROTOCOL_VERSION, role, room, token, pin }
        ws.send(JSON.stringify(hello))
        pinger = window.setInterval(() => ws.send(JSON.stringify({ type: 'ping', t0: performance.now() } satisfies ClientMsg)), 2000)
      }

      ws.onmessage = (ev) => {
        const m = JSON.parse(String(ev.data)) as ServerMsg
        switch (m.type) {
          case 'welcome':
            if (m.you.token && room) local.set(tokenKey(room), m.you.token)
            setState((s) => ({
              ...s,
              status: 'open',
              error: null,
              view: m.view,
              runtime: m.runtime,
              playerId: m.you.playerId ?? null,
              resumeOffer: m.you.playerId ? null : s.resumeOffer,
            }))
            return
          case 'view':
            setState((s) => ({ ...s, view: m.view, runtime: m.runtime }))
            return
          case 'resumeOffer':
            setState((s) => ({ ...s, resumeOffer: { playerId: m.playerId, name: m.name } }))
            return
          case 'pong': {
            const rtt = performance.now() - m.t0
            rtts.push(rtt)
            if (rtts.length > 10) rtts.shift()
            setState((s) => ({ ...s, rttMs: Math.round(rtt) }))
            if (role === 'player' && Date.now() - lastHealth > 5000) {
              lastHealth = Date.now()
              const health: ClientMsg = { type: 'health', rttMs: rtt, jitterMs: jitter(rtts), uncertaintyMs: Math.min(...rtts) / 2 }
              ws.send(JSON.stringify(health))
            }
            return
          }
          case 'error':
            if (REFUSED.has(m.code)) refused = true
            setState((s) => ({ ...s, error: { code: m.code, message: m.message }, status: refused ? 'refused' : s.status }))
            return
          case 'kicked':
            stopped = true
            if (room) local.del(tokenKey(room))
            setState((s) => ({ ...s, status: 'kicked' }))
            return
        }
      }

      ws.onclose = () => {
        window.clearInterval(pinger)
        if (stopped || refused) return
        setState((s) => ({ ...s, status: 'closed' }))
        retryTimer = window.setTimeout(connect, retry)
        retry = Math.min(retry * 2, 5000)
      }
    }

    const onVisible = () => {
      if (document.visibilityState === 'visible' && !stopped && !refused && wsRef.current?.readyState === WebSocket.CLOSED) {
        retry = 500
        connect()
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    connect()
    return () => {
      stopped = true
      document.removeEventListener('visibilitychange', onVisible)
      window.clearTimeout(retryTimer)
      window.clearInterval(pinger)
      wsRef.current?.close()
    }
  }, [role, room, pin])

  return { ...state, send }
}
```

`web/src/ui/Qr.tsx`:
```tsx
import * as QRCode from 'qrcode'
import { useEffect, useState } from 'react'

/** QR code rendered locally to SVG (no network). */
export function Qr({ text, size = 320 }: { text: string; size?: number }) {
  const [svg, setSvg] = useState('')
  useEffect(() => {
    let live = true
    QRCode.toString(text, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#ffffff' } })
      .then((s) => {
        if (live) setSvg(s)
      })
      .catch(() => {
        if (live) setSvg('')
      })
    return () => {
      live = false
    }
  }, [text])
  // The SVG comes from the qrcode library, not from user input.
  return <div className="qr" style={{ width: size, height: size }} dangerouslySetInnerHTML={{ __html: svg }} />
}
```

`web/src/board/Lobby.tsx`:
```tsx
import type { CSSProperties } from 'react'
import type { HostView, PublicView, Runtime } from '@quiz/shared'
import { Qr } from '../ui/Qr'

export function Lobby({ view, runtime }: { view: PublicView | HostView; runtime: Runtime }) {
  const players: { id: string; name: string; color: string }[] = view.role === 'host' ? view.state.players : view.players
  return (
    <main className="lobby">
      <h1>Quiz Board</h1>
      <p className="tip">Airplane mode on → Wi-Fi on → scan</p>
      <div className="qrs">
        {runtime.wifiQr && (
          <figure>
            <Qr text={runtime.wifiQr} />
            <figcaption>1 · Join the Wi-Fi</figcaption>
          </figure>
        )}
        <figure>
          <Qr text={runtime.joinUrl} />
          <figcaption>{runtime.wifiQr ? '2 · ' : ''}Open the game</figcaption>
        </figure>
      </div>
      <p className="url">{runtime.joinUrl}</p>
      <p className="room">
        Room <b>{runtime.roomCode}</b>
      </p>
      <ul className="players">
        {players.map((p) => (
          <li key={p.id} className={runtime.connected.includes(p.id) ? 'on' : 'off'} style={{ '--c': p.color } as CSSProperties}>
            {p.name}
          </li>
        ))}
      </ul>
    </main>
  )
}
```

`web/src/board/BoardPage.tsx`:
```tsx
import { readPin } from '../host/pin'
import { useServer } from '../net/useServer'
import { errorText } from '../ui/errors'
import { Lobby } from './Lobby'

export function BoardPage({ host }: { host: boolean }) {
  const s = useServer(host ? 'host' : 'board', { pin: host ? readPin() : undefined })
  if (s.status === 'refused')
    return (
      <main className="center">
        <h1>{errorText(s.error?.code)}</h1>
      </main>
    )
  if (!s.view || !s.runtime)
    return (
      <main className="center">
        <p>Connecting…</p>
      </main>
    )
  const phase = s.view.role === 'host' ? s.view.state.phase : s.view.phase
  if (phase === 'lobby') return <Lobby view={s.view} runtime={s.runtime} />
  return (
    <main className="center">
      <h1>Game in progress</h1>
      <p className="muted">The game board arrives in the next milestone.</p>
    </main>
  )
}
```

`web/src/play/PlayPage.tsx`:
```tsx
import { useState, type CSSProperties, type FormEvent } from 'react'
import { useServer } from '../net/useServer'
import { PLAYER_COLORS } from '../ui/colors'
import { errorText } from '../ui/errors'

function Center({ text }: { text: string }) {
  return (
    <main className="phone center">
      <p>{text}</p>
    </main>
  )
}

function JoinForm({ error, onJoin }: { error?: string; onJoin: (name: string, color: string) => void }) {
  const [name, setName] = useState('')
  const [color, setColor] = useState<string>(PLAYER_COLORS[0])
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (name.trim()) onJoin(name.trim(), color)
  }
  return (
    <main className="phone">
      <form className="join" onSubmit={submit}>
        <h1>Join the quiz</h1>
        <label>
          Your name
          <input value={name} maxLength={16} onChange={(e) => setName(e.target.value)} autoComplete="off" enterKeyHint="go" />
        </label>
        <fieldset className="swatches">
          <legend>Pick a colour</legend>
          {PLAYER_COLORS.map((c) => (
            <button
              type="button"
              key={c}
              aria-label={`Colour ${c}`}
              aria-pressed={c === color}
              className="swatch"
              style={{ '--c': c } as CSSProperties}
              onClick={() => setColor(c)}
            />
          ))}
        </fieldset>
        {error && <p className="warn">{errorText(error)}</p>}
        <button className="big" type="submit" disabled={!name.trim()}>
          Join
        </button>
      </form>
    </main>
  )
}

export function PlayPage() {
  const room = (new URLSearchParams(location.search).get('room') ?? '').toUpperCase()
  const s = useServer('player', { room })
  const [declined, setDeclined] = useState(false)

  if (!room) return <Center text="Scan the QR code on the TV to join." />
  if (s.status === 'kicked') return <Center text="You were removed from this game." />
  if (s.status === 'refused') return <Center text={errorText(s.error?.code)} />
  if (s.view?.role !== 'player') return <Center text="Connecting…" />

  const offer = s.resumeOffer
  if (!s.playerId && offer && !declined)
    return (
      <main className="phone center">
        <h1>Continue as {offer.name}?</h1>
        <button className="big" onClick={() => s.send({ type: 'resume', playerId: offer.playerId })}>
          Yes, that's me
        </button>
        <button className="link" onClick={() => setDeclined(true)}>
          No, join as someone new
        </button>
      </main>
    )
  if (!s.playerId) return <JoinForm error={s.error?.code} onJoin={(name, color) => s.send({ type: 'join', name, color })} />

  const me = s.view.players.find((p) => p.id === s.playerId)
  if (!me) return <Center text="Connecting…" />
  return (
    <main className="phone joined" style={{ '--c': me.color } as CSSProperties}>
      <p className="muted">You're in</p>
      <h1>{me.name}</h1>
      <p className="score">{s.view.scores[me.scorerId] ?? 0}</p>
      <p className="muted">Keep this page open, and turn off auto-lock so your screen stays on.</p>
      {s.status !== 'open' && <p className="warn">Reconnecting…</p>}
    </main>
  )
}
```

`web/src/host/SettingsForm.tsx`:
```tsx
import { useState, type FormEvent } from 'react'
import type { ClientMsg, Runtime } from '@quiz/shared'

type HostRuntime = NonNullable<Runtime['host']>
type Security = 'WPA' | 'WEP' | 'nopass'

export function SettingsForm({ host, send }: { host: HostRuntime; send: (m: ClientMsg) => void }) {
  const st = host.settings
  const [ssid, setSsid] = useState(st.wifi?.ssid ?? '')
  const [password, setPassword] = useState(st.wifi?.password ?? '')
  const [security, setSecurity] = useState<Security>(st.wifi?.security ?? 'WPA')
  const [hidden, setHidden] = useState(st.wifi?.hidden ?? false)
  const [lanIp, setLanIp] = useState(host.lanIp)
  const [pin, setPin] = useState(st.hostPin ?? '')
  const [captive, setCaptive] = useState(st.captivePortal.enabled)
  const [online, setOnline] = useState(st.captivePortal.markOnlineAfterJoin)
  const [saved, setSaved] = useState(false)

  const save = (e: FormEvent) => {
    e.preventDefault()
    send({
      type: 'settings',
      patch: {
        lanIp,
        wifi: ssid.trim() ? { ssid: ssid.trim(), password, security, hidden } : null,
        hostPin: pin.trim() || null,
        captivePortal: { enabled: captive, markOnlineAfterJoin: online },
      },
    })
    setSaved(true)
  }
  const changed = () => setSaved(false)

  return (
    <form className="settings" onSubmit={save} onChange={changed}>
      <h2>Settings</h2>
      <fieldset>
        <legend>Wi-Fi for the QR code</legend>
        <label>
          Network name
          <input value={ssid} onChange={(e) => setSsid(e.target.value)} />
        </label>
        <label>
          Password
          <input value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <label>
          Security
          <select value={security} onChange={(e) => setSecurity(e.target.value as Security)}>
            <option value="WPA">WPA/WPA2/WPA3</option>
            <option value="WEP">WEP</option>
            <option value="nopass">None</option>
          </select>
        </label>
        <label className="check">
          <input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} /> Hidden network
        </label>
      </fieldset>
      <fieldset>
        <legend>Network</legend>
        <label>
          Address in the QR code
          <select value={lanIp} onChange={(e) => setLanIp(e.target.value)}>
            {[...new Set([host.lanIp, ...host.lanIps])].map((ip) => (
              <option key={ip}>{ip}</option>
            ))}
          </select>
        </label>
        <label>
          Host PIN (lets other devices open the host screen)
          <input value={pin} inputMode="numeric" maxLength={32} onChange={(e) => setPin(e.target.value)} placeholder="none" />
        </label>
      </fieldset>
      <fieldset>
        <legend>Captive portal (experimental, applies after restarting the server)</legend>
        <label className="check">
          <input type="checkbox" checked={captive} onChange={(e) => setCaptive(e.target.checked)} /> Open the join page after the Wi-Fi scan
        </label>
        <label className="check">
          <input type="checkbox" checked={online} onChange={(e) => setOnline(e.target.checked)} /> Report "online" to phones that joined
        </label>
        <p className="muted">
          DNS: {host.captive.dns} · HTTP: {host.captive.http}
        </p>
      </fieldset>
      <button type="submit">{saved ? 'Saved' : 'Save settings'}</button>
    </form>
  )
}
```

`web/src/host/HostPage.tsx`:
```tsx
import { useState, type CSSProperties, type FormEvent } from 'react'
import type { EventPayload, Runtime } from '@quiz/shared'
import { useServer } from '../net/useServer'
import { PLAYER_COLORS } from '../ui/colors'
import { errorText } from '../ui/errors'
import { readPin, savePin } from './pin'
import { SettingsForm } from './SettingsForm'

function health(rt: Runtime, id: string): { cls: string; label: string } {
  if (!rt.connected.includes(id)) return { cls: 'off', label: 'offline' }
  const ms = rt.host?.rttMs[id]
  if (ms === undefined) return { cls: 'on', label: 'online' }
  return { cls: ms < 50 ? 'good' : ms < 150 ? 'ok' : 'bad', label: `${ms} ms` }
}

function PinForm({ wrong, onPin }: { wrong: boolean; onPin: (pin: string) => void }) {
  const [pin, setPin] = useState('')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (pin) onPin(pin)
  }
  return (
    <main className="center">
      <form onSubmit={submit} className="pin">
        <h1>Host PIN</h1>
        <input value={pin} inputMode="numeric" onChange={(e) => setPin(e.target.value)} autoFocus />
        {wrong && <p className="warn">{errorText('bad-pin')}</p>}
        <button type="submit">Open host screen</button>
      </form>
    </main>
  )
}

export function HostPage() {
  const [pin, setPin] = useState(readPin)
  const s = useServer('host', { pin })

  if (s.status === 'refused') {
    const code = s.error?.code
    if (code === 'pin-required' || code === 'bad-pin')
      return (
        <PinForm
          wrong={code === 'bad-pin'}
          onPin={(p) => {
            savePin(p)
            setPin(p)
          }}
        />
      )
    return (
      <main className="center">
        <h1>{errorText(code)}</h1>
      </main>
    )
  }
  if (s.view?.role !== 'host' || !s.runtime?.host)
    return (
      <main className="center">
        <p>Connecting…</p>
      </main>
    )

  const { state } = s.view
  const rt = s.runtime
  const cmd = (c: EventPayload) => s.send({ type: 'cmd', cmd: c })

  return (
    <main className="host">
      <header>
        <h1>Quiz Board · host</h1>
        <span>
          Room <b>{rt.roomCode}</b>
        </span>
        <a href="/board" target="_blank" rel="noreferrer">
          Open board
        </a>
        {state.phase === 'lobby' && <button onClick={() => cmd({ type: 'gameStart' })}>Start game</button>}
      </header>
      {s.error && <p className="warn">{errorText(s.error.code)}</p>}
      <section>
        <h2>Players ({state.players.length})</h2>
        <table className="players-table">
          <tbody>
            {state.players.map((p) => {
              const h = health(rt, p.id)
              return (
                <tr key={p.id}>
                  <td>
                    <select
                      aria-label={`Colour for ${p.name}`}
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
                  </td>
                  <td className="name">{p.name}</td>
                  <td>
                    <span className={`dot ${h.cls}`} /> {h.label}
                  </td>
                  <td>
                    <button
                      onClick={() => {
                        const name = window.prompt(`Rename ${p.name}`, p.name)
                        if (name && name.trim() !== p.name) cmd({ type: 'playerRename', playerId: p.id, name: name.trim() })
                      }}
                    >
                      Rename
                    </button>
                    <button
                      className="danger"
                      onClick={() => {
                        if (window.confirm(`Remove ${p.name} from the game?`)) cmd({ type: 'playerKick', playerId: p.id })
                      }}
                    >
                      Kick
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {state.players.length === 0 && <p className="muted">Nobody has joined yet. Phones join at {rt.joinUrl}</p>}
      </section>
      <SettingsForm host={s.runtime.host} send={s.send} />
    </main>
  )
}
```

`web/src/main.tsx` (replace):
```tsx
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './app.css'
import { BoardPage } from './board/BoardPage'
import { HostPage } from './host/HostPage'
import { PlayPage } from './play/PlayPage'

function Home() {
  return (
    <main className="center">
      <h1>Quiz Board</h1>
      <p>
        <a href="/host">Host screen</a> · <a href="/board">Board (TV)</a>
      </p>
    </main>
  )
}

const path = location.pathname
const page =
  path === '/host' ? (
    <HostPage />
  ) : path === '/board' ? (
    <BoardPage host={new URLSearchParams(location.search).get('host') === '1'} />
  ) : path === '/play' ? (
    <PlayPage />
  ) : (
    <Home />
  )

createRoot(document.getElementById('root')!).render(<StrictMode>{page}</StrictMode>)
```

`web/src/app.css`:
```css
:root {
  color-scheme: dark;
  --bg: #0b0d12;
  --fg: #f5f7fa;
  --muted: #9aa3b2;
  --card: #171b24;
  --line: #2a3140;
  --accent: #4f8cff;
  --good: #22c55e;
  --ok: #f59e0b;
  --bad: #ef4444;
  font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  font-weight: 500;
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--fg); }
a { color: var(--accent); }
button {
  font: inherit; font-weight: 600; color: var(--fg); background: var(--card);
  border: 1px solid var(--line); border-radius: 999px; padding: 0.5em 1.1em; cursor: pointer;
}
button:disabled { opacity: 0.4; cursor: default; }
button.danger { border-color: var(--bad); }
button.link { background: none; border: none; color: var(--accent); }
input, select {
  font: inherit; color: var(--fg); background: var(--card);
  border: 1px solid var(--line); border-radius: 12px; padding: 0.6em 0.8em; width: 100%;
}
.muted { color: var(--muted); }
.warn { color: var(--ok); font-weight: 600; }
.center {
  min-height: 100dvh; display: flex; flex-direction: column; align-items: center; justify-content: center;
  gap: 1rem; padding: 16px; text-align: center;
}

/* Board lobby (TV) */
.lobby { min-height: 100dvh; display: flex; flex-direction: column; align-items: center; gap: 2vh; padding: 4vh 4vw; text-align: center; }
.lobby h1 { font-size: 6vh; margin: 0; font-weight: 800; }
.lobby .tip { font-size: 3vh; color: var(--muted); margin: 0; }
.lobby .qrs { display: flex; gap: 6vw; justify-content: center; flex-wrap: wrap; }
.lobby figure { margin: 0; display: flex; flex-direction: column; align-items: center; gap: 1.5vh; }
.lobby figcaption { font-size: 3.2vh; font-weight: 700; }
.qr { background: #fff; padding: 12px; border-radius: 20px; }
.qr svg { display: block; width: 100%; height: 100%; }
.lobby .url { font-size: 2.6vh; font-weight: 600; margin: 0; }
.lobby .room { font-size: 3vh; margin: 0; }
.lobby .players { list-style: none; padding: 0; margin: 2vh 0 0; display: flex; flex-wrap: wrap; gap: 1vh 1vw; justify-content: center; }
.lobby .players li { font-size: 3vh; font-weight: 700; padding: 0.4em 1em; border-radius: 999px; background: var(--c); color: #0b0d12; }
.lobby .players li.off { opacity: 0.45; }

/* Phone */
.phone {
  min-height: 100dvh; padding: 24px 16px; touch-action: manipulation;
  user-select: none; -webkit-user-select: none; overscroll-behavior: none;
}
.phone input { user-select: text; -webkit-user-select: text; font-size: 1.2rem; }
.phone .big { width: 100%; font-size: 1.3rem; padding: 0.9em; background: var(--accent); border: none; }
.join { display: flex; flex-direction: column; gap: 1.2rem; max-width: 420px; margin: 0 auto; }
.join label { display: flex; flex-direction: column; gap: 0.4rem; font-weight: 600; }
.swatches { border: none; padding: 0; margin: 0; display: grid; grid-template-columns: repeat(6, 1fr); gap: 10px; }
.swatches legend { font-weight: 600; margin-bottom: 0.4rem; }
.swatch { aspect-ratio: 1; padding: 0; border-radius: 50%; background: var(--c); border: 3px solid transparent; }
.swatch[aria-pressed='true'] { border-color: var(--fg); }
.joined { display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; gap: 0.6rem; }
.joined h1 { font-size: 2.6rem; margin: 0; color: var(--c); }
.joined .score { font-size: 3rem; font-weight: 800; margin: 0; }

/* Host */
.host { max-width: 960px; margin: 0 auto; padding: 16px; display: flex; flex-direction: column; gap: 24px; }
.host header { display: flex; flex-wrap: wrap; align-items: center; gap: 16px; }
.host header h1 { font-size: 1.4rem; margin: 0; margin-right: auto; }
.players-table { width: 100%; border-collapse: collapse; }
.players-table td { padding: 8px; border-bottom: 1px solid var(--line); }
.players-table td:last-child { text-align: right; white-space: nowrap; }
.players-table td:last-child button { margin-left: 8px; }
.players-table .name { font-weight: 700; }
.swatch-select { width: 3em; color: transparent; background: var(--c); }
.dot { display: inline-block; width: 10px; height: 10px; border-radius: 50%; background: var(--muted); }
.dot.good { background: var(--good); }
.dot.ok { background: var(--ok); }
.dot.bad { background: var(--bad); }
.dot.on { background: var(--accent); }
.settings { display: flex; flex-direction: column; gap: 16px; }
.settings fieldset { border: 1px solid var(--line); border-radius: 16px; padding: 16px; display: flex; flex-direction: column; gap: 12px; }
.settings label { display: flex; flex-direction: column; gap: 6px; }
.settings label.check { flex-direction: row; align-items: center; gap: 8px; }
.settings label.check input { width: auto; }
.settings button[type='submit'] { align-self: flex-start; }
.pin { display: flex; flex-direction: column; gap: 12px; width: min(320px, 100%); }
```

- [ ] **Step 2: Typecheck and build**

Run: `export PATH=/opt/homebrew/opt/node@22/bin:$PATH; npm run typecheck && npm run build`
Expected: no type errors, and `vite build` writes `web/dist/` without warnings except possibly a chunk-size notice.

- [ ] **Step 3: Commit**

```bash
git add web/src
git commit -m "feat(web): lobby with QR codes, phone join and reconnect, host players and settings" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Hub, HTTP and server entry point (integration)

**Files:**
- Create: `server/src/hub.ts`, `server/src/http.ts`
- Replace: `server/src/main.ts`
- Test: `server/src/server.test.ts`, `server/src/hub.test.ts`

**Interfaces:**
- Consumes:
  - `Store` (Task 2): `new Store(dir)`, `loadSettings`, `saveSettings`, `listGames`, `loadGame`, `ensureSample`, `loadSession`, `createSession`, `appendEvent`, `imagePath`. Also `SessionFile`.
  - `lan.ts`, `dns.ts`, `captive.ts` (Task 3).
  - From `@quiz/shared`: `guard`, `reduce`, `viewFor`, `undoTarget`, `parseClientMsg`, `PROTOCOL_VERSION`, `wifiQrString`, `newId`, `newToken`, `playerById`, and the types.
- Produces from `hub.ts`:
  - `hostAccess(loopback: boolean, pin?: string, hostPin?: string): 'ok' | 'local-only' | 'pin-required' | 'bad-pin'`
  - `class Hub`, with these members:
    - `settings`, `game`, `session`, `events`, `state`, `captive: CaptiveStatus`
    - `lanIp()`, `joinUrl()`, `hasJoined(ip)`, `connectedIds()`
    - `attach(wss)`, `append(by, payload): string | null`, `broadcast(onlyHosts?)`, `close()`
- Produces from `http.ts`: `createHttpHandler(webDir, store, hub)`.
- Produces from `main.ts`: `startServer({ dataDir, webDir, port, portTries?, captive? }): Promise<{ port; hub; close(): Promise<void> }>`. When run directly, it starts with `data/` and `web/dist/` at the repo root.

- [ ] **Step 1: Write the failing tests**

`server/src/hub.test.ts`:
```ts
import { describe, expect, it } from 'vitest'
import { hostAccess } from './hub'

describe('hostAccess', () => {
  it('always allows loopback', () => expect(hostAccess(true, undefined, undefined)).toBe('ok'))
  it('refuses other devices when no PIN is set', () => expect(hostAccess(false, '1234', undefined)).toBe('local-only'))
  it('asks for the PIN, rejects a wrong one, accepts the right one', () => {
    expect(hostAccess(false, undefined, '1234')).toBe('pin-required')
    expect(hostAccess(false, '0000', '1234')).toBe('bad-pin')
    expect(hostAccess(false, '1234', '1234')).toBe('ok')
  })
})
```

`server/src/server.test.ts`:
```ts
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest'
import WebSocket from 'ws'
import type { ClientMsg, HostView, PublicView, ServerMsg } from '@quiz/shared'
import { startServer, type RunningServer } from './main'

type Msg<T extends ServerMsg['type']> = Extract<ServerMsg, { type: T }>

class TC {
  msgs: ServerMsg[] = []
  private wake: (() => void)[] = []
  constructor(readonly ws: WebSocket) {
    ws.on('message', (d) => {
      this.msgs.push(JSON.parse(d.toString()) as ServerMsg)
      this.wake.splice(0).forEach((w) => w())
    })
  }
  static open(port: number): Promise<TC> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`)
      const tc = new TC(ws)
      ws.once('open', () => resolve(tc))
      ws.once('error', reject)
    })
  }
  send(m: ClientMsg | Record<string, unknown>): void {
    this.ws.send(JSON.stringify(m))
  }
  async next<T extends ServerMsg['type']>(type: T, pred: (m: Msg<T>) => boolean = () => true, timeout = 2000): Promise<Msg<T>> {
    const deadline = Date.now() + timeout
    for (;;) {
      const i = this.msgs.findIndex((m) => m.type === type && pred(m as Msg<T>))
      if (i >= 0) return this.msgs.splice(i, 1)[0] as Msg<T>
      if (Date.now() > deadline) throw new Error(`timed out waiting for ${type}; have: ${this.msgs.map((m) => m.type).join(',')}`)
      await new Promise<void>((r) => {
        this.wake.push(r)
        setTimeout(r, 50)
      })
    }
  }
  closed(): Promise<void> {
    return new Promise((r) => (this.ws.readyState === WebSocket.CLOSED ? r() : this.ws.once('close', () => r())))
  }
}

const webDir = mkdtempSync(join(tmpdir(), 'quiz-web-'))
writeFileSync(join(webDir, 'index.html'), '<!doctype html><title>Quiz</title>')
mkdirSync(join(webDir, 'assets'))
writeFileSync(join(webDir, 'assets', 'app.js'), 'console.log(1)')
afterAll(() => rmSync(webDir, { recursive: true, force: true }))

let dir: string
let srv: RunningServer
const boot = () => startServer({ dataDir: dir, webDir, port: 0, captive: false })
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'quiz-srv-'))
  srv = await boot()
})
afterEach(async () => {
  await srv.close()
  rmSync(dir, { recursive: true, force: true })
})

const room = () => srv.hub.session.roomCode
async function host(): Promise<TC> {
  const h = await TC.open(srv.port)
  h.send({ type: 'hello', v: 1, role: 'host' })
  await h.next('welcome')
  return h
}
async function board(): Promise<TC> {
  const b = await TC.open(srv.port)
  b.send({ type: 'hello', v: 1, role: 'board' })
  await b.next('welcome')
  return b
}
async function phone(token?: string): Promise<{ tc: TC; welcome: Msg<'welcome'> }> {
  const tc = await TC.open(srv.port)
  tc.send({ type: 'hello', v: 1, role: 'player', room: room(), token })
  return { tc, welcome: await tc.next('welcome') }
}
async function joined(name: string) {
  const { tc } = await phone()
  tc.send({ type: 'join', name, color: '#ef4444' })
  const w = await tc.next('welcome', (m) => !!m.you.playerId)
  return { tc, playerId: w.you.playerId!, token: w.you.token! }
}
const hostView = (m: Msg<'view'> | Msg<'welcome'>) => m.view as HostView
const publicView = (m: Msg<'view'> | Msg<'welcome'>) => m.view as PublicView

describe('server', () => {
  it('answers ping with the server clock', async () => {
    const tc = await TC.open(srv.port)
    tc.send({ type: 'ping', t0: 5 })
    const pong = await tc.next('pong')
    expect(pong.t0).toBe(5)
    expect(typeof pong.ts).toBe('number')
  })

  it('refuses other protocol versions and closes', async () => {
    const tc = await TC.open(srv.port)
    tc.send({ type: 'hello', v: 2, role: 'board' })
    expect((await tc.next('error')).code).toBe('version')
    await tc.closed()
  })

  it('a player joins: gets a token; the host sees it; the board never does', async () => {
    const h = await host()
    const b = await board()
    const p = await joined('Anna')
    expect(p.token).toMatch(/^[0-9a-f]{32}$/)
    const hv = await h.next('view', (m) => hostView(m).state.players.length === 1)
    expect(hostView(hv).state.players[0]!.token).toBe(p.token)
    const bv = await b.next('view', (m) => publicView(m).players.length === 1 && m.runtime.connected.includes(p.playerId))
    expect(JSON.stringify(bv)).not.toContain(p.token)
  })

  it('refuses a wrong room code', async () => {
    const tc = await TC.open(srv.port)
    tc.send({ type: 'hello', v: 1, role: 'player', room: 'ZZZZ' })
    expect((await tc.next('error')).code).toBe('room')
  })

  it('refuses duplicate names', async () => {
    await joined('Anna')
    const { tc } = await phone()
    tc.send({ type: 'join', name: 'anna', color: '#ef4444' })
    expect((await tc.next('error')).code).toBe('name-taken')
  })

  it('reconnects with the token as the same player', async () => {
    const p = await joined('Anna')
    p.tc.ws.close()
    await p.tc.closed()
    const again = await phone(p.token)
    expect(again.welcome.you.playerId).toBe(p.playerId)
  })

  it('offers to resume by IP when the token is lost', async () => {
    const p = await joined('Anna')
    p.tc.ws.close()
    await p.tc.closed()
    for (let i = 0; i < 40 && srv.hub.connectedIds().includes(p.playerId); i++) await new Promise((r) => setTimeout(r, 25))
    const { tc } = await phone()
    const offer = await tc.next('resumeOffer')
    expect(offer).toMatchObject({ playerId: p.playerId, name: 'Anna' })
    tc.send({ type: 'resume', playerId: p.playerId })
    const w = await tc.next('welcome', (m) => m.you.playerId === p.playerId)
    expect(w.you.token).toBeDefined()
    expect(w.you.token).not.toBe(p.token)
    const old = await phone(p.token)
    expect(old.welcome.you.playerId).toBeUndefined()
  })

  it('host commands go through the guard; players cannot send them', async () => {
    const h = await host()
    const p = await joined('Anna')
    h.send({ type: 'cmd', cmd: { type: 'gameStart' } })
    await h.next('view', (m) => hostView(m).state.phase === 'board')
    p.tc.send({ type: 'cmd', cmd: { type: 'gameStart' } })
    expect((await p.tc.next('error')).code).toBe('host-only')
    h.send({ type: 'cmd', cmd: { type: 'playerJoin', player: { id: 'x', name: 'X', color: '#000', token: 't' } } })
    expect((await h.next('error')).code).toBe('forbidden')
  })

  it('undo ignores the client target and undoes the latest host event', async () => {
    const h = await host()
    const p = await joined('Anna')
    h.send({ type: 'cmd', cmd: { type: 'adjust', scorerId: p.playerId, delta: 100 } })
    await h.next('view', (m) => hostView(m).scores[p.playerId] === 100)
    h.send({ type: 'cmd', cmd: { type: 'undo', targetSeq: 1 } })
    await h.next('view', (m) => hostView(m).scores[p.playerId] === 0)
    const last = srv.hub.events.at(-1)!
    expect(last.type).toBe('undo')
    expect(last.type === 'undo' && last.targetSeq).toBe(srv.hub.events.at(-2)!.seq)
  })

  it('kick disconnects the player and voids the token', async () => {
    const h = await host()
    const p = await joined('Anna')
    h.send({ type: 'cmd', cmd: { type: 'playerKick', playerId: p.playerId } })
    await p.tc.next('kicked')
    await p.tc.closed()
    const again = await phone(p.token)
    expect(again.welcome.you.playerId).toBeUndefined()
  })

  it('survives a restart with the same room, players and scores', async () => {
    const h = await host()
    const p = await joined('Anna')
    const code = room()
    h.send({ type: 'cmd', cmd: { type: 'gameStart' } })
    h.send({ type: 'cmd', cmd: { type: 'adjust', scorerId: p.playerId, delta: 300 } })
    await h.next('view', (m) => hostView(m).scores[p.playerId] === 300)
    await srv.close()
    srv = await boot()
    expect(room()).toBe(code)
    const again = await phone(p.token)
    expect(again.welcome.you.playerId).toBe(p.playerId)
    const h2 = await TC.open(srv.port)
    h2.send({ type: 'hello', v: 1, role: 'host' })
    const w = await h2.next('welcome')
    expect(hostView(w).scores[p.playerId]).toBe(300)
    expect(hostView(w).state.phase).toBe('board')
  })

  it('host settings: Wi-Fi QR goes to the board, not to players; saved to disk', async () => {
    const h = await host()
    const b = await board()
    const p = await joined('Anna')
    h.send({ type: 'settings', patch: { wifi: { ssid: 'Quiz', password: 'pw', security: 'WPA' } } })
    const bv = await b.next('view', (m) => m.runtime.wifiQr !== null)
    expect(bv.runtime.wifiQr).toBe('WIFI:T:WPA;S:Quiz;P:pw;;')
    const pv = await p.tc.next('view')
    expect(pv.runtime.wifiQr).toBeNull()
    expect(pv.runtime.host).toBeUndefined()
    expect(JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8')).wifi.ssid).toBe('Quiz')
    p.tc.send({ type: 'settings', patch: { hostPin: '1' } })
    expect((await p.tc.next('error')).code).toBe('host-only')
  })

  it('reports phone round-trip times to the host', async () => {
    const h = await host()
    const p = await joined('Anna')
    p.tc.send({ type: 'health', rttMs: 42.4, jitterMs: 1, uncertaintyMs: 3 })
    await h.next('view', (m) => m.runtime.host?.rttMs[p.playerId] === 42)
  })

  it('answers buzz/pick/wager with "unsupported" until later milestones', async () => {
    const p = await joined('Anna')
    p.tc.send({ type: 'wager', amount: 10 })
    expect((await p.tc.next('error')).code).toBe('unsupported')
  })

  it('closes sockets that send oversized messages', async () => {
    const tc = await TC.open(srv.port)
    tc.ws.send('x'.repeat(70000))
    await tc.closed()
  })

  it('serves the web app, images, and nothing outside', async () => {
    const base = `http://127.0.0.1:${srv.port}`
    const board = await fetch(`${base}/board`)
    expect(board.status).toBe(200)
    expect(await board.text()).toContain('<title>Quiz</title>')
    expect((await fetch(`${base}/assets/app.js`)).status).toBe(200)
    const img = await fetch(`${base}/games/sample/images/planet.svg`)
    expect(img.status).toBe(200)
    expect(img.headers.get('content-type')).toBe('image/svg+xml')
    expect((await fetch(`${base}/games/sample/images/..%2Fgame.json`)).status).toBe(404)
    expect((await fetch(`${base}/nope.js`)).status).toBe(404)
  })
})
```

- [ ] **Step 2: Run them to see them fail**

Run: `export PATH=/opt/homebrew/opt/node@22/bin:$PATH; npx vitest run server/src/hub.test.ts server/src/server.test.ts`
Expected: FAIL, because `./hub` and `startServer` can't be resolved.

- [ ] **Step 3: Implement**

`server/src/hub.ts`:
```ts
import type { IncomingMessage } from 'node:http'
import { performance } from 'node:perf_hooks'
import { WebSocket, type WebSocketServer } from 'ws'
import {
  guard,
  newId,
  newToken,
  parseClientMsg,
  playerById,
  PROTOCOL_VERSION,
  reduce,
  undoTarget,
  viewFor,
  wifiQrString,
  type AppSettings,
  type CaptiveStatus,
  type ClientMsg,
  type Event,
  type EventPayload,
  type Game,
  type Id,
  type Role,
  type Runtime,
  type ServerMsg,
  type SettingsPatch,
  type State,
} from '@quiz/shared'
import { cleanIp, isLoopback, lanIps } from './lan'
import type { SessionFile, Store } from './store'

interface Client {
  role: Role | null
  playerId?: Id
  offered?: Id
  ip: string
  loopback: boolean
}

export type HostAccess = 'ok' | 'local-only' | 'pin-required' | 'bad-pin'

export function hostAccess(loopback: boolean, pin: string | undefined, hostPin: string | undefined): HostAccess {
  if (loopback) return 'ok'
  if (!hostPin) return 'local-only'
  if (!pin) return 'pin-required'
  return pin === hostPin ? 'ok' : 'bad-pin'
}

/** The live game: one session, its event log and state, and every connected screen. */
export class Hub {
  settings: AppSettings
  game: Game
  session: SessionFile
  events: Event[]
  state: State
  captive: CaptiveStatus = { dns: 'off', http: 'off' }
  private clients = new Map<WebSocket, Client>()
  private rtt = new Map<Id, number>()

  constructor(
    private store: Store,
    private port: () => number,
  ) {
    this.settings = store.loadSettings()
    const games = store.listGames()
    const gameId = this.settings.lastGameId && games.includes(this.settings.lastGameId) ? this.settings.lastGameId : store.ensureSample()
    this.game = store.loadGame(gameId)
    const loaded = store.loadSession(gameId) ?? store.createSession(gameId)
    this.session = loaded.session
    this.events = loaded.events
    this.state = reduce(this.game, this.events)
    if (this.settings.lastGameId !== gameId) this.saveSettings({ ...this.settings, lastGameId: gameId })
  }

  lanIp(): string {
    const ips = lanIps()
    return this.settings.lanIp && ips.includes(this.settings.lanIp) ? this.settings.lanIp : (ips[0] ?? '127.0.0.1')
  }
  joinUrl(): string {
    return `http://${this.lanIp()}:${this.port()}/play?room=${this.session.roomCode}`
  }
  hasJoined(ip: string): boolean {
    return this.state.players.some((p) => p.ip === ip)
  }
  connectedIds(): Id[] {
    return [...new Set([...this.clients.values()].flatMap((c) => (c.playerId ? [c.playerId] : [])))]
  }

  attach(wss: WebSocketServer): void {
    wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
      const c: Client = { role: null, ip: cleanIp(req.socket.remoteAddress), loopback: isLoopback(req.socket.remoteAddress) }
      this.clients.set(ws, c)
      ws.on('message', (data) => this.onMessage(ws, c, data.toString()))
      ws.on('close', () => {
        this.clients.delete(ws)
        if (c.role) this.broadcast()
      })
    })
  }

  close(): void {
    for (const ws of this.clients.keys()) ws.terminate()
    this.clients.clear()
  }

  /** Guard, append (fsync), replay, broadcast. Returns an error code, or null on success. */
  append(by: string, p: EventPayload): string | null {
    const err = guard(this.game, this.state, p, by)
    if (err) return err
    const e = { ...p, seq: this.events.length + 1, t: Date.now(), by } as Event
    this.store.appendEvent(this.game.id, e)
    this.events.push(e)
    this.state = reduce(this.game, this.events) // ponytail: full replay per event; events are human-paced
    this.broadcast()
    return null
  }

  broadcast(onlyHosts = false): void {
    for (const [ws, c] of this.clients) {
      if (!c.role || (onlyHosts && c.role !== 'host')) continue
      this.send(ws, { type: 'view', seq: this.events.length, ...this.snapshot(c) })
    }
  }

  private runtime(c: Client): Runtime {
    const rt: Runtime = { roomCode: this.session.roomCode, joinUrl: this.joinUrl(), wifiQr: null, connected: this.connectedIds() }
    if (c.role !== 'player' && this.settings.wifi) rt.wifiQr = wifiQrString(this.settings.wifi)
    if (c.role === 'host')
      rt.host = {
        lanIps: lanIps(),
        lanIp: this.lanIp(),
        port: this.port(),
        rttMs: Object.fromEntries(this.rtt),
        settings: this.settings,
        captive: this.captive,
      }
    return rt
  }
  private snapshot(c: Client) {
    return { view: viewFor(this.game, this.state, c.role!, c.playerId), runtime: this.runtime(c) }
  }
  private send(ws: WebSocket, msg: ServerMsg): void {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg))
  }
  private error(ws: WebSocket, code: string, message = code): void {
    this.send(ws, { type: 'error', code, message })
  }
  private welcome(ws: WebSocket, c: Client, token?: string): void {
    this.send(ws, {
      type: 'welcome',
      you: { role: c.role!, ...(c.playerId ? { playerId: c.playerId } : {}), ...(token ? { token } : {}) },
      ...this.snapshot(c),
    })
  }

  private onMessage(ws: WebSocket, c: Client, raw: string): void {
    const r = parseClientMsg(raw)
    if (!r.ok) return this.error(ws, 'bad-message', r.error)
    const m = r.msg
    if (m.type === 'ping') return this.send(ws, { type: 'pong', t0: m.t0, ts: performance.now() })
    if (m.type === 'hello') return this.hello(ws, c, m)
    if (!c.role) return this.error(ws, 'no-hello')
    switch (m.type) {
      case 'join':
        return this.join(ws, c, m.name, m.color)
      case 'resume':
        return this.resume(ws, c, m.playerId)
      case 'health':
        if (c.playerId) {
          this.rtt.set(c.playerId, Math.round(m.rttMs))
          this.broadcast(true)
        }
        return
      case 'cmd':
        return c.role === 'host' ? this.command(ws, m.cmd) : this.error(ws, 'host-only')
      case 'settings':
        return c.role === 'host' ? this.updateSettings(m.patch) : this.error(ws, 'host-only')
      default:
        return this.error(ws, 'unsupported', `${m.type} is not available yet`)
    }
  }

  private hello(ws: WebSocket, c: Client, m: Extract<ClientMsg, { type: 'hello' }>): void {
    const refuse = (code: string, message = code) => {
      this.error(ws, code, message)
      ws.close()
    }
    if (m.v !== PROTOCOL_VERSION) return refuse('version', 'Please reload the page')
    if (m.role === 'host') {
      const access = hostAccess(c.loopback, m.pin, this.settings.hostPin)
      if (access !== 'ok') return refuse(access)
    }
    if (m.role === 'player') {
      if (m.room?.toUpperCase() !== this.session.roomCode) return refuse('room', 'This game code is not running here')
      const p = m.token ? this.state.players.find((x) => x.token === m.token) : undefined
      if (p) {
        c.playerId = p.id
        if (p.ip !== c.ip) this.append('server', { type: 'playerToken', playerId: p.id, token: p.token, ip: c.ip })
      } else {
        const connected = this.connectedIds()
        c.offered = this.state.players.find((x) => x.ip === c.ip && !connected.includes(x.id))?.id
      }
    }
    c.role = m.role
    this.welcome(ws, c)
    if (c.offered) this.send(ws, { type: 'resumeOffer', playerId: c.offered, name: playerById(this.state, c.offered)!.name })
    this.broadcast()
  }

  private join(ws: WebSocket, c: Client, name: string, color: string): void {
    if (c.role !== 'player' || c.playerId) return this.error(ws, 'already-joined')
    const id = newId()
    const token = newToken()
    c.playerId = id
    const err = this.append('server', { type: 'playerJoin', player: { id, name, color, token, ip: c.ip } })
    if (err) {
      c.playerId = undefined
      return this.error(ws, err)
    }
    c.offered = undefined
    this.welcome(ws, c, token)
  }

  private resume(ws: WebSocket, c: Client, playerId: Id): void {
    if (c.role !== 'player' || c.offered !== playerId || this.connectedIds().includes(playerId)) return this.error(ws, 'no-resume')
    const token = newToken()
    c.playerId = playerId
    const err = this.append('server', { type: 'playerToken', playerId, token, ip: c.ip })
    if (err) {
      c.playerId = undefined
      return this.error(ws, err)
    }
    c.offered = undefined
    this.welcome(ws, c, token)
  }

  private command(ws: WebSocket, cmd: EventPayload): void {
    let p = cmd
    if (cmd.type === 'undo') {
      const target = undoTarget(this.events) // never trust the client's targetSeq
      if (target === null) return this.error(ws, 'nothing-to-undo')
      p = { type: 'undo', targetSeq: target }
    }
    const err = this.append('host', p)
    if (err) return this.error(ws, err)
    if (p.type === 'playerKick') this.disconnectPlayer(p.playerId)
  }

  private disconnectPlayer(id: Id): void {
    for (const [ws, c] of this.clients)
      if (c.playerId === id) {
        this.send(ws, { type: 'kicked' })
        c.playerId = undefined
        ws.close()
      }
    this.rtt.delete(id)
  }

  private saveSettings(next: AppSettings): void {
    this.store.saveSettings(next)
    this.settings = next
  }

  private updateSettings(patch: SettingsPatch): void {
    const next: AppSettings = { ...this.settings }
    if (patch.lanIp !== undefined) next.lanIp = patch.lanIp
    if (patch.wifi === null) delete next.wifi
    else if (patch.wifi) next.wifi = patch.wifi
    if (patch.hostPin === null) delete next.hostPin
    else if (patch.hostPin) next.hostPin = patch.hostPin
    if (patch.captivePortal) next.captivePortal = patch.captivePortal
    this.saveSettings(next)
    this.broadcast()
  }
}
```

`server/src/http.ts`:
```ts
import { createReadStream, existsSync, statSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { extname, join, resolve, sep } from 'node:path'
import type { Hub } from './hub'
import { isLoopback } from './lan'
import type { Store } from './store'

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
}
const APP_ROUTES = new Set(['/', '/host', '/board', '/play', '/style'])

function text(res: ServerResponse, status: number, body: string): void {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' })
  res.end(body)
}

function file(res: ServerResponse, path: string): void {
  res.writeHead(200, { 'Content-Type': MIME[extname(path).toLowerCase()] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' })
  createReadStream(path).pipe(res)
}

/** Serves the built web app, game images, and the host-screen gate. */
export function createHttpHandler(webDir: string, store: Store, hub: Hub) {
  const root = resolve(webDir)
  return (req: IncomingMessage, res: ServerResponse): void => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return text(res, 405, 'Method not allowed')
    let path: string
    try {
      path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname)
    } catch {
      return text(res, 400, 'Bad request')
    }

    const img = /^\/games\/([^/]+)\/images\/([^/]+)$/.exec(path)
    if (img) {
      try {
        const p = store.imagePath(img[1]!, img[2]!)
        return existsSync(p) ? file(res, p) : text(res, 404, 'Not found')
      } catch {
        return text(res, 404, 'Not found')
      }
    }

    if (path === '/host' && !isLoopback(req.socket.remoteAddress) && !hub.settings.hostPin)
      return text(res, 403, 'The host screen only opens on the quiz Mac. Set a host PIN there to allow other devices.')

    if (APP_ROUTES.has(path)) {
      const index = join(root, 'index.html')
      return existsSync(index) ? file(res, index) : text(res, 503, 'The web app is not built yet. Run: npm run build')
    }

    const target = resolve(root, `.${path}`)
    if (!target.startsWith(root + sep) || !existsSync(target) || !statSync(target).isFile()) return text(res, 404, 'Not found')
    file(res, target)
  }
}
```

`server/src/main.ts` (replace):
```ts
import { createServer, type Server } from 'node:http'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { WebSocketServer } from 'ws'
import { startCaptive } from './captive'
import { startDns } from './dns'
import { createHttpHandler } from './http'
import { Hub } from './hub'
import { Store } from './store'

export interface ServerOptions {
  dataDir: string
  webDir: string
  port: number
  portTries?: number
  captive?: boolean
}
export interface RunningServer {
  port: number
  hub: Hub
  close(): Promise<void>
}

/** Listen on `port`, or the next free one (up to `tries` ports). Port 0 picks any free port. */
function listen(server: Server, port: number, tries: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const attempt = (p: number, left: number) => {
      const onError = (err: NodeJS.ErrnoException) => {
        if (err.code === 'EADDRINUSE' && left > 1) attempt(p + 1, left - 1)
        else reject(err)
      }
      server.once('error', onError)
      server.listen(p, '0.0.0.0', () => {
        server.off('error', onError)
        const a = server.address()
        resolve(typeof a === 'object' && a ? a.port : p)
      })
    }
    attempt(port, tries)
  })
}

export async function startServer(o: ServerOptions): Promise<RunningServer> {
  const store = new Store(o.dataDir)
  let port = o.port
  const hub = new Hub(store, () => port)
  const http = createServer(createHttpHandler(o.webDir, store, hub))
  const wss = new WebSocketServer({ noServer: true, maxPayload: 65536 })
  hub.attach(wss)
  http.on('upgrade', (req, socket, head) => {
    if (new URL(req.url ?? '/', 'http://x').pathname !== '/ws') return socket.destroy()
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req))
  })
  port = await listen(http, o.port, o.portTries ?? 1)

  const extras: { close(): void }[] = []
  if (o.captive !== false && hub.settings.captivePortal.enabled) {
    try {
      extras.push(await startDns(() => hub.lanIp()))
      hub.captive.dns = 'on'
    } catch (e) {
      hub.captive.dns = 'failed'
      console.warn(`[captive] DNS on port 53 failed: ${(e as Error).message}`)
    }
    try {
      extras.push(
        await startCaptive({
          playUrl: () => hub.joinUrl(),
          markOnline: () => hub.settings.captivePortal.markOnlineAfterJoin,
          hasJoined: (ip) => hub.hasJoined(ip),
        }),
      )
      hub.captive.http = 'on'
    } catch (e) {
      hub.captive.http = 'failed'
      console.warn(`[captive] HTTP on port 80 failed: ${(e as Error).message}`)
    }
  }

  return {
    port,
    hub,
    close: () =>
      new Promise<void>((resolve) => {
        hub.close()
        wss.close()
        for (const x of extras) x.close()
        http.closeAllConnections()
        http.close(() => resolve())
      }),
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = fileURLToPath(new URL('../../', import.meta.url))
  const dataDir = join(root, 'data')
  const port = Number(process.env.PORT) || new Store(dataDir).loadSettings().port
  const s = await startServer({ dataDir, webDir: join(root, 'web', 'dist'), port, portTries: 10 })
  console.log(
    `\nQuiz Board is running\n  Host:   http://localhost:${s.port}/host\n  Board:  http://localhost:${s.port}/board\n  Phones: ${s.hub.joinUrl()}\n`,
  )
  for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => void s.close().then(() => process.exit(0)))
}
```

- [ ] **Step 4: Run the tests and the type check**

Run: `export PATH=/opt/homebrew/opt/node@22/bin:$PATH; npx vitest run server/src && npm test && npm run typecheck`
Expected: all server tests pass (hub 3, server 15, plus store, lan, dns and captive), the whole suite passes, and typecheck is clean.

- [ ] **Step 5: Smoke-run the real server**

Run: `export PATH=/opt/homebrew/opt/node@22/bin:$PATH; npm run build && (PORT=4100 timeout 5 npm start; true)`
Expected: the banner `Quiz Board is running` with Host, Board and Phones URLs on port 4100, then exit after 5 s. If macOS has no `timeout`, run `npm start` in the background, read the output, then kill it.

- [ ] **Step 6: Commit**

```bash
git add server/src/hub.ts server/src/http.ts server/src/main.ts server/src/hub.test.ts server/src/server.test.ts
git commit -m "feat(server): WebSocket hub, static web app, host gate, restart-safe sessions" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Browser check, screenshots and phone-test handover (controller)

This task is run by the controller, not a subagent.

- [ ] **Step 1:** Run `npm run build`, then start the server in the background with `npm start` (port 4000, real `data/`).
- [ ] **Step 2:** In the built-in browser, check each page:
  - `/host`: shows the room code, an empty player list and the settings form. Save a test Wi-Fi name.
  - `/board`: shows two QR codes after saving Wi-Fi, plus the join URL, the tip and the room code.
  - `/play?room=<CODE>`: at a phone-sized viewport (375 × 812), join as "Anna". The board shows the "Anna" chip, and the host shows Anna as online with an RTT.
  - Reload the play page: it is still Anna (token reconnect).
- [ ] **Step 3:** Take screenshots of host, board and the phone join and joined screens, and send them to the user.
- [ ] **Step 4:** Stop the server. Give the user `docs/captive-portal-test.md` and the router steps. M2's "done" includes their phone results.

---

## M2 done when

- `npm test` passes (shared, plus store, lan, dns, captive, hub and server integration), and `npm run typecheck` and `npm run build` are clean.
- `npm start` prints the host, board and phone URLs. The host, board and phone pages work in a browser, and the screenshots are shared.
- Restarting the server keeps the room code, players and scores. Phones reconnect by token, or by IP after a confirmation.
- The user has the captive-portal test sheet. Its results decide whether the portal stays (recorded in that file).

## Not in M2

- Buzzing, clock sync and grace windows are M3.
- Glass styling and Inter are M4.
- Clue play, MC, Daily Double, final round and the timer are M5. So are host keyboard shortcuts, reorder, merge and the team UI.
- The editor, image upload, library and import/export are M6.
- `Start Quiz.command` and the README are M7.
