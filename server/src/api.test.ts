import { createHash } from 'node:crypto'
import { rmSync } from 'node:fs'
import { request } from 'node:http'
import { Readable } from 'node:stream'
import { describe, expect, it } from 'vitest'
import type { Game, GameSummary } from '@quiz/shared'
import { apiAuth, createApiHandler } from './api'
import { useServer } from './testServer'

const { boot } = useServer()

async function client() {
  const s = await boot()
  const base = `http://127.0.0.1:${s.port}`
  const call = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
    fetch(base + path, {
      method,
      headers: body === undefined || body instanceof Uint8Array ? headers : { 'Content-Type': 'application/json', ...headers },
      body: body === undefined ? undefined : body instanceof Uint8Array ? body : JSON.stringify(body),
    })
  return { s, base, call }
}

describe('apiAuth', () => {
  it('lets loopback in and asks other devices for the host PIN, with a lockout', () => {
    expect(apiAuth(true, undefined, undefined, 0, 0, 1000)).toEqual({ error: null, lockUntil: 0 })
    expect(apiAuth(true, undefined, '1234', 0, 0, 1000).error).toBeNull()
    expect(apiAuth(false, undefined, undefined, 0, 0, 1000).error).toBe('local-only')
    expect(apiAuth(false, undefined, '1234', 0, 0, 1000).error).toBe('pin-required')
    const wrong = apiAuth(false, '0000', '1234', 10, 0, 1000)
    expect(wrong).toEqual({ error: 'bad-pin', lockUntil: 1010 })
    expect(apiAuth(false, '1234', '1234', 500, wrong.lockUntil, 1000).error).toBe('bad-pin') // locked out
    expect(apiAuth(false, '1234', '1234', 1010, wrong.lockUntil, 1000)).toEqual({ error: null, lockUntil: 1010 })
  })
})

/** Runs the handler with a request from another device; resolves with the status and JSON body. */
function remote(handler: ReturnType<typeof createApiHandler>, headers: Record<string, string> = {}) {
  const req = Object.assign(Readable.from([]), { socket: { remoteAddress: '192.168.1.5' }, headers: { host: '192.168.1.9:3000', ...headers }, method: 'GET', url: '/api/games' })
  return new Promise<{ status: number; body: unknown; headers: Record<string, string> }>((resolve) => {
    let status = 0
    let hdrs: Record<string, string> = {}
    const res = {
      headersSent: false,
      writeHead: (c: number, h: Record<string, string>) => ((status = c), (hdrs = h)),
      end: (b: string, cb?: () => void) => (resolve({ status, body: JSON.parse(b), headers: hdrs }), cb?.()),
    }
    handler(req as never, res as never)
  })
}

describe('API from another device', () => {
  it('refuses without a PIN set, asks for the PIN, and locks out a wrong one', async () => {
    const s = await boot()
    const handler = createApiHandler(() => ({ store: s.store, hub: s.hub }))
    let r = await remote(handler)
    expect([r.status, r.body]).toEqual([403, { error: 'local-only' }])
    expect(r.headers.Connection).toBe('close')

    s.hub.settings.hostPin = '1234'
    r = await remote(handler)
    expect([r.status, r.body]).toEqual([401, { error: 'pin-required' }])
    expect(s.hub.pinLockUntil).toBe(0)
    r = await remote(handler, { 'x-host-pin': '0000' })
    expect([r.status, r.body]).toEqual([401, { error: 'bad-pin' }])
    expect(s.hub.pinLockUntil).toBeGreaterThan(Date.now())
    r = await remote(handler, { 'x-host-pin': '1234' }) // locked out
    expect(r.status).toBe(401)
  })
})

