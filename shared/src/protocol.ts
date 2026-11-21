import { z } from 'zod'
import { AppSettingsSchema, EventPayloadSchema, IdSchema, type AppSettings, type Id } from './types'
import type { Role, View } from './view'

export const PROTOCOL_VERSION = 1
const MAX_MESSAGE = 65536
const num = () => z.number().finite()

export const SettingsPatchSchema = z.object({
  lanIp: z.string().max(64).optional(),
  wifi: AppSettingsSchema.shape.wifi.unwrap().nullable().optional(),
  hostPin: z.string().min(4).max(32).nullable().optional(),
  captivePortal: z.object({ enabled: z.boolean(), markOnlineAfterJoin: z.boolean() }).optional(),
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
  }),
  z.object({ type: z.literal('ping'), t0: num() }),
  z.object({ type: z.literal('join'), name: z.string().max(64), color: z.string().max(32) }),
  z.object({ type: z.literal('resume'), playerId: IdSchema }),
  z.object({ type: z.literal('buzz'), pressAt: num(), uncertaintyMs: num().min(0), seq: z.number().int() }),
  z.object({ type: z.literal('pick'), optionId: IdSchema, pressAt: num(), uncertaintyMs: num().min(0) }),
  z.object({ type: z.literal('wager'), amount: z.number().int().min(0) }),
  z.object({ type: z.literal('finalAnswer'), text: z.string().max(200).optional(), optionId: IdSchema.optional() }),
  z.object({ type: z.literal('health'), rttMs: num().min(0), jitterMs: num().min(0), uncertaintyMs: num().min(0) }),
  z.object({ type: z.literal('cmd'), cmd: EventPayloadSchema }),
  z.object({ type: z.literal('settings'), patch: SettingsPatchSchema }),
])
export type ClientMsg = z.infer<typeof ClientMsgSchema>

export interface CaptiveStatus {
  dns: 'off' | 'on' | 'failed'
  http: 'off' | 'on' | 'failed'
}

/** Live, non-event facts sent next to every view. `wifiQr` goes to board and host only; `host` to the host only. */
export interface Runtime {
  roomCode: string
  joinUrl: string
  wifiQr: string | null
  connected: Id[]
  host?: {
    lanIps: string[]
    lanIp: string
    port: number
    rttMs: Record<Id, number>
    settings: AppSettings
    captive: CaptiveStatus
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
