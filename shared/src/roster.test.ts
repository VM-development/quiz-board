import { describe, expect, it } from 'vitest'
import { playerByToken } from './state'
import { Log, testGame } from './testing'

const started = () => new Log(testGame()).join('Anna', 'Ben', 'Chris').host({ type: 'gameStart' })

describe('roster', () => {
  it('names are trimmed, unique without regard to case, and 1–16 characters', () => {
    const l = new Log(testGame()).join('  Anna ')
    expect(l.state.players[0]!.name).toBe('Anna')
    expect(() => l.join('anna')).toThrow(/name-taken/)
    expect(() => l.join('x'.repeat(17))).toThrow(/bad-name/)
    expect(() => l.join('   ')).toThrow(/bad-name/)
    l.join('x'.repeat(16))
  })

  it('rename checks uniqueness but allows renaming yourself', () => {
    const l = started()
    expect(() => l.host({ type: 'playerRename', playerId: 'p2', name: 'ANNA' })).toThrow(/name-taken/)
    l.host({ type: 'playerRename', playerId: 'p1', name: 'anna' })
    expect(l.state.players[0]!.name).toBe('anna')
  })

  it('kick removes the player and their id cannot rejoin', () => {
    const l = started().host({ type: 'playerKick', playerId: 'p2' })
    expect(l.state.players.map((p) => p.id)).toEqual(['p1', 'p3'])
    expect(() =>
      l.server({ type: 'playerJoin', player: { id: 'p2', name: 'Ben', color: '#000', token: 'x' } }),
    ).toThrow(/duplicate-id/)
  })

  it('reorder puts listed players first, others keep their order', () => {
    const l = started().host({ type: 'playerReorder', order: ['p3', 'p1'] })
    expect(l.state.players.map((p) => p.id)).toEqual(['p3', 'p1', 'p2'])
  })

  it('token and colour updates', () => {
    const l = started().server({ type: 'playerToken', playerId: 'p1', token: 'new', ip: '192.168.1.20' })
    l.host({ type: 'playerColor', playerId: 'p1', color: '#00ff00' })
    expect(l.state.players[0]).toMatchObject({ token: 'new', ip: '192.168.1.20', color: '#00ff00' })
  })

  it('merge moves points and the device into the surviving player', () => {
    const l = new Log(testGame()).join('Anna', 'Ben', 'Anna 2').host({ type: 'gameStart' })
    l.host({ type: 'open', clueId: 'open100' }).host({ type: 'buzzOpen', leadMs: 0 }).buzz('p1', 300)
    l.host({ type: 'correct', playerId: 'p1' }).host({ type: 'close' })
    l.host({ type: 'open', clueId: 'all200' }).host({ type: 'optionsShow' }).pick('p3', 'b').host({ type: 'reveal' }).host({ type: 'close' })
    l.host({ type: 'adjust', scorerId: 'p3', delta: 50 })
    l.host({ type: 'playerMerge', from: 'p3', into: 'p1' })
    expect(l.scores).toEqual({ p1: 350, p2: 0 })
    expect(l.state.players.find((p) => p.id === 'p1')!.token).toBe('t-Anna 2')
    expect(() => l.host({ type: 'playerMerge', from: 'p1', into: 'p1' })).toThrow(/no-player/)
  })

  it('after a merge both devices stay signed in as the surviving player', () => {
    const l = new Log(testGame()).join('Anna', 'Ben', 'Chris')
    l.host({ type: 'playerMerge', from: 'p2', into: 'p1' }).host({ type: 'playerMerge', from: 'p1', into: 'p3' })
    for (const token of ['t-Anna', 't-Ben', 't-Chris']) expect(playerByToken(l.state, token)?.id).toBe('p3')
    expect(playerByToken(l.state, 'nope')).toBeUndefined()
    // a new sign-in (resume by IP) replaces only the main token, here Ben's device
    l.server({ type: 'playerToken', playerId: 'p3', token: 'fresh' })
    expect(['fresh', 't-Chris', 't-Anna', 't-Ben'].map((t) => playerByToken(l.state, t)?.id)).toEqual(['p3', 'p3', 'p3', undefined])
  })

  it('adjust corrects a score', () => {
    const l = started().host({ type: 'adjust', scorerId: 'p2', delta: -40 })
    expect(l.scores.p2).toBe(-40)
  })
})
