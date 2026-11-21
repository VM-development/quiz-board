import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { Game, GameSummary } from '@quiz/shared'
import { apiAuth } from './api'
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
    expect(apiAuth('127.0.0.1', undefined, undefined, 0, 0, 1000)).toEqual({ error: null, lockUntil: 0 })
    expect(apiAuth('::ffff:127.0.0.1', undefined, '1234', 0, 0, 1000).error).toBeNull()
    expect(apiAuth('192.168.1.5', undefined, undefined, 0, 0, 1000).error).toBe('local-only')
    expect(apiAuth('192.168.1.5', undefined, '1234', 0, 0, 1000).error).toBe('pin-required')
    const wrong = apiAuth('192.168.1.5', '0000', '1234', 10, 0, 1000)
    expect(wrong).toEqual({ error: 'bad-pin', lockUntil: 1010 })
    expect(apiAuth('192.168.1.5', '1234', '1234', 500, wrong.lockUntil, 1000).error).toBe('bad-pin') // locked out
    expect(apiAuth('192.168.1.5', '1234', '1234', 1010, wrong.lockUntil, 1000)).toEqual({ error: null, lockUntil: 1010 })
  })
})

describe('API', () => {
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
    expect(((await (await call('GET', `/api/games/${dup}`)).json()) as Game).title).toBe('Sample Quiz (copy)')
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
    expect(r.headers.get('content-disposition')).toBe('attachment; filename="Sample Quiz.quizboard.zip"')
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
