import { describe, expect, it } from 'vitest'
import { AppSettingsSchema, DEFAULT_SETTINGS, EventSchema, GameSchema, SettingsSchema } from './types'

describe('schemas', () => {
  it('fills settings defaults', () => {
    expect(SettingsSchema.parse({})).toEqual({
      timerSec: 20,
      wrongSubtracts: true,
      mcWrongSubtracts: false,
      mcSpeedScoring: false,
      defaultKind: 'open',
      defaultChoiceMode: 'all',
      optionsAutoShowSec: null,
      buzzOpenMode: { kind: 'manual' },
      buzzLeadMs: 'auto',
      graceMs: 300,
      earlyBuzzLockoutMs: 250,
      afterWrong: 'queue',
      teamMode: false,
    })
    expect(DEFAULT_SETTINGS.timerSec).toBe(20)
  })

  it('parses a minimal game and adds default settings', () => {
    const g = GameSchema.parse({ id: 'g', version: 1, title: 'T', rounds: [] })
    expect(g.settings).toEqual(DEFAULT_SETTINGS)
  })

  it('rejects an unknown game version', () => {
    expect(GameSchema.safeParse({ id: 'g', version: 2, title: 'T', rounds: [] }).success).toBe(false)
  })

  it('parses events and rejects unknown types', () => {
    const e = EventSchema.parse({ seq: 1, t: 0, by: 'p1', type: 'buzz', playerId: 'p1', reactionMs: 412, uncertaintyMs: 4, late: false })
    expect(e.type).toBe('buzz')
    expect(EventSchema.safeParse({ seq: 1, t: 0, by: 'host', type: 'teleport' }).success).toBe(false)
    expect(EventSchema.safeParse({ seq: 1, t: 0, by: 'host', type: 'adjust', scorerId: 'p1', delta: 1.5 }).success).toBe(false)
  })

  it('fills app settings defaults', () => {
    const a = AppSettingsSchema.parse({})
    expect(a.port).toBe(4000)
    expect(a.glass).toEqual({ tier: 'auto', highContrast: false, theme: 'dark' })
    expect(a.captivePortal).toEqual({ enabled: false, markOnlineAfterJoin: false })
  })
})
