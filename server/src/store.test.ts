import { mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_APP_SETTINGS, roomCode, type Event } from '@quiz/shared'
import { Store } from './store'

let dir: string
let store: Store
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'quiz-store-'))
  store = new Store(dir)
})
afterEach(() => {
  store.close()
  rmSync(dir, { recursive: true, force: true })
})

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
    expect(store.loadGame('sample').title).toBe('Пробна вікторина')
    expect(readFileSync(store.imagePath('sample', 'planet.svg'), 'utf8')).toMatch(/^<svg /)
    const g = store.loadGame('sample')
    store.saveGame({ ...g, title: 'Edited' })
    store.ensureSample()
    expect(store.loadGame('sample').title).toBe('Edited')
  })

  it('starts a session under the room code it is given, 4 to 6 letters', () => {
    store.ensureSample()
    const code = roomCode(6)
    expect(code).toMatch(/^[A-Z]{6}$/)
    expect(store.createSession('sample', code).session.roomCode).toBe(code)
    expect(store.loadSession('sample')!.session.roomCode).toBe(code)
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

  it('repairs a valid last line that lacks a trailing newline', () => {
    store.ensureSample()
    store.createSession('sample')
    const path = join(dir, 'games', 'sample', 'session', 'events.jsonl')
    writeFileSync(path, `${JSON.stringify(ev(1))}\n${JSON.stringify(ev(2))}`)
    expect(store.loadSession('sample')!.events).toEqual([ev(1), ev(2)])
    expect(readFileSync(path, 'utf8').endsWith('\n')).toBe(true)
    store.appendEvent('sample', ev(3))
    expect(store.loadSession('sample')!.events).toEqual([ev(1), ev(2), ev(3)])
  })

  it('refuses a newline-terminated invalid last line', () => {
    store.ensureSample()
    store.createSession('sample')
    const path = join(dir, 'games', 'sample', 'session', 'events.jsonl')
    writeFileSync(path, `${JSON.stringify(ev(1))}\nnot json\n`)
    expect(() => store.loadSession('sample')).toThrow(/line 2/)
  })

  it('rejects an invalid event without touching the log', () => {
    store.ensureSample()
    store.createSession('sample')
    store.appendEvent('sample', ev(1))
    const path = join(dir, 'games', 'sample', 'session', 'events.jsonl')
    const before = readFileSync(path, 'utf8')
    expect(() => store.appendEvent('sample', { seq: 0 } as never)).toThrow()
    expect(readFileSync(path, 'utf8')).toBe(before)
  })

  it('refuses to create a session twice', () => {
    store.ensureSample()
    store.createSession('sample')
    expect(() => store.createSession('sample')).toThrow(/already exists/)
  })

  it('rejects unsafe game ids and image names', () => {
    expect(() => store.loadGame('../etc')).toThrow(/unsafe/)
    expect(() => store.imagePath('sample', '../game.json')).toThrow(/unsafe/)
    expect(() => store.imagePath('sample', '.hidden')).toThrow(/unsafe/)
  })

  it('keeps an existing non-empty events log instead of truncating it', () => {
    store.ensureSample()
    const d = join(dir, 'games', 'sample', 'session')
    mkdirSync(d, { recursive: true })
    writeFileSync(join(d, 'events.jsonl'), `${JSON.stringify(ev(1))}\n`)
    store.createSession('sample')
    const kept = readdirSync(d).filter((f) => /^events-\d+\.jsonl$/.test(f))
    expect(kept).toHaveLength(1)
    expect(readFileSync(join(d, kept[0]!), 'utf8')).toBe(`${JSON.stringify(ev(1))}\n`)
    expect(readFileSync(join(d, 'events.jsonl'), 'utf8')).toBe('')
  })

  it('locks the data dir: a second Store throws until the first closes', () => {
    expect(() => new Store(dir)).toThrow(/already using/)
    store.close()
    const again = new Store(dir)
    again.close()
    store = new Store(dir) // afterEach closes it
  })

  it('loadSession finishes a startSession that crashed between the archive and the swap', () => {
    store.ensureSample()
    store.createSession('sample')
    const d = join(dir, 'games', 'sample', 'session')
    renameSync(join(d, 'events.jsonl'), join(d, 'events-1.jsonl'))
    writeFileSync(join(d, 'events.jsonl.next'), `${JSON.stringify(ev(1))}\n`)
    expect(store.loadSession('sample')!.events).toEqual([ev(1)])
    expect(readdirSync(d)).not.toContain('events.jsonl.next')
  })

  it('startSession archives the old log and writes the seed', () => {
    store.ensureSample()
    store.createSession('sample')
    store.appendEvent('sample', ev(1))
    const seed = [{ type: 'teamCreate', team: { id: 't1', name: 'Red', color: '#f00' } }] as const
    const out = store.startSession('sample', 'ABCD', [...seed])
    expect(out.session).toMatchObject({ gameId: 'sample', roomCode: 'ABCD' })
    expect(out.events).toMatchObject([{ seq: 1, by: 'server', ...seed[0] }])
    expect(store.loadSession('sample')).toEqual(out)
    const d = join(dir, 'games', 'sample', 'session')
    const kept = readdirSync(d).filter((f) => /^events-\d+\.jsonl$/.test(f))
    expect(kept).toHaveLength(1)
    expect(readFileSync(join(d, kept[0]!), 'utf8')).toBe(`${JSON.stringify(ev(1))}\n`)
    store.startSession('sample', 'ABCD', []) // same millisecond: a second archive, not an overwrite
    expect(readdirSync(d).filter((f) => /^events-\d+\.jsonl$/.test(f))).toHaveLength(2)
  })

  it('duplicates a game with its images under a new id, and trashes it', () => {
    store.ensureSample()
    const id = store.duplicateGame('sample')
    expect(id).not.toBe('sample')
    const copy = store.loadGame(id)
    expect(copy.title).toBe('Пробна вікторина (copy)')
    expect({ ...copy, id: 'sample', title: 'Пробна вікторина' }).toEqual(store.loadGame('sample'))
    expect(store.readImage(id, 'planet.svg')).toEqual(store.readImage('sample', 'planet.svg'))
    expect(store.loadGame(store.duplicateGame('sample', 'Named')).title).toBe('Named')

    store.trashGame(id)
    expect(store.listGames()).not.toContain(id)
    const trashed = readdirSync(join(dir, 'trash'))
    expect(trashed.filter((f) => f.startsWith(`${id}-`))).toHaveLength(1)
  })

  it('summarises the library', () => {
    store.ensureSample()
    const [s] = store.summaries('sample')
    expect(s).toEqual({ id: 'sample', title: 'Пробна вікторина', rounds: 1, clues: 25, problems: 0, hasFinal: true, active: true })
    expect(store.summaries('other')[0]!.active).toBe(false)
  })

  it('takes over a lock left by a dead process', () => {
    store.close()
    writeFileSync(join(dir, '.lock'), '999999')
    store = new Store(dir)
    expect(readFileSync(join(dir, '.lock'), 'utf8')).toBe(String(process.pid))
  })
})
