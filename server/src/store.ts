import { createHash } from 'node:crypto'
import { closeSync, cpSync, existsSync, unlinkSync, fsyncSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import {
  AppSettingsSchema,
  EventSchema,
  gameProblems,
  GameSchema,
  newId,
  roomCode,
  sampleGame,
  type AppSettings,
  type Event,
  type EventPayload,
  type Game,
  type GameSummary,
  type Id,
} from '@quiz/shared'

export const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/
export const SAFE_FILE = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,127}$/
/** A game's revision: changes whenever its content does. The one formula for the hub's runtime and the API. */
export const gameRev = (game: Game): string => createHash('sha256').update(JSON.stringify(game)).digest('hex').slice(0, 12)

const SessionFileSchema = z.object({ gameId: z.string(), roomCode: z.string().regex(/^[A-Z]{4,6}$/), createdAt: z.number() })
export type SessionFile = z.infer<typeof SessionFileSchema>

/** Write to a temp file, fsync, then rename over the target, so a crash never leaves a half-written file. */
export function atomicWrite(path: string, data: string | Buffer): void {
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

// ponytail: synchronous fs on purpose; events arrive at human speed and must hit disk before the broadcast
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

  /** Every game that loads, for the library; a corrupt game.json is left out. */
  summaries(activeId: Id): GameSummary[] {
    return this.listGames().flatMap((id) => {
      try {
        const g = this.loadGame(id)
        const clues = g.rounds.reduce((n, r) => n + r.categories.reduce((m, c) => m + c.clues.length, 0), 0)
        return [{ id, title: g.title, rounds: g.rounds.length, clues, problems: gameProblems(g).length, hasFinal: !!g.final, active: id === activeId }]
      } catch (e) {
        console.warn(`[store] skipped game ${id}: ${(e as Error).message}`)
        return []
      }
    })
  }

  /** A copy of the game and its images under a new id (no session). */
  duplicateGame(from: Id, title?: string): Id {
    const g = this.loadGame(from)
    const id = newId()
    this.saveGame({ ...g, id, title: title ?? `${g.title} (copy)` })
    cpSync(join(this.gameDir(from), 'images'), join(this.gameDir(id), 'images'), { recursive: true })
    return id
  }

  /** Move the game's folder to `trash/<id>-<ts>/`. */
  trashGame(id: Id): void {
    mkdirSync(join(this.dir, 'trash'), { recursive: true })
    renameSync(this.gameDir(id), join(this.dir, 'trash', `${id}-${Date.now()}`))
  }

  readImage(gameId: Id, name: string): Uint8Array {
    return readFileSync(this.imagePath(gameId, name))
  }

  imageExists(gameId: Id, name: string): boolean {
    return existsSync(this.imagePath(gameId, name))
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
    if (!existsSync(ep) && existsSync(`${ep}.next`)) renameSync(`${ep}.next`, ep) // a startSession that crashed mid-swap
    const raw = existsSync(ep) ? readFileSync(ep, 'utf8') : ''
    const partial = raw !== '' && !raw.endsWith('\n')
    const lines = raw.split('\n').filter((l) => l.trim() !== '')
    const events: Event[] = []
    let kept = lines
    for (const [i, line] of lines.entries()) {
      try {
        events.push(EventSchema.parse(JSON.parse(line)))
      } catch (err) {
        if (!(partial && i === lines.length - 1)) throw new Error(`events.jsonl line ${i + 1} is corrupt: ${(err as Error).message}`)
        console.warn(`[store] dropped a half-written last event in ${ep}`)
        kept = lines.slice(0, -1)
      }
    }
    if (partial) atomicWrite(ep, kept.map((l) => `${l}\n`).join(''))
    return { session, events }
  }

  createSession(gameId: Id, code: string = roomCode()): { session: SessionFile; events: Event[] } {
    if (existsSync(join(this.sessionDir(gameId), 'session.json'))) throw new Error(`session already exists for ${gameId}`)
    return this.startSession(gameId, code, [])
  }

  /** Archive any existing session.json/events.jsonl (events-<ts>.jsonl) and start a new session with the given room code and seed events. */
  startSession(gameId: Id, code: string, seed: EventPayload[]): { session: SessionFile; events: Event[] } {
    const d = this.sessionDir(gameId)
    mkdirSync(d, { recursive: true })
    const log = join(d, 'events.jsonl')
    const t = Date.now()
    const events = seed.map((p, i) => EventSchema.parse({ ...p, seq: i + 1, t, by: 'server' }))
    const session: SessionFile = { gameId, roomCode: code, createdAt: t }
    // Crash-safe order: seed -> events.jsonl.next, old log -> archive, .next -> log. loadSession finishes a half-done swap.
    atomicWrite(`${log}.next`, events.map((e) => `${JSON.stringify(e)}\n`).join(''))
    if (existsSync(log) && statSync(log).size > 0) {
      let ts = Date.now()
      while (existsSync(join(d, `events-${ts}.jsonl`))) ts++
      renameSync(log, join(d, `events-${ts}.jsonl`)) // never truncate an old log
    }
    renameSync(`${log}.next`, log)
    atomicWrite(join(d, 'session.json'), JSON.stringify(session, null, 2))
    return { session, events }
  }

  /** Give the session another room code; its events and players stay. */
  setRoomCode(gameId: Id, code: string): SessionFile {
    const p = join(this.sessionDir(gameId), 'session.json')
    const session = SessionFileSchema.parse({ ...JSON.parse(readFileSync(p, 'utf8')), roomCode: code })
    atomicWrite(p, JSON.stringify(session, null, 2))
    return session
  }

  appendEvent(gameId: Id, e: Event): void {
    EventSchema.parse(e)
    const fd = openSync(join(this.sessionDir(gameId), 'events.jsonl'), 'a')
    try {
      writeFileSync(fd, `${JSON.stringify(e)}\n`)
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
  }
}
