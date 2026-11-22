import { describe, expect, it } from 'vitest'
import { parseClientMsg } from './protocol'

describe('parseClientMsg', () => {
  it('accepts valid messages', () => {
    const r = parseClientMsg('{"type":"hello","v":1,"role":"player","room":"ABCD"}')
    expect(r).toEqual({ ok: true, msg: { type: 'hello', v: 1, role: 'player', room: 'ABCD' } })
    expect(parseClientMsg('{"type":"buzz","pressAt":1234.5,"uncertaintyMs":3,"seq":1}').ok).toBe(true)
    expect(parseClientMsg('{"type":"cmd","cmd":{"type":"open","clueId":"x"}}').ok).toBe(true)
  })
  it('accepts boardHealth and an optional clueId on buzz and pick', () => {
    expect(parseClientMsg('{"type":"boardHealth","tier":2,"fps":41}').ok).toBe(true)
    expect(parseClientMsg('{"type":"boardHealth","tier":4,"fps":41}').ok).toBe(false)
    expect(parseClientMsg('{"type":"buzz","pressAt":1,"uncertaintyMs":3,"seq":1,"clueId":"c"}').ok).toBe(true)
    expect(parseClientMsg('{"type":"pick","optionId":"a","pressAt":1,"uncertaintyMs":3,"clueId":"c"}').ok).toBe(true)
    expect(parseClientMsg('{"type":"pick","optionId":"a","pressAt":1,"uncertaintyMs":3}').ok).toBe(true)
  })
  it('accepts any protocol version so the server can answer with a version error', () => {
    expect(parseClientMsg('{"type":"hello","v":2,"role":"board"}').ok).toBe(true)
  })
  it('rejects bad JSON, unknown types, bad payloads and oversized input', () => {
    expect(parseClientMsg('nope')).toEqual({ ok: false, error: 'invalid-json' })
    expect(parseClientMsg('{"type":"warp"}').ok).toBe(false)
    expect(parseClientMsg('{"type":"cmd","cmd":{"type":"adjust","scorerId":"p1","delta":1.5}}').ok).toBe(false)
    expect(parseClientMsg('{"type":"wager","amount":-5}').ok).toBe(false)
    expect(parseClientMsg('{"type":"ping","t0":1e999}').ok).toBe(false)
    expect(parseClientMsg('"' + 'x'.repeat(70000) + '"')).toEqual({ ok: false, error: 'too-large' })
  })
  it('accepts a host PIN and settings patches', () => {
    expect(parseClientMsg('{"type":"hello","v":1,"role":"host","pin":"1234"}').ok).toBe(true)
    const r = parseClientMsg(
      JSON.stringify({ type: 'settings', patch: { wifi: { ssid: 'Quiz', password: 'pw', security: 'WPA' }, hostPin: null, lanIp: '192.168.1.10' } }),
    )
    expect(r.ok).toBe(true)
    expect(parseClientMsg(JSON.stringify({ type: 'settings', patch: { wifi: { ssid: 'Q' } } })).ok).toBe(false)
    expect(parseClientMsg(JSON.stringify({ type: 'settings', patch: { language: 'en' } })).ok).toBe(true)
    expect(parseClientMsg(JSON.stringify({ type: 'settings', patch: { language: 'de' } })).ok).toBe(false)
    expect(parseClientMsg(JSON.stringify({ type: 'settings', patch: { hostPin: '' } })).ok).toBe(false)
    expect(parseClientMsg(JSON.stringify({ type: 'settings', patch: { hostPin: '123' } })).ok).toBe(false)
  })
  it('accepts buzzer-test actions and health with offset spread', () => {
    expect(parseClientMsg('{"type":"buzzTest","action":"arm"}').ok).toBe(true)
    expect(parseClientMsg('{"type":"buzzTest","action":"explode"}').ok).toBe(false)
    expect(parseClientMsg('{"type":"health","rttMs":12,"jitterMs":2,"uncertaintyMs":3,"offsetSpreadMs":1.5}').ok).toBe(true)
    expect(parseClientMsg('{"type":"health","rttMs":12,"jitterMs":2,"uncertaintyMs":3}').ok).toBe(true)
  })
  it('accepts partial glass settings', () => {
    expect(parseClientMsg(JSON.stringify({ type: 'settings', patch: { glass: { tier: 2 } } })).ok).toBe(true)
    expect(parseClientMsg(JSON.stringify({ type: 'settings', patch: { glass: { theme: 'light', highContrast: true } } })).ok).toBe(true)
    expect(parseClientMsg(JSON.stringify({ type: 'settings', patch: { glass: { tier: 4 } } })).ok).toBe(false)
  })
})
