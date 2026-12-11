import { describe, expect, it } from 'vitest'
import type { PublicView } from '@quiz/shared'
import { gameRev } from './store'
import { host, hv, player, SimClient, useServer } from './testServer'

const { boot } = useServer()

describe('hub game swaps', () => {
  it('tells the host how many board screens are connected', async () => {
    const s = await boot()
    const h = await host(s)
    expect((await h.next('view', (m) => m.runtime.host?.boards === 0)).runtime.host?.boards).toBe(0)
    const b = await SimClient.open(s.port)
    b.send({ type: 'hello', v: 1, role: 'board' }, 0)
    await b.next('welcome')
    await h.next('view', (m) => m.runtime.host?.boards === 1)
    b.ws.close()
    await h.next('view', (m) => m.runtime.host?.boards === 0)
    // a board the host shows on their own screen counts too
    const own = await SimClient.open(s.port)
    own.send({ type: 'hello', v: 1, role: 'host', board: true }, 0)
    await own.next('welcome')
    await h.next('view', (m) => m.runtime.host?.boards === 1)
  })

  it('changes the room code in the lobby: phones on the old code are sent away, the host stays', async () => {
    const s = await boot()
    const h = await host(s)
    const anna = await player(s, 'Anna')
    const old = s.hub.session.roomCode
    expect(s.hub.live()).toBe(true) // a phone is connected
    h.send({ type: 'newRoom' })
    expect((await anna.c.next('error')).code).toBe('room')
    const v = await h.next('view', (m) => m.runtime.roomCode !== old)
    expect(v.runtime.roomCode).toBe(s.hub.session.roomCode)
    expect(s.store.loadSession('sample')!.session.roomCode).toBe(s.hub.session.roomCode)
    expect(s.hub.state.players.map((p) => p.name)).toEqual(['Anna']) // the list is kept
    // not once the game has started
    expect(s.hub.append('host', { type: 'gameStart' })).toBeNull()
    h.send({ type: 'newRoom' })
    expect((await h.next('error')).code).toBe('phase')
  })

  it('is not live with an empty lobby', async () => {
    const s = await boot()
    expect(s.hub.live()).toBe(false)
  })

  it('refuses a save of a library game made from an older copy', async () => {
    const s = await boot()
    const hub = s.hub
    const other = { ...hub.game, id: 'other', title: 'Other' }
    expect(hub.setGame(other)).toBeNull() // new: nothing to compare with
    const rev0 = gameRev(s.store.loadGame('other'))
    expect(hub.setGame({ ...other, title: 'First' }, rev0)).toBeNull()
    expect(hub.setGame({ ...other, title: 'From an old page' }, rev0)).toBe('stale')
    expect(s.store.loadGame('other').title).toBe('First')
    expect(hub.setGame({ ...other, title: 'Second' }, gameRev(s.store.loadGame('other')))).toBeNull()
    expect(hub.activeId()).toBe('sample')
  })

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

  it('a clue with "shuffle" gets a saved random option order when it opens, kept when it is reopened', async () => {
    const s = await boot()
    const hub = s.hub
    hub.append('host', { type: 'gameStart' })
    expect(hub.append('host', { type: 'open', clueId: 'science-400' })).toBeNull()
    const order = hub.state.current!.optionOrder!
    expect([...order].sort()).toEqual(hub.game.rounds.flatMap((r) => r.categories).flatMap((c) => c.clues).find((c) => c.id === 'science-400')!.options!.map((o) => o.id).sort())
    hub.append('host', { type: 'close' })
    hub.append('host', { type: 'open', clueId: 'science-400' })
    expect(hub.state.current!.optionOrder).toEqual(order)
    expect(hub.events.filter((e) => e.type === 'optionsOrder')).toHaveLength(1)
    hub.append('host', { type: 'close' })
    hub.append('host', { type: 'open', clueId: 'science-100' }) // no shuffle
    expect(hub.state.current!.optionOrder).toBeNull()
  })

  it('setGame refuses a save made from an older copy of the active game', async () => {
    const s = await boot()
    const hub = s.hub
    const rev0 = hub.gameRev()
    expect(hub.setGame({ ...hub.game, title: 'First' }, rev0)).toBeNull()
    expect(hub.gameRev()).not.toBe(rev0)
    expect(hub.setGame({ ...hub.game, title: 'From an old page' }, rev0)).toBe('stale')
    expect(hub.game.title).toBe('First')
    expect(hub.setGame({ ...hub.game, title: 'Second' }, hub.gameRev())).toBeNull()
    expect(hub.setGame({ ...hub.game, title: 'No base' })).toBeNull() // callers that just loaded the game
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
