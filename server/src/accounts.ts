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
export type AccountError = 'invite' | 'bad-name' | 'name-taken' | 'short-password' | 'bad-login' | 'locked-login' | 'busy'
/** Password hashes in flight at once. Each takes a worker thread and about 16 MB, and the same threads serve page and picture files. */
const MAX_HASHING = 4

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
  private hashing = 0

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
    if (this.hashing >= MAX_HASHING) return 'busy'
    this.hashing++
    const passHash = await hashPassword(password).finally(() => void this.hashing--)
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
    if (this.hashing >= MAX_HASHING) return 'busy' // a flood of sign-ins must not starve everything else
    // locked before the hash, not after it: a burst of parallel guesses for one name counts as one try
    if (this.lockedUntil.size > 1000) for (const [k, until] of this.lockedUntil) if (until <= t) this.lockedUntil.delete(k)
    this.lockedUntil.set(key, t + LOGIN_LOCK_MS)
    const user = this.byName(name)
    this.hashing++
    let ok = false
    try {
      // an unknown name costs the same hash, so the answer time does not tell which names exist
      ok = user ? await checkPassword(password, user.passHash) : (await hashPassword(password), false)
    } finally {
      this.hashing--
    }
    if (user && ok && !user.disabled) {
      this.lockedUntil.delete(key)
      return { user, session: this.startSession(user.id) }
    }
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
