import { describe, expect, it } from 'vitest'
import { hostAccess } from './hub'

describe('hostAccess', () => {
  it('always allows loopback', () => expect(hostAccess(true, undefined, undefined)).toBe('ok'))
  it('refuses other devices when no PIN is set', () => expect(hostAccess(false, '1234', undefined)).toBe('local-only'))
  it('asks for the PIN, rejects a wrong one, accepts the right one', () => {
    expect(hostAccess(false, undefined, '1234')).toBe('pin-required')
    expect(hostAccess(false, '0000', '1234')).toBe('bad-pin')
    expect(hostAccess(false, '1234', '1234')).toBe('ok')
  })
})
