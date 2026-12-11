import { describe, expect, it } from 'vitest'
import { allowedUpgrade } from './origin'

describe('allowedUpgrade', () => {
  it('accepts localhost, IPv4 and IPv6 literals, with or without port', () => {
    for (const h of ['localhost', 'localhost:4000', '127.0.0.1:4000', '192.168.1.5', '[::1]:4000', '[::1]', '[fe80::1]:80'])
      expect(allowedUpgrade(h, undefined), h).toBe(true)
  })
  it('rejects hostnames, a missing Host, and junk', () => {
    for (const h of [undefined, '', 'evil.example', 'evil.example:4000', 'localhost.evil.example', 'quiz.local:4000'])
      expect(allowedUpgrade(h, undefined), String(h)).toBe(false)
  })
  it('accepts an Origin whose host equals Host exactly, port included', () => {
    expect(allowedUpgrade('localhost:5173', 'http://localhost:5173')).toBe(true)
    expect(allowedUpgrade('192.168.1.5:4000', 'http://192.168.1.5:4000')).toBe(true)
  })
  it('rejects a foreign, port-mismatched, malformed or null Origin', () => {
    expect(allowedUpgrade('localhost:4000', 'http://evil.example')).toBe(false)
    expect(allowedUpgrade('localhost:4000', 'http://localhost:5173')).toBe(false)
    expect(allowedUpgrade('localhost:4000', 'http://localhost')).toBe(false)
    expect(allowedUpgrade('localhost:4000', 'not a url')).toBe(false)
    expect(allowedUpgrade('localhost:4000', 'null')).toBe(false)
  })
  it('online: also accepts the public hostname, as Host or as Origin behind a proxy that rewrites Host', () => {
    const pub = 'quiz.example.com'
    expect(allowedUpgrade(pub, 'https://quiz.example.com', pub)).toBe(true)
    expect(allowedUpgrade('QUIZ.example.com', undefined, pub)).toBe(true)
    expect(allowedUpgrade('127.0.0.1:4000', 'https://quiz.example.com', pub)).toBe(true)
    expect(allowedUpgrade('evil.example', undefined, pub)).toBe(false)
    expect(allowedUpgrade(pub, 'https://evil.example', pub)).toBe(false)
    expect(allowedUpgrade('evil.example', 'https://quiz.example.com', pub)).toBe(false)
  })
})
