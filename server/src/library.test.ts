import { describe, expect, it } from 'vitest'
import type { PublicView } from '@quiz/shared'
import { host, hv, player, SimClient, useServer } from './testServer'

const { boot } = useServer()

describe('hub game swaps', () => {
  it('openGame and resetSession keep players, tokens, teams and the room code, with scores at 0', async () => {
    const s = await boot()
    const hub = s.hub
    expect(hub.setGame({ ...hub.game, id: 'other', title: 'Other' })).toBeNull() // not active: just saved
    const h = await host(s)
    const anna = await player(s, 'Anna')
    const ben = await player(s, 'Ben')
    expect(hub.append('host', { type: 'teamCreate', team: { id: 't1', name: 'Red', color: '#f00' } })).toBeNull()
    expect(hub.append('host', { type: 'teamAssign', playerId: anna.id, teamId: 't1' })).toBeNull()
    expect(hub.append('host', { type: 'playerKick', playerId: ben.id })).toBeNull()
    expect(hub.append('host', { type: 'gameStart' })).toBeNull()
    expect(hub.append('host', { type: 'adjust', scorerId: anna.id, delta: 300 })).toBeNull()
    const room = hub.session.roomCode
    const before = hub.state.players

    expect(hub.openGame('other')).toBe('phase')
    expect(hub.activeId()).toBe('sample')

    anna.c.msgs.length = 0
    hub.resetSession()
    expect(hub.activeId()).toBe('sample')
    expect(hub.state.phase).toBe('lobby')
    expect(hub.state.players).toEqual(before)
    expect(hub.state.teams).toEqual([{ id: 't1', name: 'Red', color: '#f00' }])
    expect(hub.session.roomCode).toBe(room)
    expect(hub.state.adjustments).toEqual({})
    expect(Object.values(hv(await h.next('view', (m) => hv(m).state.phase === 'lobby')).scores).filter((v) => v !== 0)).toEqual([])
    const fresh = (await anna.c.next('view')).view as PublicView
    expect(fresh.me?.playerId).toBe(anna.id)
    expect(fresh.phase).toBe('lobby')

    anna.c.msgs.length = 0
    expect(hub.openGame('other')).toBeNull()
    expect(hub.activeId()).toBe('other')
    expect(hub.game.title).toBe('Other')
    expect(hub.settings.lastGameId).toBe('other')
    expect(hub.session).toMatchObject({ gameId: 'other', roomCode: room })
    expect(hub.state.players).toEqual(before)
    expect((await anna.c.next('view')).view).toMatchObject({ me: { playerId: anna.id }, phase: 'lobby' })

    // the phone reconnects with its token and is still the same player
    const token = before[0]!.token
    const again = await SimClient.open(s.port)
    again.send({ type: 'hello', v: 1, role: 'player', room, token })
    expect((await again.next('welcome')).you.playerId).toBe(anna.id)
  })

  it('setGame applies to the lobby and broadcasts, and is locked once the game starts', async () => {
    const s = await boot()
    const h = await host(s)
    const hub = s.hub
    expect(hub.setGame({ ...hub.game, title: 'Renamed' })).toBeNull()
    expect(hv(await h.next('view', (m) => hv(m).game.title === 'Renamed')).game.title).toBe('Renamed')
    expect(hub.append('host', { type: 'gameStart' })).toBeNull()
    expect(hub.setGame({ ...hub.game, title: 'Again' })).toBe('locked')
    expect(hub.game.title).toBe('Renamed')
  })
})
