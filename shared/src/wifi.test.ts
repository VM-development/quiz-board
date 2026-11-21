import { describe, expect, it } from 'vitest'
import { wifiQrString } from './wifi'
import { newId, newToken, roomCode } from './ids'

describe('wifiQrString', () => {
  it('builds a WPA payload', () => {
    expect(wifiQrString({ ssid: 'Quiz', password: 'secret123', security: 'WPA' })).toBe('WIFI:T:WPA;S:Quiz;P:secret123;;')
  })
  it('escapes special characters with a backslash', () => {
    expect(wifiQrString({ ssid: 'My;Net,1', password: 'a:b"c\\d', security: 'WPA' })).toBe(
      'WIFI:T:WPA;S:My\\;Net\\,1;P:a\\:b\\"c\\\\d;;',
    )
  })
  it('omits the password for open networks and marks hidden ones', () => {
    expect(wifiQrString({ ssid: 'Open', password: 'ignored', security: 'nopass', hidden: true })).toBe(
      'WIFI:T:nopass;S:Open;H:true;;',
    )
  })
})

describe('ids', () => {
  it('makes ids, tokens and room codes of the right shape', () => {
    expect(newId()).toMatch(/^[a-z2-9]{10}$/)
    expect(newToken()).toMatch(/^[0-9a-f]{32}$/)
    expect(roomCode()).toMatch(/^[A-HJ-NP-Z]{4}$/)
    expect(new Set(Array.from({ length: 1000 }, () => newId())).size).toBe(1000)
  })
})
