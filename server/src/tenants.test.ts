import { describe, expect, it } from 'vitest'
import { Tenants, type Tenant } from './tenants'

const fake = (roomCode: string) => ({ store: {}, hub: { session: { roomCode } } }) as unknown as Tenant

describe('Tenants', () => {
  it('finds a tenant by room code, in any letter case', () => {
    const t = new Tenants()
    const a = t.add(fake('AAAA'))
    const b = t.add(fake('BBBB'))
    expect(t.byRoom('bbbb')).toBe(b)
    expect(t.byRoom('AAAA')).toBe(a)
    expect(t.byRoom('CCCC')).toBeUndefined()
    expect(t.only()).toBe(a)
    expect(t.all()).toEqual([a, b])
  })

  it('never hands out a room code that a hub already uses', () => {
    const made = ['AAAA', 'BBBB', 'AAAA', 'CCCC']
    const t = new Tenants(() => made.shift()!)
    t.add(fake('AAAA'))
    t.add(fake('BBBB'))
    expect(t.newRoom()).toBe('CCCC')
  })
})
