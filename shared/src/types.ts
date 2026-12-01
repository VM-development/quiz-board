import { z } from 'zod'

export type Id = string
export const IdSchema = z.string().min(1).max(64)

export const SideSchema = z.object({ text: z.string(), image: z.string().optional() })
export type Side = z.infer<typeof SideSchema>

export const OptionSchema = z.object({ id: IdSchema, text: z.string(), image: z.string().optional() })
export type Option = z.infer<typeof OptionSchema>

export const KindSchema = z.enum(['open', 'choice'])
export type Kind = z.infer<typeof KindSchema>
export const ChoiceModeSchema = z.enum(['buzz', 'all'])
export type ChoiceMode = z.infer<typeof ChoiceModeSchema>

export const ClueSchema = z.object({
  id: IdSchema,
  value: z.number().int().min(0),
  kind: KindSchema,
  question: SideSchema,
  answer: SideSchema,
  options: z.array(OptionSchema).optional(),
  correctOptionId: IdSchema.optional(),
  choiceMode: ChoiceModeSchema.optional(),
  shuffle: z.boolean().optional(),
  hostNote: z.string().optional(),
  dailyDouble: z.boolean().optional(),
})
export type Clue = z.infer<typeof ClueSchema>

export const CategorySchema = z.object({ id: IdSchema, name: z.string(), clues: z.array(ClueSchema) })
export type Category = z.infer<typeof CategorySchema>

export const RoundSchema = z.object({ id: IdSchema, name: z.string(), categories: z.array(CategorySchema) })
export type Round = z.infer<typeof RoundSchema>

export const FinalSchema = z.object({
  category: z.string(),
  kind: KindSchema,
  question: SideSchema,
  answer: SideSchema,
  options: z.array(OptionSchema).optional(),
  correctOptionId: IdSchema.optional(),
})
export type Final = z.infer<typeof FinalSchema>

export const SettingsSchema = z.object({
  timerSec: z.number().int().min(1).max(600).default(20),
  wrongSubtracts: z.boolean().default(true),
  mcWrongSubtracts: z.boolean().default(false),
  mcSpeedScoring: z.boolean().default(false),
  defaultKind: KindSchema.default('open'),
  defaultChoiceMode: ChoiceModeSchema.default('all'),
  optionsAutoShowSec: z.number().min(0).nullable().default(null),
  buzzOpenMode: z
    .object({ kind: z.enum(['manual', 'onClue', 'afterSec']), sec: z.number().min(0).optional() })
    .default({ kind: 'manual' }),
  buzzLeadMs: z.union([z.number().int().min(0).max(2000), z.literal('auto')]).default('auto'),
  graceMs: z.number().int().min(0).max(5000).default(300),
  earlyBuzzLockoutMs: z.number().int().min(0).max(5000).default(250),
  afterWrong: z.enum(['queue', 'reopen']).default('queue'),
  teamMode: z.boolean().default(false),
  /** `images/<file>` shown on every played board tile (optional). */
  playedImage: z.string().optional(),
})
export type Settings = z.infer<typeof SettingsSchema>
export const DEFAULT_SETTINGS: Settings = SettingsSchema.parse({})

export const GameSchema = z.object({
  id: IdSchema,
  version: z.literal(1),
  title: z.string(),
  rounds: z.array(RoundSchema),
  final: FinalSchema.optional(),
  settings: SettingsSchema.default({}),
})
export type Game = z.infer<typeof GameSchema>

export const AppSettingsSchema = z.object({
  port: z.number().int().min(1).max(65535).default(4000),
  lanIp: z.string().optional(),
  language: z.enum(['uk', 'en']).default('uk'),
  wifi: z.object({ ssid: z.string(), password: z.string() }).optional(), // old security/hidden fields are stripped on load
  hostPin: z.string().optional(),
  glass: z
    .object({
      tier: z.union([z.literal('auto'), z.literal(1), z.literal(2), z.literal(3)]).default('auto'),
      highContrast: z.boolean().default(false),
      theme: z.enum(['dark', 'light']).default('dark'),
    })
    .default({}),
  captivePortal: z
    .object({ enabled: z.boolean().default(false), markOnlineAfterJoin: z.boolean().default(false) })
    .default({}),
  lastGameId: IdSchema.optional(),
})
export type AppSettings = z.infer<typeof AppSettingsSchema>
export const DEFAULT_APP_SETTINGS: AppSettings = AppSettingsSchema.parse({})