describe('API', () => {
  it('refuses a GET with a foreign Host (DNS rebinding)', async () => {
    const { s, call } = await client()
    const status = await new Promise<number>((resolve, reject) =>
      request({ host: '127.0.0.1', port: s.port, path: '/api/games', headers: { Host: `evil.example:${s.port}` } }, (res) => (res.resume(), resolve(res.statusCode!))).on('error', reject).end(),
    )
    expect(status).toBe(403)
  })

  it('rejects a PUT that references an unsafe image name', async () => {
    const { call } = await client()
    const game = (await (await call('GET', '/api/games/sample')).json()) as Game
    const bad = { ...game, final: { ...game.final!, question: { text: 'q', image: 'images/a b.svg' } } }
    const r = await call('PUT', '/api/games/sample', bad)
    expect(r.status).toBe(400)
    expect(await r.json()).toMatchObject({ error: 'invalid', issues: [expect.stringContaining('a b.svg')] })
  })

  it('rejects a PUT whose image is not under images/', async () => {
    const { call } = await client()
    const game = (await (await call('GET', '/api/games/sample')).json()) as Game
    const bad = { ...game, final: { ...game.final!, question: { text: 'q', image: 'https://evil.example/x.png' } } }
    const r = await call('PUT', '/api/games/sample', bad)
    expect(r.status).toBe(400)
    expect(await r.json()).toMatchObject({ error: 'invalid', issues: [expect.stringContaining('evil.example')] })
  })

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

  it('exports a title with a lone surrogate, and answers 409 for a legacy unsafe image name', async () => {
    const { s, call } = await client()
    const game = s.store.loadGame('sample')
    s.store.saveGame({ ...game, title: 'Bad \ud800 title' })
    const r = await call('GET', '/api/games/sample/export')
    expect(r.status).toBe(200)
    expect(r.headers.get('content-disposition')).not.toContain('filename*')
    s.store.saveGame({ ...game, final: { ...game.final!, question: { text: 'q', image: 'images/a b.svg' } } })
    const r2 = await call('GET', '/api/games/sample/export')
    expect(r2.status).toBe(409)
    expect(await r2.json()).toEqual({ error: 'missing-image', issues: ['images/a b.svg'] })
  })

  it('refuses to export a game whose image is missing on disk', async () => {
    const { s, call } = await client()
    rmSync(s.store.imagePath('sample', 'planet.svg'))
    const r = await call('GET', '/api/games/sample/export')
    expect(r.status).toBe(409)
    expect(await r.json()).toEqual({ error: 'missing-image', issues: ['images/planet.svg'] })
  })

  it('lists, creates, gets, puts and deletes games', async () => {
    const { call } = await client()
    let r = await call('GET', '/api/games')
    expect(r.status).toBe(200)
    const list = (await r.json()) as { games: GameSummary[]; activeId: string }
    expect(list.activeId).toBe('sample')
    expect(list.games).toMatchObject([{ id: 'sample', active: true, hasFinal: true }])

    r = await call('POST', '/api/games', { title: 'Blank' })
    const { id } = (await r.json()) as { id: string }
    const blank = (await (await call('GET', `/api/games/${id}`)).json()) as Game
    expect(blank).toMatchObject({ id, title: 'Blank', version: 1 })
    expect(blank.rounds[0]!.categories).toHaveLength(5)

    r = await call('POST', '/api/games', { from: 'sample' })
    const dup = ((await r.json()) as { id: string }).id
    expect(((await (await call('GET', `/api/games/${dup}`)).json()) as Game).title).toBe('Пробна вікторина (copy)')
    expect((await call('GET', `/games/${dup}/images/planet.svg`)).status).toBe(200)

    expect((await call('PUT', `/api/games/${id}`, { ...blank, title: 'Edited' })).status).toBe(200)
    expect(((await (await call('GET', `/api/games/${id}`)).json()) as Game).title).toBe('Edited')
    r = await call('PUT', `/api/games/${id}`, { ...blank, version: 2 })
    expect(r.status).toBe(400)
    expect(await r.json()).toMatchObject({ error: 'invalid', issues: [expect.stringContaining('version')] })
    expect((await call('PUT', `/api/games/${id}`, { ...blank, id: dup })).status).toBe(400)
    expect((await call('PUT', `/api/games/${id}`, '{nope')).status).toBe(400)

    expect((await call('DELETE', `/api/games/${dup}`)).status).toBe(200)
    expect((await call('GET', `/api/games/${dup}`)).status).toBe(404)
    r = await call('DELETE', '/api/games/sample')
    expect(r.status).toBe(409)
    expect(await r.json()).toEqual({ error: 'active' })
    expect((await call('GET', '/api/nope')).status).toBe(404)
  })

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

  it('refuses a save based on an older copy, and hands out the revision to base the next save on', async () => {
    const { call } = await client()
    const first = await call('GET', '/api/games/sample')
    const rev0 = first.headers.get('X-Rev')!
    const game = (await first.json()) as Game
    const ok = await call('PUT', '/api/games/sample', { ...game, title: 'One' }, { 'X-Base': rev0 })
    const rev1 = ((await ok.json()) as { rev: string }).rev
    expect(rev1).not.toBe(rev0)
    const stale = await call('PUT', '/api/games/sample', { ...game, title: 'Old page' }, { 'X-Base': rev0 })
    expect(stale.status).toBe(409)
    expect(await stale.json()).toEqual({ error: 'stale' })
    expect((await call('GET', '/api/games/sample')).headers.get('X-Rev')).toBe(rev1)
    expect((await call('PUT', '/api/games/sample', { ...game, title: 'Two' }, { 'X-Base': rev1 })).status).toBe(200)
  })

  it('locks the active game once it has started', async () => {
    const { s, call } = await client()
    const game = (await (await call('GET', '/api/games/sample')).json()) as Game
    expect(s.hub.append('host', { type: 'gameStart' })).toBeNull()
    const r = await call('PUT', '/api/games/sample', { ...game, title: 'Edited' })
    expect(r.status).toBe(409)
    expect(await r.json()).toEqual({ error: 'locked' })
  })

  it('stores uploaded images by hash and serves them back', async () => {
    const { call } = await client()
    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])
    let r = await call('POST', '/api/games/sample/images', bytes, { 'Content-Type': 'image/png' })
    expect(r.status).toBe(200)
    const { path } = (await r.json()) as { path: string }
    expect(path).toBe(`images/${createHash('sha256').update(bytes).digest('hex').slice(0, 12)}.png`)
    r = await call('GET', `/games/sample/${path}`)
    expect(new Uint8Array(await r.arrayBuffer())).toEqual(bytes)

    r = await call('POST', '/api/games/sample/images', bytes, { 'Content-Type': 'text/html' })
    expect(r.status).toBe(415)
    expect(await r.json()).toEqual({ error: 'type' })
    r = await call('POST', '/api/games/sample/images', new Uint8Array(10 * 1024 * 1024 + 1), { 'Content-Type': 'image/webp' })
    expect(r.status).toBe(413)
    expect(await r.json()).toEqual({ error: 'too-large' })
  })

  it('exports and imports a game over HTTP', async () => {
    const { call } = await client()
    let r = await call('GET', '/api/games/sample/export')
    expect(r.headers.get('content-type')).toBe('application/zip')
    expect(r.headers.get('content-disposition')).toBe(`attachment; filename="quiz.quizboard.zip"; filename*=UTF-8''${encodeURIComponent('Пробна вікторина')}.quizboard.zip`) // ASCII fallback, real name in filename*
    const zip = new Uint8Array(await r.arrayBuffer())

    r = await call('POST', '/api/import', zip)
    expect(r.status).toBe(200)
    const { id } = (await r.json()) as { id: string }
    expect(id).not.toBe('sample') // taken
    const copy = (await (await call('GET', `/api/games/${id}`)).json()) as Game
    const orig = (await (await call('GET', '/api/games/sample')).json()) as Game
    expect({ ...copy, id: 'sample' }).toEqual(orig)
    const img = async (g: string) => new Uint8Array(await (await call('GET', `/games/${g}/images/planet.svg`)).arrayBuffer())
    expect(await img(id)).toEqual(await img('sample'))

    r = await call('POST', '/api/import', new Uint8Array([1, 2, 3]))
    expect(r.status).toBe(400)
    expect(await r.json()).toMatchObject({ error: 'invalid', issues: [expect.any(String)] })
  })

  it('opens another game and resets the session', async () => {
    const { s, call } = await client()
    const { id } = (await (await call('POST', '/api/games', {})).json()) as { id: string }
    expect(s.hub.append('host', { type: 'gameStart' })).toBeNull()
    let r = await call('POST', `/api/games/${id}/open`)
    expect(r.status).toBe(409)
    expect(await r.json()).toEqual({ error: 'phase' })

    expect((await call('POST', '/api/session/reset')).status).toBe(200)
    expect(s.hub.state.phase).toBe('lobby')
    expect((await call('POST', `/api/games/${id}/open`)).status).toBe(200)
    expect(((await (await call('GET', '/api/games')).json()) as { activeId: string }).activeId).toBe(id)
    expect((await call('POST', '/api/games/missing/open')).status).toBe(404)
  })

  it('refuses a non-GET request from another origin', async () => {
    const { call } = await client()
    const r = await call('POST', '/api/games', {}, { Origin: 'http://evil.example' })
    expect(r.status).toBe(403)
    expect((await call('GET', '/api/games', undefined, { Origin: 'http://evil.example' })).status).toBe(200)
  })
})
