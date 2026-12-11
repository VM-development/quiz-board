import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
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

  it('survives a broken frame on a socket it has just refused', async () => {
    const s = await boot()
    await new Promise<void>((resolve, reject) => {
      const sock = connect(s.port, '127.0.0.1', () => {
        sock.write('GET /ws HTTP/1.1\r\nHost: 127.0.0.1\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n')
        sock.write(Buffer.from([0x81, 0x01, 0x41])) // an unmasked frame: a protocol error for the server
      })
      sock.on('error', reject)
      sock.on('close', () => resolve())
      setTimeout(() => (sock.destroy(), resolve()), 500)
    })
    expect((await call(s, 'GET', '/api/auth/me')).status).toBe(401) // still answering
  })

  it('gives a library that arrives with a short room code a 6-letter one', async () => {
    const s = await boot()
    const { ben } = await two(s)
    await s.close()
    const file = join(dir, 'users', ben.me.id, 'games', 'sample', 'session', 'session.json')
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), roomCode: 'ABCD' }))
    const t = await start()
    expect(hubOf(t, ben).session.roomCode).toMatch(/^[A-Z]{6}$/)
  })

  it('refuses to start without a public address, or with a plain-http one that is not local', async () => {
    dir = mkdtempSync(join(tmpdir(), 'quiz-acc-'))
    await expect(startServer({ dataDir: dir, webDir, port: 0, accounts: true })).rejects.toThrow(/PUBLIC_URL/)
    await expect(startServer({ dataDir: dir, webDir, port: 0, publicUrl: 'http://quiz.example.com', accounts: true })).rejects.toThrow(/https/)
  })
})
