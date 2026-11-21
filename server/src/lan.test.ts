import { describe, expect, it } from 'vitest'
import { cleanIp, isLoopback, lanIps } from './lan'

describe('lan', () => {
  it('recognises loopback in all its forms', () => {
    expect(isLoopback('127.0.0.1')).toBe(true)
    expect(isLoopback('::1')).toBe(true)
    expect(isLoopback('::ffff:127.0.0.1')).toBe(true)
    expect(isLoopback('192.168.1.20')).toBe(false)
    expect(isLoopback(undefined)).toBe(false)
  })
  it('strips the IPv4-mapped prefix', () => {
    expect(cleanIp('::ffff:192.168.1.20')).toBe('192.168.1.20')
    expect(cleanIp(undefined)).toBe('')
  })
  it('lists IPv4 LAN addresses only', () => {
    for (const ip of lanIps()) expect(ip).toMatch(/^\d+\.\d+\.\d+\.\d+$/)
    expect(lanIps()).not.toContain('127.0.0.1')
  })
})
