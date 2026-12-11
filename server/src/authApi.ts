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
const STATUS: Record<AccountError, number> = { invite: 404, 'bad-name': 400, 'name-taken': 409, 'short-password': 400, 'bad-login': 401, 'locked-login': 429, busy: 429 }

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
