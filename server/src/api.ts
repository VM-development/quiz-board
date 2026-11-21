import { createHash } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { z } from 'zod'
import { DEFAULT_SETTINGS, GameSchema, newId, type Clue, type Game } from '@quiz/shared'
import { pinCheck, type HostAccess, type Hub } from './hub'
import { isLoopback } from './lan'
import { allowedUpgrade } from './origin'
import type { Store } from './store'
import { exportZip, importZip, ZipError } from './zip'

const MB = 1024 * 1024
const JSON_LIMIT = 2 * MB
const IMAGE_LIMIT = 10 * MB
const ZIP_LIMIT = 100 * MB
const IMAGE_EXT: Record<string, string> = { 'image/webp': 'webp', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/svg+xml': 'svg' }

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly error: string,
    readonly issues?: string[],
  ) {
    super(error)
  }
}

/** Loopback, or a host PIN that passes `pinCheck` (with its lockout). `error` is null when allowed. */
export function apiAuth(
  remoteAddress: string | undefined,
  pin: string | undefined,
  hostPin: string | undefined,
  now: number,
  lockUntil: number,
  delayMs: number,
): { error: Exclude<HostAccess, 'ok'> | null; lockUntil: number } {
  const r = pinCheck(now, lockUntil, isLoopback(remoteAddress), pin, hostPin, delayMs)
  return { error: r.access === 'ok' ? null : r.access, lockUntil: r.lockUntil }
}

/** Reads the whole body; past `limit` the rest is drained and discarded, then 413. */
function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (c: Buffer) => {
      size += c.length
      if (size <= limit) chunks.push(c)
    })
    req.on('end', () => (size > limit ? reject(new HttpError(413, 'too-large')) : resolve(Buffer.concat(chunks))))
    req.on('error', reject)
  })
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const buf = await readBody(req, JSON_LIMIT)
  try {
    return JSON.parse(buf.toString('utf8'))
  } catch {
    throw new HttpError(400, 'invalid', ['The body is not valid JSON'])
  }
}

const issuesOf = (e: z.ZodError) => e.issues.map((i) => `${i.path.join('.') || '(body)'}: ${i.message}`)

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(body))
}

// ponytail: same shape as Task 1's blankGame (shared/src/edit.ts); switch to it once both land
function blankGame(title: string): Game {
  const clue = (value: number): Clue => ({ id: newId(), value, kind: 'open', question: { text: '' }, answer: { text: '' } })
  const categories = Array.from({ length: 5 }, (_, c) => ({ id: newId(), name: `Category ${c + 1}`, clues: [100, 200, 300, 400, 500].map(clue) }))
  return { id: newId(), version: 1, title, rounds: [{ id: newId(), name: 'Round 1', categories }], settings: { ...DEFAULT_SETTINGS } }
}

const CreateSchema = z.object({ title: z.string().max(200).optional(), from: z.string().optional() })

