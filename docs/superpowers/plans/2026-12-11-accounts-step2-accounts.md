# Accounts step 2: sign-in and one engine per user Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** With `QUIZ_ACCOUNTS=1`, invited people sign in with a name and a password, each gets their own library and their own live game with its own room code, and two hosts can run games at the same moment. With the variable unset nothing changes.

**Architecture:** `Accounts` keeps users, invites and sign-in sessions in `data/accounts.json`. `Tenants` (from step 1) holds one `{ store, hub }` per user under `data/users/<id>/`. The HTTP handler finds the tenant from the session cookie; the WebSocket upgrade finds it from the cookie (hosts) or the room code in the address (boards and phones). A hub that has an owner accepts the host role only from that owner's cookie and ignores the host PIN.

**Tech Stack:** TypeScript, Node 22 (`http`, `ws`, `crypto.scrypt`), zod, React 18 + Vite, vitest, Playwright. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-11-accounts-catalog-design.md`, Recommended Approach sections 1 to 4 and 10, Next Steps item 2.

## Scope

In this step:

| Area | What |
|---|---|
| Switch | `QUIZ_ACCOUNTS=1`, needs `PUBLIC_URL`; the four host-PIN checks are bypassed |
| Accounts | `accounts.json`, scrypt passwords, invites (7 days), sessions (30 days), per-name lockout |
| API | `GET /api/auth/me`, `GET /api/auth/invite/:token`, `POST /api/auth/accept`, `login`, `logout`, `POST /api/admin/invites` |
| Tenancy | folder and hub per user, 6-letter room codes, routing by cookie or room, `X-Base` required on saves, 30 MB import limit |
| Pictures | `/u/<userId>/games/<gameId>/images/<file>` with the access rule |
| Web | sign-in form, invite page, sign out, an "Invite" button for the admin, "New room code", board address with the room |
| Pi | service setting, README, moving the existing quiz to its author |

Left for step 3 (admin page): `as=<userId>`, watch-only admin sockets, disabling users, password change and reset links, listing and revoking invites, `QUIZ_ADMIN_LINK`. The `disabled` field is stored and checked already, but nothing sets it yet.

Decisions this plan makes where the design left room:

- **http for local names.** The design says accounts need an `https` address. The server also accepts `http` when the host name is `localhost`, ends in `.localhost`, or is `127.0.0.1`, so the browser tests can run. The cookie is `Secure` only for `https`.
- **A used invite is deleted**, not kept with `usedBy`. An invite carries a `role`, so the first link can create the admin.
- **"New room code" keeps the lobby's player list.** Phones and boards on the old code are disconnected and must scan the new one. `shortcut:` players who had joined stay in the list as disconnected until the host removes them.
- **`lastSeenAt` is not stored yet.** Step 3 shows it and adds it.
- **The picture rule has two of its four cases here**: the owner, and anyone while the game is live. "Admin" comes with step 3 and "any member when published" with step 4.
- **The picture address prefix reaches the client in the runtime** (`imageBase`) and is kept in one module variable on the client, not passed through five components.

## Global Constraints

- No new runtime dependency.
- With `QUIZ_ACCOUNTS` unset, behaviour is unchanged and every existing unit and browser test passes without edits, except the helper renames named in Task 1.
- Passwords: `crypto.scrypt` (async, never `scryptSync`), salt 16 bytes, key 64 bytes, compared with `timingSafeEqual`. Minimum 8 characters.
- Tokens: invite 128 random bits, session 256 random bits, hex. Only SHA-256 hashes are stored.
- Cookie: `qb_session`, `HttpOnly`, `SameSite=Lax`, `Path=/`, `Max-Age=2592000`, plus `Secure` when `PUBLIC_URL` is `https`.
- Names: 2 to 32 characters, letters, digits, space, `.`, `_`, `-`; unique without regard to case.
- Room codes are 6 letters with accounts on.
- New user-visible text goes into both `uk` and `en` in `shared/src/i18n/`.
- The repository is public: no real address, user name or secret in any committed file or test.
- No commits, pushes or deploys unless the user asks. Task 10 changes data on the Pi and needs the user's go-ahead in chat.
- Node 22 in the shell: `export PATH="/opt/homebrew/opt/node@22/bin:$PATH"`. Unit tests: `npx vitest run <file>`. Types: `npm run typecheck`. Browser tests: `npm run build && npm run e2e`.

## File Structure

| File | Change | Responsibility |
|---|---|---|
| `server/src/store.ts` | modify | export `lockDir`, `atomicWrite`; `setRoomCode` |
| `server/src/respond.ts` | create | `HttpError`, `send`, `readBody`, `readJson`, `issuesOf` moved out of `api.ts` |
| `server/src/accounts.ts` | create | users, invites, sessions, passwords |
| `server/src/authApi.ts` | create | `/api/auth/*`, `/api/admin/invites`, cookie helpers, `AccountsCtx` |
| `server/src/tenants.ts` | modify | lookup by user |
| `server/src/hub.ts` | modify | `owner`, cookie-bound host role, settings split, `imageBase`, `live()`, `changeRoom`, `dropSession`, `newRoom` message |
| `server/src/api.ts` | modify | accounts gate, `X-Base` required, import limit |
| `server/src/http.ts` | modify | picture route with the access rule, `/invite/<token>`, `/` redirect |
| `server/src/main.ts` | modify | accounts start-up, per-user tenants, upgrade routing, admin link |
| `shared/src/protocol.ts` | modify | `newRoom` message, `Runtime.imageBase` |
| `shared/src/api.ts` | modify | `Me` |
| `shared/src/i18n/host.ts`, `errors.ts` | modify | new texts |
| `web/src/net/useServer.ts` | modify | role or room in the address, `signed-out`, sets the picture prefix |
| `web/src/net/api.ts` | modify | six account calls |
| `web/src/board/ImageZoom.tsx` | modify | `imageUrl` uses the prefix |
| `web/src/host/CluePanel.tsx` | modify | uses `imageUrl` |
| `web/src/account/SignInForm.tsx`, `InvitePage.tsx` | create | sign-in and sign-up |
| `web/src/host/HostPage.tsx`, `SettingsForm.tsx` | modify | sign-in, account bar, "New room code", hidden server-wide settings |
| `web/src/board/BoardPage.tsx` | modify | room from the address |
| `web/src/main.tsx` | modify | `/invite/<token>` |
| `pi/quiz.service`, `README.md` | modify | accounts setting and instructions |

---

### Task 1: Shared helpers come out of their files

Pure moves, no behaviour change. `Accounts` needs the folder lock and the atomic write that `Store` keeps private, and the auth routes need the response helpers that `api.ts` keeps private.

**Files:**
- Modify: `server/src/store.ts:27-39` (`atomicWrite`), `:41-83` (lock, `close`)
- Create: `server/src/respond.ts`
- Modify: `server/src/api.ts:11-70`

**Interfaces:**
- Produces: `lockDir(dir: string): () => void`, `atomicWrite(path: string, data: string | Buffer): void` from `./store`; `HttpError`, `send`, `readBody`, `readJson`, `issuesOf`, `MB` from `./respond`.

- [ ] **Step 1: `lockDir` and `atomicWrite` in `server/src/store.ts`**

Put `export` in front of `function atomicWrite`. Replace the `lock()` method and the lock fields with a module function above `export class Store`:

```ts
/** One server per data dir: `.lock` holds the owner's pid; a dead owner's lock is taken over. Returns the release function. */
export function lockDir(dir: string): () => void {
  const lockPath = join(dir, '.lock')
  for (let i = 0; i < 2; i++) {
    try {
      const fd = openSync(lockPath, 'wx')
      try {
        writeFileSync(fd, String(process.pid))
      } finally {
        closeSync(fd)
      }
      return () => {
        try {
          unlinkSync(lockPath)
        } catch {
          // already gone
        }
      }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
      const pid = Number(readFileSync(lockPath, 'utf8'))
      let alive = false
      try {
        process.kill(pid, 0)
        alive = true
      } catch (k) {
        alive = (k as NodeJS.ErrnoException).code === 'EPERM' // exists but not ours
      }
      if (alive && Number.isInteger(pid) && pid > 0) throw new Error(`Another Quiz Board server is already using ${dir}`)
      unlinkSync(lockPath) // stale
    }
  }
  throw new Error(`Could not lock ${dir}`)
}
```

The class head becomes:

```ts
export class Store {
  private unlock: () => void

  constructor(readonly dir: string) {
    mkdirSync(join(dir, 'games'), { recursive: true })
    this.unlock = lockDir(dir)
  }

  /** Release the data-dir lock. */
  close(): void {
    this.unlock()
  }
```

- [ ] **Step 2: Create `server/src/respond.ts`**

Move these out of `server/src/api.ts` unchanged, adding `export`: `MB`, `JSON_LIMIT`, `class HttpError`, `readBody`, `readJson`, `issuesOf`, `send`. The new file starts with:

```ts
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { z } from 'zod'
```

`server/src/api.ts` then imports them:

```ts
import { HttpError, issuesOf, MB, readBody, readJson, send } from './respond'
```

`IMAGE_LIMIT`, `ZIP_LIMIT` and `IMAGE_EXT` stay in `api.ts`.

- [ ] **Step 3: Run everything**

Run: `npm run typecheck && npx vitest run`
Expected: PASS, 443 tests, no test edited. `store.test.ts` "refuses a second server on the same data dir" still passes: the error text is the same.

---

### Task 2: `Accounts`

**Files:**
- Create: `server/src/accounts.ts`
- Create: `server/src/accounts.test.ts`

**Interfaces:**
- Consumes: `lockDir`, `atomicWrite` (Task 1).
- Produces:
  - `type User = { id: string; name: string; passHash: string; role: 'admin' | 'user'; createdAt: number; disabled?: boolean }`
  - `type AccountError = 'invite' | 'bad-name' | 'name-taken' | 'short-password' | 'bad-login' | 'locked-login'`
  - `class Accounts { constructor(dir: string, now?: () => number); close(); users(); user(id); hasAdmin(); createInvite(role): string; invite(token): { role } | undefined; accept(token, name, password): Promise<{ user; session: string } | AccountError>; login(name, password): Promise<{ user; session: string } | AccountError>; session(token: string | undefined): { user: User; hash: string } | undefined; endSession(hash: string): void }`
  - constants `INVITE_MS`, `SESSION_MS`, `LOGIN_LOCK_MS`, `PASSWORD_MIN`

- [ ] **Step 1: Write the failing tests**

Create `server/src/accounts.test.ts`:

```ts
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Accounts, INVITE_MS, LOGIN_LOCK_MS, SESSION_MS } from './accounts'

let dir: string
let now = 1_000_000
let acc: Accounts
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'quiz-acc-'))
  now = 1_000_000
  acc = new Accounts(dir, () => now)
})
afterEach(() => {
  acc.close()
  rmSync(dir, { recursive: true, force: true })
})

const made = async (name = 'Anna', role: 'admin' | 'user' = 'user') => {
  const r = await acc.accept(acc.createInvite(role), name, 'correct horse')
  if (typeof r === 'string') throw new Error(r)
  return r
}

