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

  it('counts simultaneous wrong passwords for one name as one try', async () => {
    await made('Anna')
    const tries = await Promise.all(['a', 'b', 'c', 'd', 'e'].map((p) => acc.login('Anna', p)))
    expect(tries.filter((r) => r === 'bad-login')).toHaveLength(1)
    expect(tries.filter((r) => r === 'locked-login')).toHaveLength(4)
  })

  it('answers busy when too many passwords are being checked at once', async () => {
    const names = Array.from({ length: 10 }, (_, i) => `nobody${i}`)
    const tries = await Promise.all(names.map((n) => acc.login(n, 'x')))
    expect(tries.filter((r) => r === 'bad-login')).toHaveLength(4)
    expect(tries.filter((r) => r === 'busy')).toHaveLength(6)
    expect(await acc.login('nobody99', 'x')).toBe('bad-login') // free again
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