/** Answers `/api/*` (spec §11, API contract) and returns true; returns false for any other path. */
export function createApiHandler(store: Store, hub: Hub) {
  const exists = (id: string) => store.listGames().includes(id)
  const need = (id: string) => {
    if (!exists(id)) throw new HttpError(404, 'not-found')
  }

  async function route(req: IncomingMessage, res: ServerResponse, parts: string[]): Promise<void> {
    const pin = req.headers['x-host-pin']
    const auth = apiAuth(req.socket.remoteAddress, typeof pin === 'string' ? pin : undefined, hub.settings.hostPin, Date.now(), hub.pinLockUntil, hub.pinDelayMs)
    hub.pinLockUntil = auth.lockUntil
    if (auth.error) throw new HttpError(auth.error === 'local-only' ? 403 : 401, auth.error)
    const method = req.method === 'HEAD' ? 'GET' : req.method
    if (method !== 'GET' && !allowedUpgrade(req.headers.host, req.headers.origin)) throw new HttpError(403, 'origin')

    const id = parts[1]!
    /** Method and path match; `*` matches any one segment. */
    const at = (m: string, ...p: string[]) => method === m && parts.length === p.length && p.every((x, i) => x === '*' || x === parts[i])

    if (at('GET', 'games')) return send(res, 200, { games: store.summaries(hub.activeId()), activeId: hub.activeId() })
    if (at('POST', 'games')) {
      const body = CreateSchema.safeParse(await readJson(req))
      if (!body.success) throw new HttpError(400, 'invalid', issuesOf(body.error))
      const { title, from } = body.data
      if (from !== undefined) {
        need(from)
        return send(res, 200, { id: store.duplicateGame(from, title) })
      }
      const game = blankGame(title ?? 'Untitled quiz')
      store.saveGame(game)
      return send(res, 200, { id: game.id })
    }
    if (at('GET', 'games', '*')) {
      need(id)
      return send(res, 200, store.loadGame(id))
    }
    if (at('PUT', 'games', '*')) {
      need(id)
      const parsed = GameSchema.safeParse(await readJson(req))
      if (!parsed.success) throw new HttpError(400, 'invalid', issuesOf(parsed.error))
      if (parsed.data.id !== id) throw new HttpError(400, 'invalid', ['id: must match the URL'])
      if (hub.setGame(parsed.data)) throw new HttpError(409, 'locked')
      return send(res, 200, { ok: true })
    }
    if (at('DELETE', 'games', '*')) {
      need(id)
      if (id === hub.activeId()) throw new HttpError(409, 'active')
      store.trashGame(id)
      return send(res, 200, { ok: true })
    }
    if (at('POST', 'games', '*', 'images')) {
      const ext = IMAGE_EXT[(req.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase()]
      if (!ext) throw new HttpError(415, 'type')
      need(id)
      const bytes = await readBody(req, IMAGE_LIMIT)
      const name = `${createHash('sha256').update(bytes).digest('hex').slice(0, 12)}.${ext}`
      store.writeImage(id, name, bytes)
      return send(res, 200, { path: `images/${name}` })
    }
    if (at('GET', 'games', '*', 'export')) {
      need(id)
      const game = store.loadGame(id)
      const zip = exportZip(game, (n) => store.readImage(id, n))
      const title = game.title.replace(/[^A-Za-z0-9 _-]/g, '').trim().slice(0, 100) || 'quiz'
      res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${title}.quizboard.zip"`, 'Content-Length': zip.length })
      return void res.end(zip)
    }
    if (at('POST', 'import')) {
      const bytes = await readBody(req, ZIP_LIMIT)
      let out: ReturnType<typeof importZip>
      try {
        out = importZip(bytes, new Set(store.listGames()))
      } catch (e) {
        if (e instanceof ZipError) throw new HttpError(400, 'invalid', [e.message])
        throw e
      }
      store.saveGame(out.game)
      for (const [name, data] of Object.entries(out.images)) store.writeImage(out.game.id, name, Buffer.from(data))
      return send(res, 200, { id: out.game.id })
    }
    if (at('POST', 'games', '*', 'open')) {
      need(id)
      if (hub.openGame(id)) throw new HttpError(409, 'phase')
      return send(res, 200, { ok: true })
    }
    if (at('POST', 'session', 'reset')) {
      hub.resetSession()
      return send(res, 200, { ok: true })
    }
    throw new HttpError(404, 'not-found')
  }

  return (req: IncomingMessage, res: ServerResponse): boolean => {
    let path: string
    try {
      path = new URL(req.url ?? '/', 'http://x').pathname
    } catch {
      return false
    }
    if (!path.startsWith('/api/')) return false
    route(req, res, path.slice('/api/'.length).split('/')).catch((e: unknown) => {
      req.resume() // drain an unread body so the response can go out
      if (e instanceof HttpError) return send(res, e.status, e.issues ? { error: e.error, issues: e.issues } : { error: e.error })
      console.warn('[api] request failed:', e)
      if (!res.headersSent) send(res, 500, { error: 'internal' })
    })
    return true
  }
}