describe('Accounts', () => {
  it('turns an invite into a signed-in user, once', async () => {
    expect(acc.hasAdmin()).toBe(false)
    const token = acc.createInvite('admin')
    expect(acc.invite(token)).toEqual({ role: 'admin' })
    const r = await acc.accept(token, '  Anna  ', 'correct horse')
    if (typeof r === 'string') throw new Error(r)
    expect(r.user).toMatchObject({ name: 'Anna', role: 'admin' })
    expect(acc.session(r.session)?.user.id).toBe(r.user.id)
    expect(acc.hasAdmin()).toBe(true)
    expect(acc.invite(token)).toBeUndefined()
    expect(await acc.accept(token, 'Ben', 'correct horse')).toBe('invite')
  })

  it('refuses a bad name, a taken name in any letter case, and a short password', async () => {
    await made('Anna')
    expect(await acc.accept(acc.createInvite('user'), 'A', 'correct horse')).toBe('bad-name')
    expect(await acc.accept(acc.createInvite('user'), 'a/../b', 'correct horse')).toBe('bad-name')
    expect(await acc.accept(acc.createInvite('user'), 'ANNA', 'correct horse')).toBe('name-taken')
    expect(await acc.accept(acc.createInvite('user'), 'Ben', 'short')).toBe('short-password')
    expect(acc.users().map((u) => u.name)).toEqual(['Anna'])
  })

  it('accepts a Ukrainian name', async () => {
    expect((await made('Оля Ковальчук')).user.name).toBe('Оля Ковальчук')
  })

  it('lets an invite expire after 7 days', async () => {
    const token = acc.createInvite('user')
    now += INVITE_MS
    expect(await acc.accept(token, 'Ben', 'correct horse')).toBe('invite')
  })

  it('keeps only one admin invite alive', () => {
    const first = acc.createInvite('admin')
    const second = acc.createInvite('admin')
    expect(acc.invite(first)).toBeUndefined()
    expect(acc.invite(second)).toEqual({ role: 'admin' })
  })

  it('signs in with the right password, in any letter case of the name, and locks that name for 5 s after a wrong one', async () => {
    const { user } = await made('Anna')
    const ok = await acc.login('anna', 'correct horse')
    if (typeof ok === 'string') throw new Error(ok)
    expect(ok.user.id).toBe(user.id)
    expect(await acc.login('Anna', 'wrong')).toBe('bad-login')
    expect(await acc.login('Anna', 'correct horse')).toBe('locked-login')
    expect(await acc.login('Nobody', 'x')).toBe('bad-login') // another name is not locked by Anna's
    now += LOGIN_LOCK_MS
    expect(typeof (await acc.login('Anna', 'correct horse'))).toBe('object')
  })

  it('ends a session on sign-out and after 30 days, and stores no token or password in the clear', async () => {
    const { session } = await made('Anna')
    const s = acc.session(session)!
    const file = readFileSync(join(dir, 'accounts.json'), 'utf8')
    expect(file).not.toContain(session)
    expect(file).not.toContain('correct horse')
    now += SESSION_MS - 1
    expect(acc.session(session)).toBeDefined()
    now += 1
    expect(acc.session(session)).toBeUndefined()
    now -= 10
    acc.endSession(s.hash)
    expect(acc.session(session)).toBeUndefined()
    expect(acc.session(undefined)).toBeUndefined()
  })

  it('keeps users and sessions across a restart, and treats a disabled user as signed out', async () => {
    const { user, session } = await made('Anna')
    acc.close()
    acc = new Accounts(dir, () => now)
    expect(acc.session(session)?.user.name).toBe('Anna')
    ;(acc.user(user.id) as { disabled?: boolean }).disabled = true
    expect(acc.session(session)).toBeUndefined()
    expect(await acc.login('Anna', 'correct horse')).toBe('bad-login')
  })

  it('locks its folder against a second server', () => {
    expect(() => new Accounts(dir)).toThrow(/already using/)
  })
})
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run server/src/accounts.test.ts`
Expected: FAIL: cannot find module `./accounts`.

- [ ] **Step 3: Create `server/src/accounts.ts`**

```ts
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { newId, type Id } from '@quiz/shared'
import { atomicWrite, lockDir } from './store'

const DAY = 86_400_000
export const INVITE_MS = 7 * DAY
export const SESSION_MS = 30 * DAY
export const LOGIN_LOCK_MS = 5000
export const PASSWORD_MIN = 8
/** 2 to 32 characters: letters and digits of any alphabet, then also space . _ - */
const NAME = /^[\p{L}\p{N}][\p{L}\p{N} ._-]{1,31}$/u

const Role = z.enum(['admin', 'user'])
const UserSchema = z.object({ id: z.string(), name: z.string(), passHash: z.string(), role: Role, createdAt: z.number(), disabled: z.boolean().optional() })
const InviteSchema = z.object({ id: z.string(), tokenHash: z.string(), role: Role, createdAt: z.number(), expiresAt: z.number() })
const SessionSchema = z.object({ tokenHash: z.string(), userId: z.string(), expiresAt: z.number() })
const FileSchema = z.object({ users: z.array(UserSchema).default([]), invites: z.array(InviteSchema).default([]), sessions: z.array(SessionSchema).default([]) })

export type User = z.infer<typeof UserSchema>
export type AccountError = 'invite' | 'bad-name' | 'name-taken' | 'short-password' | 'bad-login' | 'locked-login'

const sha = (s: string) => createHash('sha256').update(s).digest('hex')
const secret = (bytes: number) => randomBytes(bytes).toString('hex')
// async on purpose: scryptSync would freeze every running game for the time of one hash
const kdf = (password: string, salt: Buffer, len: number) =>
  new Promise<Buffer>((resolve, reject) => scrypt(password, salt, len, (e, key) => (e ? reject(e) : resolve(key))))

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  return `scrypt$${salt.toString('hex')}$${(await kdf(password, salt, 64)).toString('hex')}`
}
async function checkPassword(password: string, stored: string): Promise<boolean> {
  const [kind, salt, hash] = stored.split('$')
  if (kind !== 'scrypt' || !salt || !hash) return false
  const want = Buffer.from(hash, 'hex')
  return timingSafeEqual(await kdf(password, Buffer.from(salt, 'hex'), want.length), want)
}

/** Users, invites and sign-in sessions of one server, in `<dir>/accounts.json`. Holds the lock on `dir`. */
export class Accounts {
  private data: z.infer<typeof FileSchema>
  private path: string
  private unlock: () => void
  // shortcut: per name, so someone who knows a name can keep its owner out while they keep guessing; per-visitor locks if that happens
  private lockedUntil = new Map<string, number>()

  constructor(
    readonly dir: string,
    private now: () => number = Date.now,
  ) {
    mkdirSync(dir, { recursive: true })
    this.unlock = lockDir(dir)
    this.path = join(dir, 'accounts.json')
    this.data = FileSchema.parse(existsSync(this.path) ? JSON.parse(readFileSync(this.path, 'utf8')) : {})
  }
  close(): void {
    this.unlock()
  }
  private save(): void {
    atomicWrite(this.path, JSON.stringify(this.data, null, 2))
  }

  users(): readonly User[] {
    return this.data.users
  }
  user(id: Id): User | undefined {
    return this.data.users.find((u) => u.id === id)
  }
  private byName(name: string): User | undefined {
    const n = name.trim().toLowerCase()
    return this.data.users.find((u) => u.name.toLowerCase() === n)
  }
  hasAdmin(): boolean {
    return this.data.users.some((u) => u.role === 'admin' && !u.disabled)
  }

  /** A one-time token for an invite link; only its hash is stored. A new admin invite replaces the old one. */
  createInvite(role: 'admin' | 'user'): string {
    const token = secret(16)
    const t = this.now()
    this.data.invites = this.data.invites.filter((i) => i.expiresAt > t && !(role === 'admin' && i.role === 'admin'))
    this.data.invites.push({ id: newId(), tokenHash: sha(token), role, createdAt: t, expiresAt: t + INVITE_MS })
    this.save()
    return token
  }
  private liveInvite(token: string) {
    const h = sha(token)
    return this.data.invites.find((i) => i.tokenHash === h && i.expiresAt > this.now())
  }
  /** What an invite token would create; undefined when it is unknown, used or expired. */
  invite(token: string): { role: 'admin' | 'user' } | undefined {
    const i = this.liveInvite(token)
    return i && { role: i.role }
  }

  async accept(token: string, rawName: string, password: string): Promise<{ user: User; session: string } | AccountError> {
    const inv = this.liveInvite(token)
    if (!inv) return 'invite'
    const name = rawName.trim().replace(/\s+/g, ' ')
    if (!NAME.test(name)) return 'bad-name'
    if (this.byName(name)) return 'name-taken'
    if (password.length < PASSWORD_MIN) return 'short-password'
    const passHash = await hashPassword(password)
    // checked again after the await: two requests with one invite, or one name, must not both get through
    if (!this.data.invites.includes(inv)) return 'invite'
    if (this.byName(name)) return 'name-taken'
    const user: User = { id: newId(), name, passHash, role: inv.role, createdAt: this.now() }
    this.data.users.push(user)
    this.data.invites = this.data.invites.filter((i) => i !== inv)
    return { user, session: this.startSession(user.id) }
  }

  async login(name: string, password: string): Promise<{ user: User; session: string } | AccountError> {
    const key = name.trim().toLowerCase()
    const t = this.now()
    if (t < (this.lockedUntil.get(key) ?? 0)) return 'locked-login'
    const user = this.byName(name)
    // an unknown name costs the same hash, so the answer time does not tell which names exist
    const ok = user ? await checkPassword(password, user.passHash) : (await hashPassword(password), false)
    if (user && ok && !user.disabled) return { user, session: this.startSession(user.id) }
    if (this.lockedUntil.size > 1000) for (const [k, until] of this.lockedUntil) if (until <= t) this.lockedUntil.delete(k)
    this.lockedUntil.set(key, this.now() + LOGIN_LOCK_MS)
    return 'bad-login'
  }

