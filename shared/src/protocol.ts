import { z } from 'zod'
import { AppSettingsSchema, EventPayloadSchema, IdSchema, type AppSettings, type Id } from './types'
import type { Lang } from './i18n'
import type { Role, View } from './view'

export const PROTOCOL_VERSION = 1
const MAX_MESSAGE = 65536
const num = () => z.number().finite()

export const SettingsPatchSchema = z.object({
  lanIp: z.string().max(64).optional(),
  language: AppSettingsSchema.shape.language.removeDefault().optional(),
  wifi: z.object({ ssid: z.string(), password: z.string() }).nullable().optional(),
  hostPin: z.string().min(4).max(32).nullable().optional(),
  captivePortal: z.object({ enabled: z.boolean(), markOnlineAfterJoin: z.boolean() }).optional(),
  glass: z
    .object({
      tier: z.union([z.literal('auto'), z.literal(1), z.literal(2), z.literal(3)]),
      highContrast: z.boolean(),
      theme: z.enum(['dark', 'light']),
    })
    .partial()
    .optional(),
})
export type SettingsPatch = z.infer<typeof SettingsPatchSchema>

export const ClientMsgSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('hello'),
    v: z.number().int(),
    role: z.enum(['host', 'board', 'player']),
    room: z.string().max(8).optional(),
    token: z.string().max(64).optional(),
    pin: z.string().max(32).optional(),
    board: z.boolean().optional(), // a host socket that is showing the board (/board?host=1): counted as a connected board
  }),
  z.object({ type: z.literal('ping'), t0: num() }),
  z.object({ type: z.literal('join'), name: z.string().max(64), color: z.string().max(32) }),
  z.object({ type: z.literal('resume'), playerId: IdSchema }),
  z.object({ type: z.literal('buzz'), pressAt: num(), uncertaintyMs: num().min(0), seq: z.number().int(), clueId: IdSchema.optional() }),
  z.object({ type: z.literal('pick'), optionId: IdSchema, pressAt: num(), uncertaintyMs: num().min(0), clueId: IdSchema.optional() }),
  z.object({ type: z.literal('boardHealth'), tier: z.union([z.literal(1), z.literal(2), z.literal(3)]), fps: num().min(0).max(1000) }),
  z.object({ type: z.literal('wager'), amount: z.number().int().min(0) }),
  z.object({ type: z.literal('finalAnswer'), text: z.string().max(200).optional(), optionId: IdSchema.optional() }),
  z.object({ type: z.literal('health'), rttMs: num().min(0), jitterMs: num().min(0), uncertaintyMs: num().min(0), offsetSpreadMs: num().min(0).optional() }),
  z.object({ type: z.literal('cmd'), cmd: EventPayloadSchema }),
  z.object({ type: z.literal('settings'), patch: SettingsPatchSchema }),
  z.object({ type: z.literal('buzzTest'), action: z.enum(['on', 'off', 'arm']) }),
  z.object({ type: z.literal('newRoom') }),
])
export type ClientMsg = z.infer<typeof ClientMsgSchema>

export interface CaptiveStatus {
  dns: 'off' | 'on' | 'failed'
  http: 'off' | 'on' | 'failed'
}

export interface PlayerHealth {
  rttMs: number
  jitterMs: number
  uncertaintyMs: number
  offsetSpreadMs: number
}

export interface TestPress {
  playerId: Id
  reactionMs: number
  uncertaintyMs: number
}

/**
 * Live, non-event facts sent next to every view. All times are server milliseconds (the server's performance clock).
 * `wifi` goes to board and host only; `lockedUntil` is the receiving player's own early-buzz lockout; `host` to the host only.
 */
export interface Runtime {
  bootId: string
  roomCode: string
  joinUrl: string
  lang: Lang
  wifi: { ssid: string; password: string } | null
  connected: Id[]
  buzz: { openAt: number | null; optionsShownAt: number | null }
  lockedUntil: number | null
  /** Server time the running timer ends; null unless running. */
  timer: { endsAt: number | null }
  buzzTest: { openAt: number | null; presses: TestPress[] } | null
  glass: AppSettings['glass']
  /** Accounts on: what comes before `/games/<id>/images/...` in a picture address (`/u/<userId>`). Absent otherwise. */
  imageBase?: string
  host?: {
    lanIps: string[]
    lanIp: string
    port: number
    health: Record<Id, PlayerHealth>
    settings: AppSettings
    /** Revision of the active game: the editor sends it back with a save, so an out-of-date page cannot overwrite newer edits. */
    gameRev: string
    captive: CaptiveStatus
    board: { tier: 1 | 2 | 3; fps: number } | null
    /** How many board screens are connected right now, including one the host runs with `?host=1`. */
    boards: number
  }
}

// ponytail: server → client messages come from our own server, so they are typed but not zod-checked
export type ServerMsg =
  | { type: 'welcome'; you: { role: Role; playerId?: Id; token?: string }; view: View; runtime: Runtime }
  | { type: 'pong'; t0: number; ts: number }
  | { type: 'view'; seq: number; view: View; runtime: Runtime }
  | { type: 'resumeOffer'; playerId: Id; name: string }
  | { type: 'error'; code: string; message: string }
  | { type: 'kicked' }

export function parseClientMsg(raw: string): { ok: true; msg: ClientMsg } | { ok: false; error: string } {
  if (raw.length > MAX_MESSAGE) return { ok: false, error: 'too-large' }
  let json: unknown
  try {
    json = JSON.parse(raw)
  } catch {
    return { ok: false, error: 'invalid-json' }
  }
  const r = ClientMsgSchema.safeParse(json)
  return r.success ? { ok: true, msg: r.data } : { ok: false, error: r.error.issues[0]?.message ?? 'invalid' }
}
