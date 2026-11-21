import { describe, expect, it } from 'vitest'
import { hostAccess, pinCheck } from './hub'

describe('hostAccess', () => {
  it('always allows loopback', () => expect(hostAccess(true, undefined, undefined)).toBe('ok'))
  it('refuses other devices when no PIN is set', () => expect(hostAccess(false, '1234', undefined)).toBe('local-only'))
  it('asks for the PIN, rejects a wrong one, accepts the right one', () => {
    expect(hostAccess(false, undefined, '1234')).toBe('pin-required')
    expect(hostAccess(false, '0000', '1234')).toBe('bad-pin')
    expect(hostAccess(false, '1234', '1234')).toBe('ok')
  })
})

describe('pinCheck', () => {
  it('locks out after a wrong PIN and refuses even the right one until it expires', () => {
    const wrong = pinCheck(1000, 0, false, '0000', '1234', 500)
    expect(wrong).toEqual({ access: 'bad-pin', lockUntil: 1500 })
    expect(pinCheck(1200, wrong.lockUntil, false, '1234', '1234', 500)).toEqual({ access: 'bad-pin', lockUntil: 1500 })
    expect(pinCheck(1500, wrong.lockUntil, false, '1234', '1234', 500)).toEqual({ access: 'ok', lockUntil: 1500 })
  })
  it('a locked attempt does not extend the lock; loopback ignores it', () => {
    expect(pinCheck(1200, 1500, false, '0000', '1234', 500).lockUntil).toBe(1500)
    expect(pinCheck(1200, 1500, true, undefined, '1234', 500).access).toBe('ok')
  })
})