  private startSession(userId: Id): string {
    const token = secret(32)
    const t = this.now()
    this.data.sessions = this.data.sessions.filter((s) => s.expiresAt > t)
    this.data.sessions.push({ tokenHash: sha(token), userId, expiresAt: t + SESSION_MS })
    this.save()
    return token
  }
  /** Who a session cookie belongs to; undefined when it is unknown or expired, or the user is disabled. Looked up on every request. */
  session(token: string | undefined): { user: User; hash: string } | undefined {
    if (!token) return undefined
    const hash = sha(token)
    const s = this.data.sessions.find((x) => x.tokenHash === hash && x.expiresAt > this.now())
    const user = s && this.user(s.userId)
    return user && !user.disabled ? { user, hash } : undefined
  }
  /** Sign-out. */
  endSession(hash: string): void {
    this.data.sessions = this.data.sessions.filter((s) => s.tokenHash !== hash)
    this.save()
  }
}
```

- [ ] **Step 4: Run the tests**

Run: `npx vitest run server/src/accounts.test.ts && npm run typecheck`
Expected: PASS, 9 tests. They take a few hundred milliseconds each because of the real password hash.

---

### Task 3: A hub that belongs to a user

**Files:**
- Modify: `shared/src/protocol.ts` (the `ClientMsgSchema` list near line 47; `Runtime` near line 73)
- Modify: `server/src/store.ts` (new method after `startSession`)
- Modify: `server/src/hub.ts` (`Client`, constructor, `accept`, `hello`, `dispatch`, `sharedRuntime`, `updateSettings`, three new methods)
- Modify: `server/src/tenants.ts`
- Test: `server/src/tenants.test.ts`, `server/src/library.test.ts`

**Interfaces:**
- Produces:
  - `Store.setRoomCode(gameId: Id, code: string): SessionFile`
  - `Hub` constructor parameters 6 and 7: `private newRoom: () => string = roomCode`, `readonly owner?: Id`
  - `Hub.accept(ws, req, who: { userId?: Id; session?: string } = {})`
  - `Hub.live(): boolean`, `Hub.changeRoom(code: string): void`, `Hub.dropSession(session: string): void`
  - client message `{ type: 'newRoom' }`; `Runtime.imageBase?: string`
  - `Tenants.add(t: Tenant, userId?: Id)`, `Tenants.ofUser(id: Id): Tenant | undefined`

- [ ] **Step 1: Write the failing tests**

Append to `describe('Tenants', ...)` in `server/src/tenants.test.ts`:

```ts
  it('finds a tenant by its user', () => {
    const t = new Tenants()
    const a = t.add(fake('AAAA'), 'u1')
    t.add(fake('BBBB'))
    expect(t.ofUser('u1')).toBe(a)
    expect(t.ofUser('u2')).toBeUndefined()
  })
```

Append inside `describe('hub game swaps', ...)` in `server/src/library.test.ts`:

```ts
  it('changes the room code in the lobby: phones on the old code are sent away, the host stays', async () => {
    const s = await boot()
    const h = await host(s)
    const anna = await player(s, 'Anna')
    const old = s.hub.session.roomCode
    expect(s.hub.live()).toBe(true) // a phone is connected
    h.send({ type: 'newRoom' })
    expect((await anna.c.next('error')).code).toBe('room')
    const v = await h.next('view', (m) => m.runtime.roomCode !== old)
    expect(v.runtime.roomCode).toBe(s.hub.session.roomCode)
    expect(s.store.loadSession('sample')!.session.roomCode).toBe(s.hub.session.roomCode)
    expect(s.hub.state.players.map((p) => p.name)).toEqual(['Anna']) // the list is kept
    // not once the game has started
    expect(s.hub.append('host', { type: 'gameStart' })).toBeNull()
    h.send({ type: 'newRoom' })
    expect((await h.next('error')).code).toBe('phase')
  })

  it('is not live with an empty lobby', async () => {
    const s = await boot()
    expect(s.hub.live()).toBe(false)
  })
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run server/src/tenants.test.ts server/src/library.test.ts`
Expected: FAIL: `ofUser` and `live` are not functions; `newRoom` is answered with `bad-message`.

- [ ] **Step 3: Protocol**

`shared/src/protocol.ts`: add to the `ClientMsgSchema` list, after the `buzzTest` line:

```ts
  z.object({ type: z.literal('newRoom') }),
```

and to `Runtime`, after `glass`:

```ts
  /** Accounts on: what comes before `/games/<id>/images/...` in a picture address (`/u/<userId>`). Absent otherwise. */
  imageBase?: string
```

- [ ] **Step 4: `Store.setRoomCode`**

`server/src/store.ts`, after `startSession`:

```ts
  /** Give the session another room code; its events and players stay. */
  setRoomCode(gameId: Id, code: string): SessionFile {
    const p = join(this.sessionDir(gameId), 'session.json')
    const session = SessionFileSchema.parse({ ...JSON.parse(readFileSync(p, 'utf8')), roomCode: code })
    atomicWrite(p, JSON.stringify(session, null, 2))
    return session
  }
```

- [ ] **Step 5: `Tenants.ofUser`**

`server/src/tenants.ts`: add `type Id` to the import from `@quiz/shared`, then:

```ts
  private byUser = new Map<Id, Tenant>()

  add(t: Tenant, userId?: Id): Tenant {
    this.list.push(t)
    if (userId) this.byUser.set(userId, t)
    return t
  }
  /** Accounts on: the library of that user. */
  ofUser(id: Id): Tenant | undefined {
    return this.byUser.get(id)
  }
```

- [ ] **Step 6: The hub**

All in `server/src/hub.ts`.

`Client` gets two fields:

```ts
  userId?: Id // accounts: the signed-in user whose cookie opened this socket
  session?: string // accounts: hash of that sign-in session, so sign-out can close its sockets