export const PlayerSchema = z.object({
  id: IdSchema,
  name: z.string().max(64),
  color: z.string().max(32),
  token: z.string(),
  /** Tokens of other devices merged into this player; they keep signing in. */
  oldTokens: z.array(z.string()).optional(),
  teamId: IdSchema.optional(),
  ip: z.string().optional(),
})
export type Player = z.infer<typeof PlayerSchema>

export const TeamSchema = z.object({ id: IdSchema, name: z.string().max(64), color: z.string().max(32) })
export type Team = z.infer<typeof TeamSchema>

const pid = IdSchema
export const EventPayloadSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('playerJoin'), player: PlayerSchema }),
  z.object({ type: z.literal('playerToken'), playerId: pid, token: z.string(), ip: z.string().optional() }),
  z.object({ type: z.literal('playerRename'), playerId: pid, name: z.string().max(64) }),
  z.object({ type: z.literal('playerColor'), playerId: pid, color: z.string().max(32) }),
  z.object({ type: z.literal('playerKick'), playerId: pid }),
  z.object({ type: z.literal('playerMerge'), from: pid, into: pid }),
  z.object({ type: z.literal('playerReorder'), order: z.array(pid) }),
  z.object({ type: z.literal('teamCreate'), team: TeamSchema }),
  z.object({ type: z.literal('teamAssign'), playerId: pid, teamId: pid.nullable() }),
  z.object({ type: z.literal('roundSet'), index: z.number().int().min(0) }),
  z.object({ type: z.literal('gameStart') }),
  z.object({ type: z.literal('open'), clueId: pid, ddPlayerId: pid.optional() }),
  z.object({ type: z.literal('putBack') }),
  z.object({ type: z.literal('close') }),
  z.object({ type: z.literal('optionsOrder'), order: z.array(pid) }),
  z.object({ type: z.literal('optionsShow') }),
  z.object({ type: z.literal('buzzOpen'), leadMs: z.number().int().min(0) }),
  z.object({
    type: z.literal('buzz'),
    playerId: pid,
    reactionMs: z.number().finite(),
    uncertaintyMs: z.number().finite().min(0),
    late: z.boolean(),
  }),
  z.object({ type: z.literal('buzzLock') }),
  z.object({ type: z.literal('buzzSwap'), a: pid, b: pid }),
  z.object({ type: z.literal('buzzClose') }),
  z.object({
    type: z.literal('choicePick'),
    playerId: pid,
    optionId: pid,
    elapsedMs: z.number().finite().min(0),
    uncertaintyMs: z.number().finite().min(0),
  }),
  z.object({ type: z.literal('answersClose'), reason: z.enum(['host', 'timer', 'all']) }),
  z.object({ type: z.literal('correct'), playerId: pid }),
  z.object({ type: z.literal('wrong'), playerId: pid }),
  z.object({ type: z.literal('judgeOverride'), scorerId: pid, correct: z.boolean() }),
  z.object({ type: z.literal('reveal') }),
  z.object({ type: z.literal('timerStart'), durationMs: z.number().int().min(0) }),
  z.object({ type: z.literal('timerStop'), remainingMs: z.number().int().min(0).optional() }),
  z.object({ type: z.literal('timerEnd') }),
  z.object({ type: z.literal('ddWager'), playerId: pid, amount: z.number().int().min(0) }),
  z.object({ type: z.literal('ddConfirm') }),
  z.object({ type: z.literal('finalStart') }),
  z.object({ type: z.literal('finalShowQuestion') }),
  z.object({ type: z.literal('finalWager'), playerId: pid, amount: z.number().int().min(0) }),
  z.object({
    type: z.literal('finalAnswer'),
    playerId: pid,
    text: z.string().max(200).optional(),
    optionId: pid.optional(),
  }),
  z.object({ type: z.literal('finalReveal'), scorerId: pid, step: z.enum(['answer', 'wager']) }),
  z.object({ type: z.literal('finalMark'), scorerId: pid, correct: z.boolean() }),
  z.object({ type: z.literal('showPodium') }),
  z.object({ type: z.literal('adjust'), scorerId: pid, delta: z.number().int() }),
  z.object({ type: z.literal('undo'), targetSeq: z.number().int().min(1) }),
])
export type EventPayload = z.infer<typeof EventPayloadSchema>

export const EventBaseSchema = z.object({ seq: z.number().int().min(1), t: z.number().finite(), by: z.string().min(1) })
export const EventSchema = z.intersection(EventBaseSchema, EventPayloadSchema)
export type Event = z.infer<typeof EventSchema>
