import { createHash } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { z } from 'zod'
import { blankGame, GameSchema, imageRefs, referencedImages } from '@quiz/shared'
import { pinCheck, type HostAccess, type Hub } from './hub'
import { authRoute, sessionCookie, type AccountsCtx } from './authApi'
import { allowedUpgrade } from './origin'
import { HttpError, issuesOf, MB, readBody, readJson, send } from './respond'
import { gameRev, SAFE_FILE } from './store'
import type { Tenant } from './tenants'
import { exportZip, importZip, ZipError } from './zip'

const IMAGE_LIMIT = 10 * MB
const ZIP_LIMIT = 100 * MB
const IMAGE_EXT: Record<string, string> = { 'image/webp': 'webp', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/svg+xml': 'svg' }

/** A trusted local request, or a host PIN that passes `pinCheck` (with its lockout). `error` is null when allowed. */
export function apiAuth(
  local: boolean,
  pin: string | undefined,
  hostPin: string | undefined,
  now: number,
  lockUntil: number,
  delayMs: number,
): { error: Exclude<HostAccess, 'ok'> | null; lockUntil: number } {
  const r = pinCheck(now, lockUntil, local, pin, hostPin, delayMs)
  return { error: r.access === 'ok' ? null : r.access, lockUntil: r.lockUntil }
}

const CreateSchema = z.object({ title: z.string().max(200).optional(), from: z.string().optional() })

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
    if (!tn) {
      if (acc?.accounts.session(sessionCookie(req))) throw new HttpError(500, 'no-library') // signed in, but the library failed to open at start
      throw new HttpError(401, 'signed-out')
    }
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
      const game = store.loadGame(id)
      // the active game: the hub's copy is what a save is checked against (the file could have been edited by hand)
      return send(res, 200, game, { 'X-Rev': id === hub.activeId() ? hub.gameRev() : gameRev(game) })
    }
    if (at('PUT', 'games', '*')) {
      need(id)
      const parsed = GameSchema.safeParse(await readJson(req))
      if (!parsed.success) throw new HttpError(400, 'invalid', issuesOf(parsed.error))
      if (parsed.data.id !== id) throw new HttpError(400, 'invalid', ['id: must match the URL'])
      const bad = imageRefs(parsed.data).filter((r) => !r.startsWith('images/') || !SAFE_FILE.test(r.slice('images/'.length)))
      if (bad.length) throw new HttpError(400, 'invalid', bad.map((r) => `image: unsafe file name or not under images/: ${r}`))
      const base = req.headers['x-base']
      // accounts: two people (the author and, later, the admin) can have one game open, so every save says what it was based on
      if (acc && typeof base !== 'string') throw new HttpError(400, 'invalid', ['X-Base: required'])
      const refused = hub.setGame(parsed.data, typeof base === 'string' ? base : undefined)
      if (refused) throw new HttpError(409, refused)
      return send(res, 200, { ok: true, rev: gameRev(parsed.data) })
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
      const missing = referencedImages(game).filter((r) => {
        const n = r.slice('images/'.length)
        return !SAFE_FILE.test(n) || !store.imageExists(id, n) // a legacy unsafe name counts as missing
      })
      if (missing.length) throw new HttpError(409, 'missing-image', missing)
      const zip = exportZip(game, (n) => store.readImage(id, n))
      const title = game.title.replace(/[^A-Za-z0-9 _-]/g, '').trim().slice(0, 100) || 'quiz'
      let utf8 = ''
      try {
        utf8 = `; filename*=UTF-8''${encodeURIComponent(game.title.trim().slice(0, 100) || 'quiz')}.quizboard.zip`
      } catch {
        // lone surrogate: the ASCII name only
      }
      res.writeHead(200, {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${title}.quizboard.zip"${utf8}`,
        'Content-Length': zip.length,
      })
      return void res.end(zip)
    }
    if (at('POST', 'import')) {
      const bytes = await readBody(req, acc ? ZIP_LIMIT_ACCOUNTS : ZIP_LIMIT)
      let out: ReturnType<typeof importZip>
      try {
        out = importZip(bytes, new Set(store.listGames()), acc ? 2 * ZIP_LIMIT_ACCOUNTS : undefined) // unpacking is synchronous too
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
      const gate = e instanceof HttpError && (e.status === 401 || e.status === 403)
      if (gate) {
        // Never read the body of an unauthenticated request: answer, close the connection, drop the socket.
        return send(res, e.status, { error: e.error }, { Connection: 'close' }, () => req.destroy())
      }
      let drained = 0 // drain at most 1 MB of an unread body so the response can go out, then drop the connection
      req.on('data', (c: Buffer) => {
        drained += c.length
        if (drained > MB) req.destroy()
      })
      req.resume()
      if (e instanceof HttpError) return send(res, e.status, e.issues ? { error: e.error, issues: e.issues } : { error: e.error })
      console.warn('[api] request failed:', e)
      if (!res.headersSent) send(res, 500, { error: 'internal' })
    })
    return true
  }
}