```

The constructor's last parameter becomes two:

```ts
    private newRoom: () => string = roomCode, // several hubs in one server must not share a code: Tenants passes its own
    readonly owner?: Id, // set = accounts on: this is that user's hub, and only their cookie makes a host
  ) {
```

`accept`:

```ts
  accept(ws: WebSocket, req: IncomingMessage, who: { userId?: Id; session?: string } = {}): void {
    // online every phone arrives from the proxy's address, so an IP says nothing about who it is
    const ip = this.publicUrl ? '' : cleanIp(req.socket.remoteAddress)
    const c: Client = { role: null, ip, loopback: this.trustsLocal(req.socket.remoteAddress), isAlive: true, userId: who.userId, session: who.session }
```

In `hello`, the host branch:

```ts
    if (m.role === 'host') {
      if (this.owner) {
        // accounts: the upgrade handler read the cookie; a room code or a PIN never makes a host
        if (c.userId !== this.owner) return refuse('signed-out')
      } else {
        const r = pinCheck(Date.now(), this.pinLockUntil, c.loopback, m.pin, this.settings.hostPin, this.pinDelayMs)
        this.pinLockUntil = r.lockUntil
        if (r.access !== 'ok') return refuse(r.access)
      }
    }
```

In `dispatch`, before `case 'cmd':`:

```ts
      case 'newRoom':
        if (c.role !== 'host') return this.error(ws, 'host-only')
        if (this.state.phase !== 'lobby') return this.error(ws, 'phase')
        return this.changeRoom(this.newRoom())
```

In `sharedRuntime`, inside `base`, after `glass: this.settings.glass,`:

```ts
        ...(this.owner ? { imageBase: `/u/${this.owner}` } : {}),
```

In `updateSettings`, right after `if (patch.language) next.language = patch.language`:

```ts
    if (this.owner) {
      // accounts: the network, Wi-Fi, host PIN and captive portal belong to the server, not to one user's library
      if (patch.glass) next.glass = { ...next.glass, ...patch.glass }
      this.saveSettings(next)
      return this.broadcast()
    }
```

Three new methods, after `connectedIds()`:

```ts
  /** Someone could be looking at this game right now: it has started, or a phone is in its lobby. */
  live(): boolean {
    return this.state.phase !== 'lobby' || this.connectedIds().length > 0
  }

  /**
   * A new room code for the running session: phones and boards on the old one are sent away, hosts stay.
   * shortcut: players who had joined stay in the list as disconnected; start a clean session instead if that confuses hosts.
   */
  changeRoom(code: string): void {
    this.session = this.store.setRoomCode(this.game.id, code)
    for (const [ws, c] of this.clients)
      if (c.role !== 'host') {
        this.error(ws, 'room')
        ws.close()
      }
    this.broadcast()
  }

  /** Sign-out: close the host sockets that were opened with that sign-in session. */
  dropSession(session: string): void {
    for (const [ws, c] of this.clients)
      if (c.session === session) {
        this.error(ws, 'signed-out')
        ws.close()
      }
  }
```

- [ ] **Step 7: Run the tests**

Run: `npm run typecheck && npx vitest run`
Expected: PASS, 0 failed. `web/` still compiles: `newRoom` is a new member of a union nobody switches over exhaustively on the client.

---

### Task 4: Auth routes

**Files:**
- Modify: `shared/src/api.ts`
- Create: `server/src/authApi.ts`

**Interfaces:**
- Consumes: `Accounts` (Task 2), `Tenants.all()`, `Hub.dropSession` (Task 3), `respond.ts` (Task 1).
- Produces:
  - `interface Me { id: Id; name: string; role: 'admin' | 'user' }` in `@quiz/shared`
  - `interface AccountsCtx { accounts: Accounts; tenants: Tenants; publicUrl: URL; openUser: (id: Id) => void }`
  - `sessionCookie(req: IncomingMessage): string | undefined`
  - `authRoute(ctx: AccountsCtx, req, res, method: string | undefined, parts: string[]): Promise<void>`

This task has no test of its own: the routes are exercised through a real server in Task 5.

- [ ] **Step 1: `Me` in `shared/src/api.ts`**

```ts
/** The signed-in user, as the server tells the page (accounts on). */
export interface Me {
  id: Id
  name: string
  role: 'admin' | 'user'
}
```

- [ ] **Step 2: Create `server/src/authApi.ts`**

```ts
import type { IncomingMessage, ServerResponse } from 'node:http'
import { z } from 'zod'
import type { Id, Me } from '@quiz/shared'
import { SESSION_MS, type AccountError, type Accounts, type User } from './accounts'
import { HttpError, issuesOf, readJson, send } from './respond'
import type { Tenants } from './tenants'

/** What the handlers need once accounts are on. */
export interface AccountsCtx {
  accounts: Accounts
  tenants: Tenants
  publicUrl: URL
  /** Create the library and hub of a user who just signed up. */
  openUser: (id: Id) => void
}

const COOKIE = 'qb_session'
/** The session token from the request's cookie, if it has the right shape. */
export const sessionCookie = (req: IncomingMessage): string | undefined => /(?:^|;\s*)qb_session=([0-9a-f]{64})(?:;|$)/.exec(req.headers.cookie ?? '')?.[1]

const cookie = (ctx: AccountsCtx, token: string, maxAgeS: number) => ({
  'Set-Cookie': `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeS}${ctx.publicUrl.protocol === 'https:' ? '; Secure' : ''}`,
})
const me = (u: User): Me => ({ id: u.id, name: u.name, role: u.role })

const Creds = z.object({ name: z.string().max(64), password: z.string().max(200) })
const Accept = Creds.extend({ token: z.string().max(64) })
const STATUS: Record<AccountError, number> = { invite: 404, 'bad-name': 400, 'name-taken': 409, 'short-password': 400, 'bad-login': 401, 'locked-login': 429 }

/** `/api/auth/*` and `/api/admin/*`. The caller has already checked Host and Origin. */
export async function authRoute(ctx: AccountsCtx, req: IncomingMessage, res: ServerResponse, method: string | undefined, parts: string[]): Promise<void> {
  const at = (m: string, ...p: string[]) => method === m && parts.length === p.length && p.every((x, i) => x === '*' || x === parts[i])
  const signedIn = ctx.accounts.session(sessionCookie(req))
  const parse = async <T extends z.ZodTypeAny>(schema: T): Promise<z.infer<T>> => {
    const body = schema.safeParse(await readJson(req))
    if (!body.success) throw new HttpError(400, 'invalid', issuesOf(body.error))
    return body.data
  }
  const answer = (r: { user: User; session: string } | AccountError) => {
    if (typeof r === 'string') throw new HttpError(STATUS[r], r)
    return send(res, 200, me(r.user), cookie(ctx, r.session, SESSION_MS / 1000))
  }

  if (at('GET', 'auth', 'me')) {
    if (!signedIn) throw new HttpError(401, 'signed-out')
    return send(res, 200, me(signedIn.user))
  }
  if (at('GET', 'auth', 'invite', '*')) {
    const inv = ctx.accounts.invite(parts[2]!)
    if (!inv) throw new HttpError(404, 'invite')
    return send(res, 200, inv)
  }
  if (at('POST', 'auth', 'accept')) {
    const b = await parse(Accept)
    const r = await ctx.accounts.accept(b.token, b.name, b.password)
    if (typeof r !== 'string') ctx.openUser(r.user.id)
    return answer(r)
  }
  if (at('POST', 'auth', 'login')) {
    const b = await parse(Creds)
    return answer(await ctx.accounts.login(b.name, b.password))
  }
  if (at('POST', 'auth', 'logout')) {
    if (signedIn) {
      ctx.accounts.endSession(signedIn.hash)
      for (const t of ctx.tenants.all()) t.hub.dropSession(signedIn.hash)
    }
    return send(res, 200, { ok: true }, cookie(ctx, '', 0))
  }
  if (at('POST', 'admin', 'invites')) {
    if (!signedIn) throw new HttpError(401, 'signed-out')
    if (signedIn.user.role !== 'admin') throw new HttpError(403, 'forbidden')
    return send(res, 200, { link: `${ctx.publicUrl.origin}/invite/${ctx.accounts.createInvite('user')}` })
  }
  throw new HttpError(404, 'not-found')
}
```

- [ ] **Step 3: Typecheck**

Run: `npm run typecheck`
Expected: PASS. Nothing calls `authRoute` yet.

---

### Task 5: The server with accounts on

**Files:**
- Modify: `server/src/api.ts` (signature, the head of `route`, PUT, import)
- Modify: `server/src/http.ts:40-66`
- Modify: `server/src/main.ts` (options, `RunningServer`, address checks, `startServer`, the CLI block)
- Create: `server/src/tenancy.test.ts`

**Interfaces:**
- Consumes: `Accounts`, `authRoute`, `sessionCookie`, `AccountsCtx`, `Tenants.ofUser`, `Hub` owner mode.
- Produces:
  - `ServerOptions.accounts?: boolean`
  - `RunningServer.accounts?: Accounts`, `RunningServer.adminInvite?: string`; `hub` and `store` become getters for `tenants.only()`
  - `createApiHandler(tenant: (req) => Tenant | null, acc?: AccountsCtx)`
  - `createHttpHandler(webDir: string, tenant: (req) => Tenant | null, acc?: AccountsCtx)`
  - WebSocket address: `/ws?role=host` or `/ws?room=CODE` with accounts on; error codes `signed-out` and `room` sent right after the upgrade when no hub matches

- [ ] **Step 1: Write the failing tests**

Create `server/src/tenancy.test.ts`:

```ts
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, describe, expect, it } from 'vitest'
import WebSocket from 'ws'
import type { Game, GameSummary, Me } from '@quiz/shared'
import { startServer, type RunningServer } from './main'
import { SimClient } from './testServer'

const webDir = mkdtempSync(join(tmpdir(), 'quiz-web-'))
writeFileSync(join(webDir, 'index.html'), '<!doctype html><title>Quiz</title>')
afterAll(() => rmSync(webDir, { recursive: true, force: true }))

const SITE = 'http://quiz.localhost'
let dir = ''
let srv: RunningServer | undefined
afterEach(async () => {
  await srv?.close()
  srv = undefined
  rmSync(dir, { recursive: true, force: true })
})
const start = async () => (srv = await startServer({ dataDir: dir, webDir, port: 0, captive: false, publicUrl: SITE, accounts: true }))
async function boot(): Promise<RunningServer> {
  dir = mkdtempSync(join(tmpdir(), 'quiz-acc-'))
  return start()
}

type Who = { me: Me; cookie: { Cookie: string } }
const call = (s: RunningServer, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
  fetch(`http://127.0.0.1:${s.port}${path}`, {
    method,
    headers: body === undefined ? headers : { 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'manual',
  })
async function signUp(s: RunningServer, link: string, name: string): Promise<Who> {
  const r = await call(s, 'POST', '/api/auth/accept', { token: link.split('/invite/')[1], name, password: 'correct horse' })
  expect(r.status).toBe(200)
  return { me: (await r.json()) as Me, cookie: { Cookie: r.headers.getSetCookie()[0]!.split(';')[0]! } }
}
/** The admin (from the start-up link) and one invited user. */
async function two(s: RunningServer) {
  const admin = await signUp(s, s.adminInvite!, 'Olena')
  const { link } = (await (await call(s, 'POST', '/api/admin/invites', undefined, admin.cookie)).json()) as { link: string }
  return { admin, ben: await signUp(s, link, 'Ben') }
}
const socket = (s: RunningServer, query: string, headers: Record<string, string> = {}) =>
  new Promise<SimClient>((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${s.port}/ws${query}`, { headers })
    const c = new SimClient(ws, 0, () => 0)
    ws.once('open', () => resolve(c))
    ws.once('error', reject)
  })
async function hostOf(s: RunningServer, who: Who) {
  const c = await socket(s, '?role=host', who.cookie)
  c.send({ type: 'hello', v: 1, role: 'host' }, 0)
  await c.next('welcome')
  return c
}
async function phone(s: RunningServer, room: string, name: string) {
  const c = await socket(s, `?room=${room}`)
  c.send({ type: 'hello', v: 1, role: 'player', room }, 0)
  await c.next('welcome')
  c.send({ type: 'join', name, color: '#ef4444' }, 0)
  await c.next('welcome', (m) => !!m.you.playerId)
  return c
}
const hubOf = (s: RunningServer, who: Who) => s.tenants.ofUser(who.me.id)!.hub

describe('accounts on', () => {
  it('starts with a one-time admin link; each user who signs up gets a library of their own', async () => {
    const s = await boot()
    expect(s.adminInvite).toMatch(/^http:\/\/quiz\.localhost\/invite\/[0-9a-f]{32}$/)
    expect((await call(s, 'GET', '/api/games')).status).toBe(401)
    expect((await call(s, 'GET', '/api/auth/me')).status).toBe(401)
    const { admin, ben } = await two(s)
    expect(admin.me).toMatchObject({ name: 'Olena', role: 'admin' })
    expect(ben.me.role).toBe('user')
    expect((await call(s, 'GET', `/api/auth/invite/${s.adminInvite!.split('/invite/')[1]}`)).status).toBe(404) // spent
    expect((await call(s, 'POST', '/api/admin/invites', undefined, ben.cookie)).status).toBe(403)

    const made = (await (await call(s, 'POST', '/api/games', { title: "Ben's quiz" }, ben.cookie)).json()) as { id: string }
    const titles = async (who: Who) => ((await (await call(s, 'GET', '/api/games', undefined, who.cookie)).json()) as { games: GameSummary[] }).games.map((g) => g.title)
    expect(await titles(ben)).toContain("Ben's quiz")
    expect(await titles(admin)).not.toContain("Ben's quiz")
    expect((await call(s, 'GET', `/api/games/${made.id}`, undefined, admin.cookie)).status).toBe(404)

    const again = await call(s, 'POST', '/api/auth/login', { name: 'ben', password: 'correct horse' })
    expect(again.headers.getSetCookie()[0]).toMatch(/^qb_session=[0-9a-f]{64}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=2592000$/)
    const wrong = await call(s, 'POST', '/api/auth/login', { name: 'Ben', password: 'nope' })
    expect([wrong.status, await wrong.json()]).toEqual([401, { error: 'bad-login' }])
    expect((await call(s, 'POST', '/api/auth/login', { name: 'Ben', password: 'correct horse' })).status).toBe(429)
  })

  it('runs two hosts at the same time, each with a room, players and settings of their own', async () => {
    const s = await boot()
    const { admin, ben } = await two(s)
    await hostOf(s, admin)
    const hb = await hostOf(s, ben)
    const ra = hubOf(s, admin).session.roomCode
    const rb = hubOf(s, ben).session.roomCode
    expect(ra).toMatch(/^[A-Z]{6}$/)
    expect(rb).not.toBe(ra)

    await phone(s, rb, 'Anna')
    expect(hubOf(s, ben).state.players.map((p) => p.name)).toEqual(['Anna'])
    expect(hubOf(s, admin).state.players).toEqual([])

    const board = await socket(s, `?room=${rb.toLowerCase()}`)
    board.send({ type: 'hello', v: 1, role: 'board' }, 0)
    const w = await board.next('welcome')
    expect(w.runtime.roomCode).toBe(rb)
    expect(w.runtime.imageBase).toBe(`/u/${ben.me.id}`)
    expect(w.runtime.joinUrl).toBe(`${SITE}/play?room=${rb}`)

    // a user's settings: the look is theirs, the server-wide ones are not
    hb.send({ type: 'settings', patch: { hostPin: '12345678', wifi: { ssid: 'X', password: 'y' }, glass: { theme: 'light' } } }, 0)
    await hb.next('view', (m) => m.runtime.glass.theme === 'light')
    expect(hubOf(s, ben).settings.hostPin).toBeUndefined()
    expect(hubOf(s, ben).settings.wifi).toBeUndefined()
    expect(hubOf(s, admin).settings.glass.theme).toBe('dark')
  })

  it('gives the host role only to the owner\'s cookie, and sign-out takes it away', async () => {
    const s = await boot()
    const { ben } = await two(s)
    const rb = hubOf(s, ben).session.roomCode
    let c = await socket(s, '?role=host') // no cookie
    expect((await c.next('error')).code).toBe('signed-out')
    c = await socket(s, `?room=${rb}`) // a room code is not enough
    c.send({ type: 'hello', v: 1, role: 'host' }, 0)
    expect((await c.next('error')).code).toBe('signed-out')
    c = await socket(s, '?room=OOOOOO') // no such room: O is never in a code
    expect((await c.next('error')).code).toBe('room')
    c = await socket(s, '') // the old bare address
    expect((await c.next('error')).code).toBe('room')

    const hb = await hostOf(s, ben)
    expect((await call(s, 'POST', '/api/auth/logout', undefined, ben.cookie)).status).toBe(200)
    expect((await hb.next('error')).code).toBe('signed-out')
    expect((await call(s, 'GET', '/api/games', undefined, ben.cookie)).status).toBe(401)
  })

  it('refuses a save that does not say which revision it was based on', async () => {
    const s = await boot()
    const { admin } = await two(s)
    const got = await call(s, 'GET', '/api/games/sample', undefined, admin.cookie)
    const game = (await got.json()) as Game
    expect((await call(s, 'PUT', '/api/games/sample', { ...game, title: 'X' }, admin.cookie)).status).toBe(400)
    expect((await call(s, 'PUT', '/api/games/sample', { ...game, title: 'X' }, { ...admin.cookie, 'X-Base': got.headers.get('X-Rev')! })).status).toBe(200)
  })

  it('serves a picture to its owner always, and to others only while that game is live', async () => {
    const s = await boot()
    const { admin, ben } = await two(s)
    const up = await fetch(`http://127.0.0.1:${s.port}/api/games/sample/images`, { method: 'POST', headers: { 'Content-Type': 'image/png', ...ben.cookie }, body: new Uint8Array([137, 80, 78, 71]) })
    const { path } = (await up.json()) as { path: string }
    const url = `/u/${ben.me.id}/games/sample/${path}`
    expect((await call(s, 'GET', url, undefined, ben.cookie)).status).toBe(200) // the owner
    expect((await call(s, 'GET', url)).status).toBe(404) // nobody is playing it
    expect((await call(s, 'GET', url, undefined, admin.cookie)).status).toBe(404) // another member
    await phone(s, hubOf(s, ben).session.roomCode, 'Anna') // a phone in the lobby: live
    expect((await call(s, 'GET', url)).status).toBe(200)
    expect((await call(s, 'GET', `/u/${admin.me.id}/games/sample/${path}`)).status).toBe(404)
    expect((await call(s, 'GET', `/games/sample/${path}`)).status).toBe(404) // the address without a user is gone
    expect((await call(s, 'GET', '/')).status).toBe(302)
    expect((await call(s, 'GET', '/invite/anything')).status).toBe(200) // the page; the token is checked by the API
  })

  it('keeps users, sign-ins, libraries and room codes across a restart', async () => {
    const s = await boot()
    const { ben } = await two(s)
    const rb = hubOf(s, ben).session.roomCode
    await s.close()
    const t = await start()
    expect(t.adminInvite).toBeUndefined() // there is an admin now
    expect((await call(t, 'GET', '/api/auth/me', undefined, ben.cookie)).status).toBe(200)
    expect(hubOf(t, ben).session.roomCode).toBe(rb)
  })

  it('refuses to start without a public address, or with a plain-http one that is not local', async () => {
    dir = mkdtempSync(join(tmpdir(), 'quiz-acc-'))
    await expect(startServer({ dataDir: dir, webDir, port: 0, accounts: true })).rejects.toThrow(/PUBLIC_URL/)
    await expect(startServer({ dataDir: dir, webDir, port: 0, publicUrl: 'http://quiz.example.com', accounts: true })).rejects.toThrow(/https/)
  })
})
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run server/src/tenancy.test.ts`
Expected: FAIL. Typecheck would reject `accounts: true`; at run time the server starts without accounts, so `s.adminInvite` is undefined in the first test.

- [ ] **Step 3: `server/src/api.ts`**

Imports:

```ts
import { authRoute, type AccountsCtx } from './authApi'
```

The handler head, replacing everything from `export function createApiHandler` down to and including the old origin check:

```ts
const ZIP_LIMIT_ACCOUNTS = 30 * MB // file writes are synchronous: a big import pauses every running game

/**
 * Answers `/api/*` (spec §11, API contract) and returns true; returns false for any other path.
 * `tenant` says whose library a request is for (null: nobody is signed in). `acc` is set when accounts are on.
 */
export function createApiHandler(tenant: (req: IncomingMessage) => Tenant | null, acc?: AccountsCtx) {
  async function route(req: IncomingMessage, res: ServerResponse, parts: string[]): Promise<void> {
    const method = req.method === 'HEAD' ? 'GET' : req.method
    if (acc) {
      // The Host and Origin checks come first, for sign-in too: another site must not sign anyone in or out.
      if (!allowedUpgrade(req.headers.host, method === 'GET' ? undefined : req.headers.origin, acc.publicUrl.host)) throw new HttpError(403, 'origin')
      if (parts[0] === 'auth' || parts[0] === 'admin') return authRoute(acc, req, res, method, parts)
    }
    const tn = tenant(req)
    if (!tn) throw new HttpError(401, 'signed-out')
    const { store, hub } = tn
    const need = (id: string) => {
      if (!store.listGames().includes(id)) throw new HttpError(404, 'not-found')
    }
    if (!acc) {
      const pin = req.headers['x-host-pin']
      const auth = apiAuth(hub.trustsLocal(req.socket.remoteAddress), typeof pin === 'string' ? pin : undefined, hub.settings.hostPin, Date.now(), hub.pinLockUntil, hub.pinDelayMs)
      hub.pinLockUntil = auth.lockUntil
      if (auth.error) throw new HttpError(auth.error === 'local-only' ? 403 : 401, auth.error)
      // The Host check covers GET too (DNS rebinding could otherwise read answers). A missing Origin is accepted on
      // non-GET: browsers always send Origin cross-origin, curl from another device still needs the PIN above, and a
      // loopback request without Origin is the local user.
      if (!allowedUpgrade(req.headers.host, method === 'GET' ? undefined : req.headers.origin, hub.publicUrl?.host)) throw new HttpError(403, 'origin')
    }
```

In the PUT route, after `const base = req.headers['x-base']`:

```ts
      // accounts: two people (the author and, later, the admin) can have one game open, so every save says what it was based on
      if (acc && typeof base !== 'string') throw new HttpError(400, 'invalid', ['X-Base: required'])
```

In the import route: `const bytes = await readBody(req, acc ? ZIP_LIMIT_ACCOUNTS : ZIP_LIMIT)`.

- [ ] **Step 4: `server/src/http.ts`**

Imports: add `import { sessionCookie, type AccountsCtx } from './authApi'`.

The handler, replacing from `export function createHttpHandler` to just before `if (APP_ROUTES.has(path)) {`:

```ts
/** Serves the API (the only non-GET routes), the built web app, game images, and the host-screen gate. */
export function createHttpHandler(webDir: string, tenant: (req: IncomingMessage) => Tenant | null, acc?: AccountsCtx) {
  const root = resolve(webDir)
  const api = createApiHandler(tenant, acc)
  const image = (res: ServerResponse, path: () => string) => {
    try {
      const p = path()
      return existsSync(p) ? file(res, p, IMAGE_HEADERS) : text(res, 404, 'Not found')
    } catch {
      return text(res, 404, 'Not found') // an unsafe name
    }
  }
  return (req: IncomingMessage, res: ServerResponse): void => {
    if (api(req, res)) return
    if (req.method !== 'GET' && req.method !== 'HEAD') return text(res, 405, 'Method not allowed')
    let path: string
    try {
      path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname)
    } catch {
      return text(res, 400, 'Bad request')
    }

    if (acc) {
      if (path === '/') {
        res.writeHead(302, { Location: '/host' })
        return void res.end()
      }
      const img = /^\/u\/([^/]+)\/games\/([^/]+)\/images\/([^/]+)$/.exec(path)
      if (img) {
        if (!allowedUpgrade(req.headers.host, undefined, acc.publicUrl.host)) return text(res, 403, 'Forbidden') // DNS rebinding
        const [, userId, gameId, name] = img as unknown as [string, string, string, string]
        const t = acc.tenants.ofUser(userId)
        const mine = acc.accounts.session(sessionCookie(req))?.user.id === userId
        // Without the owner's sign-in only what a phone or the board needs right now: the game being played.
        // File names are content hashes, so a guessable address must not open a draft.
        if (!t || !(mine || (t.hub.live() && t.hub.activeId() === gameId))) return text(res, 404, 'Not found')
        return image(res, () => t.store.imagePath(gameId, name))
      }
    } else {
      const { store, hub } = tenant(req)!
      const img = /^\/games\/([^/]+)\/images\/([^/]+)$/.exec(path)
      if (img) {
        if (!allowedUpgrade(req.headers.host, undefined, hub.publicUrl?.host)) return text(res, 403, 'Forbidden') // DNS rebinding
        return image(res, () => store.imagePath(img[1]!, img[2]!))
      }
      if (path === '/host' && !hub.trustsLocal(req.socket.remoteAddress) && !hub.settings.hostPin)
        return text(res, 403, 'The host screen only opens on the quiz Mac. Set a host PIN there to allow other devices.')
    }

    if (APP_ROUTES.has(path) || (acc && path.startsWith('/invite/'))) {
```

The body of that last `if` and everything after it are unchanged.

- [ ] **Step 5: `server/src/main.ts`**

Imports to add:

```ts
import type { IncomingMessage } from 'node:http'
import { WebSocketServer, type WebSocket } from 'ws'
import { roomCode, type Id } from '@quiz/shared'
import { Accounts } from './accounts'
import { sessionCookie, type AccountsCtx } from './authApi'
import { Tenants, type Tenant } from './tenants'
```

(Merge with the lines already there: `WebSocketServer` and `Tenants` are imported today.)

`ServerOptions` gets:

```ts
  accounts?: boolean // env QUIZ_ACCOUNTS=1: sign-in, and a library and a live game per user. Needs publicUrl.
```

`RunningServer` becomes:

```ts
export interface RunningServer {
  port: number
  /** Accounts off: the one hub and store. With accounts on there is one per user: use `tenants`. */
  hub: Hub
  store: Store
  tenants: Tenants
  accounts?: Accounts
  /** Accounts on and no admin yet: the one-time link that creates the admin account. */
  adminInvite?: string
  close(): Promise<void>
}
```

The address checks, replacing `onlineAddress`:

```ts
/** PUBLIC_URL must be a site address and nothing more. */
function siteAddress(raw: string): URL {
  const u = URL.canParse(raw) ? new URL(raw) : undefined
  if (!u || !/^https?:$/.test(u.protocol) || u.pathname !== '/' || u.search || u.hash)
    throw new Error(`PUBLIC_URL must be the site address alone, like https://quiz.example.com (got "${raw}").`)
  return u
}

/** Online mode with one host needs a real host password: refuse to start half-open. */
function onlineAddress(raw: string, hostPin: string | undefined): URL {
  const u = siteAddress(raw)
  if ((hostPin ?? '').length < ONLINE_PIN_MIN)
    throw new Error(
      `Playing online (PUBLIC_URL) needs a host password of at least ${ONLINE_PIN_MIN} characters. Start once without PUBLIC_URL and set the host PIN in the host screen's settings.`,
    )
  return u
}

const localName = (h: string) => h === 'localhost' || h.endsWith('.localhost') || h === '127.0.0.1' || h === '[::1]'

/** Accounts need the address people open, and https: browsers do not send the sign-in cookie over plain http. Local names are for tests. */
function accountsAddress(raw: string | undefined): URL {
  if (!raw) throw new Error('QUIZ_ACCOUNTS=1 needs PUBLIC_URL: the https address people open.')
  const u = siteAddress(raw)
  if (u.protocol !== 'https:' && !localName(u.hostname)) throw new Error(`With accounts on, PUBLIC_URL must start with https:// (got "${raw}").`)
  return u
}
```

`startServer`, from its first line to the `try { port = await listen(...)`:

```ts
export async function startServer(o: ServerOptions): Promise<RunningServer> {
  let port = o.port
  const beat = o.heartbeatMs ?? 10000
  const tenants = new Tenants(o.accounts ? () => roomCode(6) : undefined)
  let publicUrl: URL | undefined
  let acc: AccountsCtx | undefined
  let adminInvite: string | undefined

  if (o.accounts) {
    const site = (publicUrl = accountsAddress(o.publicUrl))
    const accounts = new Accounts(o.dataDir) // holds the lock on the data folder; no Store is opened on it
    const openUser = (id: Id) => {
      const store = new Store(join(o.dataDir, 'users', id))
      const hub = new Hub(store, () => port, 0, o.graceMs, site, tenants.newRoom, id)
      if (tenants.byRoom(hub.session.roomCode)) hub.changeRoom(tenants.newRoom()) // two libraries arrived with the same code
      hub.startHeartbeat(beat)
      tenants.add({ store, hub }, id)
    }
    for (const u of accounts.users()) {
      try {
        openUser(u.id)
      } catch (e) {
        console.error(`[accounts] could not open the library of "${u.name}": ${(e as Error).message}`) // the others still start
      }
    }
    if (!accounts.hasAdmin()) adminInvite = `${site.origin}/invite/${accounts.createInvite('admin')}`
    acc = { accounts, tenants, publicUrl: site, openUser }
  } else {
    const store = new Store(o.dataDir)
    try {
      if (o.publicUrl) publicUrl = onlineAddress(o.publicUrl, store.loadSettings().hostPin)
    } catch (e) {
      store.close()
      throw e
    }
    const hub = new Hub(store, () => port, o.pinDelayMs ?? (publicUrl ? 5000 : 1000), o.graceMs, publicUrl, tenants.newRoom)
    hub.startHeartbeat(beat)
    tenants.add({ store, hub })
  }
  const closeAll = () => {
    tenants.close()
    acc?.accounts.close()
  }

  /** Whose library an HTTP request is for. */
  const tenantOf = (req: IncomingMessage): Tenant | null => {
    if (!acc) return tenants.only()
    const s = acc.accounts.session(sessionCookie(req))
    return (s && tenants.ofUser(s.user.id)) ?? null
  }
  const http = createServer(createHttpHandler(o.webDir, tenantOf, acc))
  const wss = new WebSocketServer({ noServer: true, maxPayload: 65536 })
  // The client stops retrying on these codes, so the socket is accepted first and then told why.
  const refuse = (ws: WebSocket, code: string) => {
    ws.send(JSON.stringify({ type: 'error', code, message: code }))
    ws.close()
  }
  /** Which hub a new socket belongs to: a host's from the cookie, a board's or a phone's from the room in the address. */
  const route = (ws: WebSocket, req: IncomingMessage) => {
    if (!acc) return tenants.only().hub.accept(ws, req)
    const q = new URL(req.url ?? '/', 'http://x').searchParams
    if (q.get('role') === 'host') {
      const s = acc.accounts.session(sessionCookie(req))
      const t = s && tenants.ofUser(s.user.id)
      return s && t ? t.hub.accept(ws, req, { userId: s.user.id, session: s.hash }) : refuse(ws, 'signed-out')
    }
    const t = tenants.byRoom(q.get('room') ?? '')
    return t ? t.hub.accept(ws, req) : refuse(ws, 'room')
  }
  http.on('upgrade', (req, socket, head) => {
    let pathname = ''
    try {
      pathname = new URL(req.url ?? '/', 'http://x').pathname
    } catch {
      /* malformed target: fall through and destroy */
    }
    if (pathname !== '/ws' || !allowedUpgrade(req.headers.host, req.headers.origin, publicUrl?.host)) return socket.destroy()
    wss.handleUpgrade(req, socket, head, (ws) => route(ws, req))
  })
  try {
    port = await listen(http, o.port, o.portTries ?? 1)
  } catch (e) {
    closeAll()
    throw e
  }
```

The captive-portal block uses the single hub. Its first line becomes these two, and every `hub.` inside the block becomes `solo.`:

```ts
  const solo = acc ? undefined : tenants.only().hub
  if (solo && o.captive !== false && !publicUrl && solo.settings.captivePortal.enabled) {
```

The returned object:

```ts
  return {
    port,
    get hub() {
      return tenants.only().hub
    },
    get store() {
      return tenants.only().store
    },
    tenants,
    accounts: acc?.accounts,
    adminInvite,
    close: () =>
      new Promise<void>((resolve) => {
        closeAll()
        wss.close()
        for (const x of extras) x.close()
        http.closeAllConnections()
        http.close(() => resolve())
      }),
  }
```

The CLI block at the bottom, from `let wanted: number` to the end of the `console.log` that prints the addresses:

```ts
  const accountsOn = process.env.QUIZ_ACCOUNTS === '1'
  let wanted: number
  try {
    if (accountsOn) {
      wanted = Number(process.env.PORT) || 4000 // no settings file of the server's own with accounts on
    } else {
      const peek = new Store(dataDir) // also fails fast when another server holds the lock
      wanted = Number(process.env.PORT) || peek.loadSettings().port
      peek.close()
    }
    s = await startServer({ dataDir, webDir: join(root, 'web', 'dist'), port: wanted, portTries: 10, publicUrl: process.env.PUBLIC_URL, accounts: accountsOn })
  } catch (e) {
    console.error(`\n${(e as Error).message}\n`)
    process.exit(1)
  }
  if (s.port !== wanted) console.warn(`\nWarning: port ${wanted} was busy, so the server is on ${s.port}. Phones that joined before must scan the QR code again.`)
  if (accountsOn)
    console.log(
      `\nQuiz Board is running with accounts\n  Site: ${process.env.PUBLIC_URL}\n` +
        (s.adminInvite ? `  There is no admin yet. Open this link once to create the admin account:\n  ${s.adminInvite}\n` : ''),
    )
  else
    console.log(
      `\nQuiz Board is running\n  Host:   http://localhost:${s.port}/host\n  Board:  http://localhost:${s.port}/board\n  Phones: ${s.hub.joinUrl()}\n`,
    )
```

Keep whatever follows the old `console.log` (signal handlers) as it is.

- [ ] **Step 6: Run the tests**

Run: `npm run typecheck && npx vitest run`
Expected: PASS, 0 failed, including the 7 new tests in `tenancy.test.ts`. If `api.test.ts:55` fails to compile, its resolver still returns a `Tenant`, which fits `Tenant | null`: no edit is needed there.

---

### Task 6: The client connects to the right hub and finds pictures

**Files:**
- Create: `web/src/net/imageBase.ts`
- Modify: `web/src/board/ImageZoom.tsx:22-28`
- Modify: `web/src/host/CluePanel.tsx:78`
- Modify: `web/src/net/useServer.ts:25`, `:153`, the top of `ws.onmessage`
- Modify: `web/src/board/BoardPage.tsx:84-85`
- Modify: `web/src/host/HostPage.tsx` (the board link)

**Interfaces:**
- Consumes: `Runtime.imageBase` (Task 3); the WebSocket address rules (Task 5).
- Produces: `imageUrl(gameId, path)` and `setImageBase(base)` from `web/src/net/imageBase.ts`; `ImageZoom.tsx` re-exports `imageUrl`, so its four importers do not change.

No new automated test here: Task 9 drives it in a browser. The existing browser tests prove nothing broke with accounts off.

- [ ] **Step 1: Create `web/src/net/imageBase.ts`**

```ts
// Accounts on: every picture address starts with `/u/<userId>`, which the server sends in the runtime.
// A page has one connection to one hub, so one module value serves every component that shows a picture.
let base = ''

export const setImageBase = (b: string | undefined): void => {
  base = b ?? ''
}

/** Clue images are stored per game (`images/x.svg` → `<base>/games/<id>/images/x.svg`); absolute paths pass through. */
export function imageUrl(gameId: string | undefined, path: string | undefined): string | null {
  if (!path) return null
  if (/^(\/|https?:|data:|blob:)/.test(path)) return path
  return gameId ? `${base}/games/${encodeURIComponent(gameId)}/${path}` : null
}
```

- [ ] **Step 2: Use it**

`web/src/board/ImageZoom.tsx`: delete the `imageUrl` function and its comment, and add next to the imports:

```ts
export { imageUrl } from '../net/imageBase'
```

If `ImageZoom.tsx` itself calls `imageUrl`, also `import { imageUrl } from '../net/imageBase'`.

`web/src/host/CluePanel.tsx:78`, with `import { imageUrl } from '../net/imageBase'` at the top:

```tsx
      {side.image && <img src={imageUrl(game.id, side.image) ?? undefined} alt="" />}
```

- [ ] **Step 3: `web/src/net/useServer.ts`**

Import `setImageBase` from `./imageBase`. Then:

```ts
/** Error codes after which the server closes the socket and retrying cannot help. */
const REFUSED = new Set(['version', 'room', 'local-only', 'pin-required', 'bad-pin', 'signed-out'])
```

In `connect`:

```ts
      // accounts on: the server picks the hub before the first message, from the cookie (hosts) or the room (boards, phones)
      const q = role === 'host' ? '?role=host' : room ? `?room=${encodeURIComponent(room)}` : ''
      const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws${q}`)
```

In `ws.onmessage`, right after the `JSON.parse` `try`/`catch`:

```ts
        if (m.type === 'welcome' || m.type === 'view') setImageBase(m.runtime.imageBase) // before the state update that renders pictures
```

- [ ] **Step 4: The board takes its room from the address**

`web/src/board/BoardPage.tsx`:

```tsx
export function BoardPage({ host }: { host: boolean }) {
  // accounts on: the room in the address says whose board this is. Without accounts there is one game and no room is needed.
  const room = host ? undefined : new URLSearchParams(location.search).get('room')?.toUpperCase() || undefined
  const s = useServer(host ? 'host' : 'board', { pin: host ? readPin() : undefined, room })
```

`web/src/host/HostPage.tsx`, the board link in the header:

```tsx
        <a href={`/board?room=${rt.roomCode}`} target="_blank" rel="noreferrer">
```

- [ ] **Step 5: Run the checks**

Run: `npm run typecheck && npm run build && npm run e2e`
Expected: PASS, 8 browser tests, all with accounts off.

---

### Task 7: Sign in, sign up, sign out, invite

**Files:**
- Modify: `shared/src/i18n/host.ts`, `shared/src/i18n/errors.ts`
- Modify: `web/src/net/api.ts`
- Create: `web/src/account/SignInForm.tsx`, `web/src/account/InvitePage.tsx`
- Modify: `web/src/main.tsx`
- Modify: `web/src/host/HostPage.tsx`

**Interfaces:**
- Consumes: the auth routes (Task 4), `Me` (Task 4), the `signed-out` refusal (Task 5).
- Produces: `api.me`, `api.inviteInfo`, `api.accept`, `api.login`, `api.logout`, `api.invite`; `SignInForm()`; `InvitePage({ token })`.

- [ ] **Step 1: Texts**

`shared/src/i18n/host.ts`, in `uk` after `'host.pinOpen'`:

```ts
    'host.signIn.title': 'Вхід',
    'host.signIn.name': "Ім'я",
    'host.signIn.password': 'Пароль',
    'host.signIn.submit': 'Увійти',
    'host.signOut': 'Вийти',
    'host.invite': 'Запросити',
    'host.invitePrompt': 'Надішліть це посилання. Воно діє 7 днів і лише один раз.',
    'host.newRoom': 'Новий код кімнати',
    'host.newRoomConfirm': 'Старий код перестане діяти: телефони й табло треба буде підключити за новим. Змінити код?',
    'host.signUp.title': 'Створіть обліковий запис',
    'host.signUp.password': 'Пароль (щонайменше 8 символів)',
    'host.signUp.notice': 'Адміністратор цього сервера може бачити й редагувати ваші вікторини.',
    'host.signUp.submit': 'Створити',
```

and in `en` after `'host.pinOpen'`:

```ts
    'host.signIn.title': 'Sign in',
    'host.signIn.name': 'Name',
    'host.signIn.password': 'Password',
    'host.signIn.submit': 'Sign in',
    'host.signOut': 'Sign out',
    'host.invite': 'Invite',
    'host.invitePrompt': 'Send this link. It works for 7 days and only once.',
    'host.newRoom': 'New room code',
    'host.newRoomConfirm': 'The old code stops working: phones and boards must connect with the new one. Change the code?',
    'host.signUp.title': 'Create your account',
    'host.signUp.password': 'Password (at least 8 characters)',
    'host.signUp.notice': 'The admin of this server can see and edit your quizzes.',
    'host.signUp.submit': 'Create',
```

`shared/src/i18n/errors.ts`, in `uk` after `'error.short-pin'`:

```ts
    'error.signed-out': 'Спершу увійдіть на екрані ведучого.',
    'error.api.signed-out': 'Ви не ввійшли. Оновіть сторінку й увійдіть.',
    'error.api.bad-login': "Неправильне ім'я або пароль.",
    'error.api.locked-login': 'Зачекайте кілька секунд і спробуйте ще раз.',
    'error.api.invite': 'Це запрошення вже використано або воно застаріло. Попросіть нове.',
    'error.api.bad-name': "Ім'я: від 2 до 32 символів, літери, цифри, пробіл, крапка, дефіс.",
    'error.api.name-taken': "Це ім'я вже зайняте.",
    'error.api.short-password': 'Пароль має бути щонайменше з 8 символів.',
```

and in `en` after `'error.short-pin'`:

```ts
    'error.signed-out': 'Sign in on the host screen first.',
    'error.api.signed-out': 'You are signed out. Reload the page and sign in.',
    'error.api.bad-login': 'Wrong name or password.',
    'error.api.locked-login': 'Wait a few seconds and try again.',
    'error.api.invite': 'This invite was already used or has expired. Ask for a new one.',
    'error.api.bad-name': 'Name: 2 to 32 characters, letters, digits, space, dot, hyphen.',
    'error.api.name-taken': 'This name is taken.',
    'error.api.short-password': 'The password needs at least 8 characters.',
```

- [ ] **Step 2: API client**

`web/src/net/api.ts`: add `type Me` to the import from `@quiz/shared`, and to the `api` object:

```ts
  /** Accounts: who is signed in. Rejects when nobody is, and when the server has no accounts. */
  me: () => call('GET', '/api/auth/me').then(json<Me>),
  inviteInfo: (token: string) => call('GET', `/api/auth/invite/${encodeURIComponent(token)}`).then(json<{ role: Me['role'] }>),
  accept: (token: string, name: string, password: string) => call('POST', '/api/auth/accept', { token, name, password }).then(json<Me>),
  login: (name: string, password: string) => call('POST', '/api/auth/login', { name, password }).then(json<Me>),
  logout: async () => void (await call('POST', '/api/auth/logout')),
  /** Admin: a one-time sign-up link. */
  invite: () => call('POST', '/api/admin/invites').then(json<{ link: string }>),
```

- [ ] **Step 3: Create `web/src/account/SignInForm.tsx`**

```tsx
import { useState, type FormEvent } from 'react'
import { api, apiErrorText } from '../net/api'
import { useT } from '../i18n'
import { Glass } from '../glass/Glass'

/** Name and password. On success the page reloads, so every connection starts again with the cookie. */
export function SignInForm() {
  const { lang, t } = useT()
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await api.login(name, password)
      location.reload()
    } catch (err) {
      setError(err)
      setBusy(false)
    }
  }
  return (
    <main className="center">
      <Glass variant="panel" as="form" onSubmit={submit} className="pin">
        <h1>{t('host.signIn.title')}</h1>
        <label>
          {t('host.signIn.name')}
          <input value={name} autoComplete="username" autoFocus data-testid="signin-name" onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          {t('host.signIn.password')}
          <input type="password" value={password} autoComplete="current-password" data-testid="signin-password" onChange={(e) => setPassword(e.target.value)} />
        </label>
        {error !== null && (
          <p className="warn" role="alert">
            {apiErrorText(error, lang)}
          </p>
        )}
        <Glass variant="button" as="button" type="submit" pressable disabled={busy} data-testid="signin-submit">
          {t('host.signIn.submit')}
        </Glass>
      </Glass>
    </main>
  )
}
```

- [ ] **Step 4: Create `web/src/account/InvitePage.tsx`**

```tsx
import { useEffect, useState, type FormEvent } from 'react'
import { PALETTES } from '@quiz/shared'
import { api, apiErrorText } from '../net/api'
import { LangProvider, useT } from '../i18n'
import { Glass } from '../glass/Glass'
import { GlassShell } from '../glass/GlassProvider'

function InviteForm({ token }: { token: string }) {
  const { lang, t } = useT()
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<unknown>(null)
  const [dead, setDead] = useState<unknown>(null) // the link itself is no good: no form
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    api.inviteInfo(token).catch(setDead)
  }, [token])
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await api.accept(token, name, password)
      location.href = '/host'
    } catch (err) {
      setError(err)
      setBusy(false)
    }
  }
  if (dead !== null)
    return (
      <main className="center">
        <Glass variant="card">
          <h1 data-testid="invite-dead">{apiErrorText(dead, lang)}</h1>
        </Glass>
      </main>
    )
  return (
    <main className="center">
      <Glass variant="panel" as="form" onSubmit={submit} className="pin">
        <h1>{t('host.signUp.title')}</h1>
        <label>
          {t('host.signIn.name')}
          <input value={name} autoComplete="username" autoFocus maxLength={32} data-testid="invite-name" onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          {t('host.signUp.password')}
          <input type="password" value={password} autoComplete="new-password" minLength={8} data-testid="invite-password" onChange={(e) => setPassword(e.target.value)} />
        </label>
        <p className="muted">{t('host.signUp.notice')}</p>
        {error !== null && (
          <p className="warn" role="alert">
            {apiErrorText(error, lang)}
          </p>
        )}
        <Glass variant="button" as="button" type="submit" pressable disabled={busy} data-testid="invite-submit">
          {t('host.signUp.submit')}
        </Glass>
      </Glass>
    </main>
  )
}

/** The page behind an invite link: choose a name and a password. The language follows the browser. */
export function InvitePage({ token }: { token: string }) {
  return (
    <GlassShell settings={undefined} palette={PALETTES[0]}>
      <LangProvider lang={undefined}>
        <InviteForm token={token} />
      </LangProvider>
    </GlassShell>
  )
}
```

- [ ] **Step 5: Route in `web/src/main.tsx`**

Import `InvitePage` from `./account/InvitePage`, and put this branch before `path === '/style'`:

```tsx
  ) : path.startsWith('/invite/') ? (
    <InvitePage token={path.slice('/invite/'.length)} />
```

- [ ] **Step 6: `HostPage`: sign-in, and the account bar**

`web/src/host/HostPage.tsx`. Imports:

```tsx
import type { Me } from '@quiz/shared'
import { api } from '../net/api'
import { SignInForm } from '../account/SignInForm'
```

(If `api` or a `@quiz/shared` type import is already there, extend that line.)

State, next to `editId`:

```tsx
  const [me, setMe] = useState<Me | null>(null) // accounts on: who is signed in; null without accounts
```

An effect below the other effects (above the early returns):

```tsx
  const signedIn = s.status === 'open' && s.view?.role === 'host' && !!s.runtime?.imageBase
  useEffect(() => {
    if (signedIn) api.me().then(setMe, () => setMe(null))
  }, [signedIn])
```

In the `if (s.status === 'refused')` block, before the PIN branch:

```tsx
    if (code === 'signed-out') return shell(<SignInForm />)
```

In the header, after the board link:

```tsx
        {me && (
          <span className="host-me">
            <b data-testid="host-me">{me.name}</b>{' '}
            {me.role === 'admin' && (
              <Glass
                variant="button"
                as="button"
                pressable
                data-testid="host-invite"
                onClick={() => void api.invite().then(({ link }) => window.prompt(T('host.invitePrompt'), link), () => {})}
              >
                {T('host.invite')}
              </Glass>
            )}{' '}
            <Glass variant="button" as="button" pressable data-testid="host-signout" onClick={() => void api.logout().then(() => location.reload())}>
              {T('host.signOut')}
            </Glass>
          </span>
        )}
```

- [ ] **Step 7: Run the checks**

Run: `npm run typecheck && npm run build && npm run e2e`
Expected: PASS, 8 browser tests. With accounts off `signedIn` is never true, so no account request is made and nothing new is shown.

---

### Task 8: Settings that belong to the server, and "New room code"

**Files:**
- Modify: `web/src/host/SettingsForm.tsx`
- Modify: `web/src/host/HostPage.tsx`

**Interfaces:**
- Consumes: `Runtime.imageBase` as the sign that accounts are on; the `newRoom` message (Task 3).
- Produces: `SettingsForm` prop `ownServer: boolean`.

- [ ] **Step 1: `SettingsForm` hides what a user does not own**

`web/src/host/SettingsForm.tsx`: the signature becomes

```tsx
/** `ownServer` false = accounts on: Wi-Fi, network, host PIN and captive portal are the server's, so they are not shown. */
export function SettingsForm({ host, phase, send, ownServer }: { host: HostRuntime; phase: Phase; send: (m: ClientMsg) => void; ownServer: boolean }) {
```

`save` sends only what applies:

```tsx
    send({
      type: 'settings',
      patch: ownServer
        ? {
            lanIp,
            wifi: ssid.trim() ? { ssid: ssid.trim(), password } : null,
            hostPin: pin.trim() || null,
            captivePortal: { enabled: captive, markOnlineAfterJoin: online },
            glass: { tier: glassTier, highContrast, theme },
          }
        : { glass: { tier: glassTier, highContrast, theme } },
    })
```

Wrap the three `<fieldset>` blocks whose legends are `host.wifi`, `host.network` and `host.captive` in `{ownServer && (<> ... </>)}`.

- [ ] **Step 2: `HostPage`**

Pass the prop:

```tsx
      {tab === 'play' && <SettingsForm host={s.runtime.host} phase={state.phase} send={s.send} ownServer={!s.runtime.imageBase} />}
```

In the header, right after the `<span>` that shows the room code:

```tsx
        {s.runtime.imageBase && state.phase === 'lobby' && (
          <Glass variant="button" as="button" pressable data-testid="host-new-room" onClick={() => window.confirm(T('host.newRoomConfirm')) && s.send({ type: 'newRoom' })}>
            {T('host.newRoom')}
          </Glass>
        )}
```

- [ ] **Step 3: Run the checks**

Run: `npm run typecheck && npm run build && npm run e2e`
Expected: PASS, 8 browser tests.

---

### Task 9: Two hosts in a browser

**Files:**
- Create: `e2e/accounts.spec.ts`

- [ ] **Step 1: Write the test**

```ts
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { startServer } from '../server/src/main'
import { iPhone, shooter, webDir } from './helpers'

/** Accounts on: invite, sign up, two hosts live at once, sign out and in again. Chrome resolves *.localhost to this Mac. */

const shot = shooter()
const PASS = 'correct horse'

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, () => {
      const { port } = s.address() as { port: number }
      s.close(() => resolve(port))
    })
  })

const desktop = async (browser: Browser) => (await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' })).newPage()
async function signUp(page: Page, link: string, name: string) {
  await page.goto(link)
  await page.getByTestId('invite-name').fill(name)
  await page.getByTestId('invite-password').fill(PASS)
  await page.getByTestId('invite-submit').click()
  await expect(page.getByTestId('host-me')).toHaveText(name)
}
const roomOf = async (page: Page) => (await page.locator('.host-bar b').first().textContent())!.trim()

test('accounts: the admin invites a second host, both run a lobby at once, and signing out closes the host screen', async ({ browser }) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'quiz-e2e-'))
  const port = await freePort()
  const site = `http://quiz.localhost:${port}`
  const srv = await startServer({ dataDir, webDir, port, captive: false, publicUrl: site, accounts: true })
  try {
    // nobody is signed in: the host screen asks for a name and a password
    const stranger = await desktop(browser)
    await stranger.goto(`${site}/host`)
    await expect(stranger.getByTestId('signin-name')).toBeVisible()

    // the start-up link creates the admin
    const admin = await desktop(browser)
    await signUp(admin, srv.adminInvite!, 'Olena')
    await shot(admin, 'accounts-admin-lobby')
    const adminRoom = await roomOf(admin)
    expect(adminRoom).toMatch(/^[A-Z]{6}$/)

    // the admin makes an invite; the link is shown once in a prompt
    let link = ''
    admin.once('dialog', async (d) => {
      link = d.defaultValue()
      await d.accept()
    })
    await admin.getByTestId('host-invite').click()
    await expect.poll(() => link).toContain(`${site}/invite/`)

    const ben = await desktop(browser)
    await signUp(ben, link, 'Ben')
    await expect(ben.getByTestId('host-invite')).toHaveCount(0) // not an admin
    const benRoom = await roomOf(ben)
    expect(benRoom).not.toBe(adminRoom)

    // a used invite is dead
    const late = await desktop(browser)
    await late.goto(link)
    await expect(late.getByTestId('invite-dead')).toBeVisible()

    // a phone joins Ben's room and shows up only on Ben's host screen
    const phone = await (await browser.newContext({ ...iPhone, locale: 'en-US' })).newPage()
    await phone.goto(`${site}/play?room=${benRoom}`)
    await phone.getByLabel('Your name').fill('Anna')
    await phone.getByRole('button', { name: 'Join', exact: true }).click()
    await expect(ben.getByText('Anna').first()).toBeVisible()
    await expect(admin.getByText('Anna')).toHaveCount(0)

    // Ben's board, opened from the link on his host screen, shows his join address
    const board = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage()
    await board.goto(`${site}${await ben.locator('.host-bar a').first().getAttribute('href')}`)
    await expect(board.getByText(`${site}/play?room=${benRoom}`)).toBeVisible()

    // a new room code sends the phone away and changes the board link
    ben.once('dialog', (d) => void d.accept())
    await ben.getByTestId('host-new-room').click()
    await expect.poll(() => roomOf(ben)).not.toBe(benRoom)

    // sign out, then back in with the password
    await ben.getByTestId('host-signout').click()
    await expect(ben.getByTestId('signin-name')).toBeVisible()
    await ben.getByTestId('signin-name').fill('ben')
    await ben.getByTestId('signin-password').fill('wrong password')
    await ben.getByTestId('signin-submit').click()
    await expect(ben.getByRole('alert')).toBeVisible()
    await ben.waitForTimeout(5100) // the name is locked for 5 s after a wrong password
    await ben.getByTestId('signin-password').fill(PASS)
    await ben.getByTestId('signin-submit').click()
    await expect(ben.getByTestId('host-me')).toHaveText('Ben')
  } finally {
    await srv.close()
    rmSync(dataDir, { recursive: true, force: true })
  }
})
```

- [ ] **Step 2: Run it**

Run: `npm run build && npm run e2e -- accounts.spec.ts`
Expected: PASS. Likely adjustments, each a fix to the test and not to the product:
- If the phone's join form labels differ from `Your name` and `Join`, copy the selectors `e2e/online.spec.ts` uses.
- If `.host-bar b` now matches the account name first, the room is the first `<b>` in the header: keep `.first()`, or give the room code `data-testid="host-room"` in `HostPage.tsx` and use that in both specs.
- If `.host-bar a` is not the board link, select it by its text `Open board`.

- [ ] **Step 3: Look at it**

Run: `E2E_SHOTS="$TMPDIR/quiz-shots" npm run e2e -- accounts.spec.ts` and open the screenshot ending in `accounts-admin-lobby.png`. The header must fit on one line at 1440 px with the room code, "New room code", the board link, the name, "Invite", "Sign out" and "Start game". If it wraps badly, add to `web/src/app.css`: `.host-me { display: inline-flex; align-items: center; gap: 8px; }`.

- [ ] **Step 4: Run everything**

Run: `npm run typecheck && npx vitest run && npm run e2e`
Expected: 0 failed; 9 browser tests.

---

### Task 10: Service file, README, and the Pi

Steps 1 to 3 are files in the repository. Step 4 onward changes the Pi and its data: do them only after the user says so in chat.

**Files:**
- Modify: `pi/quiz.service`
- Modify: `README.md` (the section "On an always-on machine, for another host")
- Modify: `docs/superpowers/specs/2026-12-11-accounts-catalog-design.md` (Next Steps, item 2)

- [ ] **Step 1: `pi/quiz.service`**

After the `Environment=PUBLIC_URL=...` line:

```
# Accounts: every host signs in and has a library and a room of their own. Remove this line to use one host PIN instead.
Environment=QUIZ_ACCOUNTS=1
```

- [ ] **Step 2: README**

Replace the body of "### On an always-on machine, for another host" (the heading stays) with:

```markdown
Quiz Board can stay running on a small Linux machine (a Raspberry Pi), so that other people host quizzes with only a browser. Each host signs in with a name and a password and gets a library and a room code of their own; several hosts can run a game at the same time. You are the admin and you invite the others.

1. On the machine: unpack Node 22 for its processor from nodejs.org into `~/quiz/node`.
2. On the Mac: `QUIZ_HOST=user@machine pi/deploy.sh` builds the app, copies it to `~/quiz` and installs its packages. Run it again after every update; everything in `~/quiz/data` stays.
3. Fill in `pi/quiz.service` (the user name and the public `https://` address), copy it to `/etc/systemd/system/quiz.service`, then `sudo systemctl enable --now quiz`.
4. Publish port 4000 at that address. With Tailscale Funnel: `sudo tailscale funnel --bg --https=8443 4000`. The name can take some minutes to appear on the internet.
5. Read the start-up message: `sudo journalctl -u quiz -n 20 --no-pager`. The first time it prints a link that creates the admin account. Open it, choose your name and a password.
6. On the host screen press "Invite" and send the link to the person you are inviting. A link works once and for 7 days.

What a host should know:

- The admin of the server can see their quizzes.
- Players need no account: they join with the room code on the board, as always.
- The board address contains the room: open it with "Open board" on the host screen.
- "New room code" in the lobby makes the old code stop working.
- A forgotten password cannot be reset yet: invite the person again under a new name.

Without the `QUIZ_ACCOUNTS=1` line in the service file the server has one host PIN and one library, as described in "Playing online" above; in that case put a host PIN of at least 8 characters in `~/quiz/data/settings.json` as `{"hostPin": "..."}` before the first start.

To take it offline: `sudo tailscale funnel --https=8443 off`.
```

- [ ] **Step 3: Mark the step in the design**

In `docs/superpowers/specs/2026-12-11-accounts-catalog-design.md`, Next Steps, append to item 2: ` Done except the Pi move until the user runs it: see docs/superpowers/plans/2026-12-11-accounts-step2-accounts.md.`

Run: `npm run typecheck && npx vitest run && npm run build && npm run e2e`
Expected: 0 failed.

- [ ] **Step 4: Ask before touching the Pi**

Tell the user what the next steps do: a short outage, a backup, the service switched to accounts, and the existing quiz moved to its author's account. Wait for a clear yes. `HOST` below is the SSH address the user gave for the machine; it is not written in this file.

- [ ] **Step 5: Back up and deploy**

```bash
ssh "$HOST" 'cd ~/quiz && cp -a data "data.before-accounts-$(date +%F)" && ls -d data.before-accounts-*'
QUIZ_HOST="$HOST" pi/deploy.sh
```

Expected: the backup folder is listed; the deploy ends without an error. The service still runs in the old mode.

- [ ] **Step 6: Switch the service to accounts**

```bash
ssh "$HOST" 'sudo sed -i "/^Environment=PUBLIC_URL=/a Environment=QUIZ_ACCOUNTS=1" /etc/systemd/system/quiz.service && sudo systemctl daemon-reload && sudo systemctl restart quiz && sleep 2 && systemctl is-active quiz && sudo journalctl -u quiz -n 8 --no-pager'
```

Expected: `active`, and the log shows "Quiz Board is running with accounts" and the admin link. Give the user that link in chat. The user opens it and chooses a name and a password themselves; never type or see the password.

- [ ] **Step 7: The user invites the author of the existing quiz**

The user presses "Invite" and sends the link. Continue when the user says that person has signed up, and under which name.

- [ ] **Step 8: Move the existing quiz into that account**

`NAME` is the name the user gave. The legacy library has one game, `sample`, which is the quiz to keep; the new account has its own untouched `sample`.

```bash
ssh "$HOST" 'cd ~/quiz/data && python3 - "NAME" <<"PY"
import json, sys
users = json.load(open("accounts.json"))["users"]
match = [u["id"] for u in users if u["name"].lower() == sys.argv[1].lower()]
assert len(match) == 1, match
print(match[0])
PY'
```

Expected: one user id. Then, with that id as `ID`:

```bash
ssh "$HOST" 'set -e; cd ~/quiz/data; sudo systemctl stop quiz; test -f games/sample/game.json; mkdir -p legacy; mv "users/ID/games/sample" "legacy/sample-of-new-account"; mv games/sample "users/ID/games/sample"; mv settings.json legacy/ 2>/dev/null || true; mv backups legacy/ 2>/dev/null || true; rmdir games; sudo systemctl start quiz; sleep 2; systemctl is-active quiz; sudo journalctl -u quiz -n 5 --no-pager'
```

Expected: `active`, no "could not open the library" line in the log.

- [ ] **Step 9: Check from outside**

Through the public address: `/host` shows the sign-in form; `/api/games` answers 401. Ask the user to confirm that the author sees the quiz in their library and that the user's own account shows the sample quiz. Report what was checked and what was not. The backup from Step 5 stays on the Pi until the user says to remove it.
