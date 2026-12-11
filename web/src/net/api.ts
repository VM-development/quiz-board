import { hasKey, t, type Game, type GameSummary, type Lang, type Me, type MsgKey } from '@quiz/shared'
import { readPin } from '../host/pin'

/** A refused API call: the HTTP status plus the server's `{ error, issues? }`. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly error: string,
    readonly issues: string[] = [],
  ) {
    super(issues.length ? `${error}: ${issues.join('; ')}` : error)
  }
}

/** 'error.api.<code>' where the API means something else than the same WebSocket code, else 'error.<code>'. */
const apiKey = (code: string): MsgKey => {
  const api = `error.api.${code}`
  const plain = `error.${code}`
  return hasKey(api) ? api : hasKey(plain) ? plain : 'error.unknown'
}

/** A readable sentence for a failed API call (or anything else thrown). */
export const apiErrorText = (e: unknown, lang: Lang): string =>
  e instanceof ApiError
    ? t(lang, apiKey(e.error)) + (e.issues.length ? ' ' + e.issues.join('; ') : '')
    : e instanceof Error && e.message // our own messages (e.g. "Unsupported image format") are readable
      ? e.message
      : t(lang, 'error.unknown')

async function call(method: string, path: string, body?: Blob | object, extra: Record<string, string> = {}): Promise<Response> {
  const headers: Record<string, string> = { ...extra }
  const pin = readPin()
  if (pin) headers['X-Host-Pin'] = pin
  let data: BodyInit | undefined
  if (body instanceof Blob) {
    data = body
    headers['Content-Type'] = body.type || 'application/octet-stream'
  } else if (body !== undefined) {
    data = JSON.stringify(body)
    headers['Content-Type'] = 'application/json'
  }
  const res = await fetch(path, { method, headers, body: data })
  if (!res.ok) {
    const e = (await res.json().catch(() => ({}))) as { error?: string; issues?: string[] }
    throw new ApiError(res.status, e.error ?? res.statusText, e.issues)
  }
  return res
}

const json = <T>(res: Response) => res.json() as Promise<T>
const g = (id: string) => `/api/games/${encodeURIComponent(id)}`

/** The game library API (one function per route); sends X-Host-Pin when one is stored. */
export const api = {
  games: () => call('GET', '/api/games').then(json<{ games: GameSummary[]; activeId: string }>),
  create: (body: { title?: string; from?: string }) => call('POST', '/api/games', body).then(json<{ id: string }>),
  game: (id: string) => call('GET', g(id)).then(json<Game>),
  /** A game's copy on the server, with the revision to base a save on. */
  fresh: async (id: string) => {
    const res = await call('GET', g(id))
    return { game: await json<Game>(res), rev: res.headers.get('X-Rev') ?? undefined }
  },
  /** `base` = the revision this copy was edited from; the server answers 409 `stale` if its copy is newer. Returns the new revision. */
  save: async (game: Game, base?: string) => (await call('PUT', g(game.id), game, base ? { 'X-Base': base } : {}).then(json<{ rev?: string }>)).rev,
  remove: async (id: string) => void (await call('DELETE', g(id))),
  /** Returns the `images/<file>` path to put in the game. */
  uploadImage: async (gameId: string, blob: Blob) => (await json<{ path: string }>(await call('POST', `${g(gameId)}/images`, blob))).path,
  exportZip: async (id: string) => {
    const res = await call('GET', `${g(id)}/export`)
    const cd = res.headers.get('Content-Disposition') ?? ''
    const utf8 = /filename\*=UTF-8''([^;]+)/i.exec(cd)?.[1]
    let filename = /filename="([^"]+)"/.exec(cd)?.[1] ?? 'quiz.quizboard.zip'
    try {
      if (utf8) filename = decodeURIComponent(utf8) // keeps non-Latin titles
    } catch {
      // malformed: keep the ASCII name
    }
    return { blob: await res.blob(), filename }
  },
  importZip: (file: Blob) => call('POST', '/api/import', file).then(json<{ id: string }>),
  open: async (id: string) => void (await call('POST', `${g(id)}/open`)),
  reset: async () => void (await call('POST', '/api/session/reset')),
  /** Accounts: who is signed in. Rejects when nobody is, and when the server has no accounts. */
  me: () => call('GET', '/api/auth/me').then(json<Me>),
  inviteInfo: (token: string) => call('GET', `/api/auth/invite/${encodeURIComponent(token)}`).then(json<{ role: Me['role'] }>),
  accept: (token: string, name: string, password: string) => call('POST', '/api/auth/accept', { token, name, password }).then(json<Me>),
  login: (name: string, password: string) => call('POST', '/api/auth/login', { name, password }).then(json<Me>),
  logout: async () => void (await call('POST', '/api/auth/logout')),
  /** Admin: a one-time sign-up link. */
  invite: () => call('POST', '/api/admin/invites').then(json<{ link: string }>),
}
