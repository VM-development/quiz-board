import type { Game, GameSummary } from '@quiz/shared'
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

const API_TEXT: Record<string, string> = {
  locked: 'The game has started. Reset board and scores to edit it.',
  phase: 'Only possible in the lobby or on the podium.',
  active: 'The active game cannot be deleted.',
  invalid: 'That file or game is not valid.',
  'not-found': 'That game no longer exists.',
  'too-large': 'That file is too large.',
  type: 'That file type is not supported.',
  origin: 'Request refused: open the host page from the quiz Mac or its own address.',
  'bad-pin': 'Wrong host PIN.',
  'pin-required': 'Enter the host PIN.',
}

/** A readable sentence for a failed API call (or anything else thrown). */
export const apiErrorText = (e: unknown): string =>
  e instanceof ApiError
    ? (API_TEXT[e.error] ?? 'Something went wrong. Please try again.') + (e.issues.length ? ' ' + e.issues.join('; ') : '')
    : e instanceof Error && e.message // our own messages (e.g. "Unsupported image format") are readable
      ? e.message
      : 'Something went wrong. Please try again.'

async function call(method: string, path: string, body?: Blob | object): Promise<Response> {
  const headers: Record<string, string> = {}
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
  save: async (game: Game) => void (await call('PUT', g(game.id), game)),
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
}
