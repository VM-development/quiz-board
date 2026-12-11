import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { startServer, type RunningServer } from '../server/src/main'
import { iPhone, shooter, webDir, writeSettings } from './helpers'

/** The host lobby: how players join, who has joined, and whether the game is ready to start. */

const shot = shooter()

test('the host lobby shows how to join, folds rare actions into a menu, and says what is not ready', async ({ browser }) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'quiz-e2e-'))
  writeSettings(dataDir, { language: 'en' })
  const srv: RunningServer = await startServer({ dataDir, webDir, port: 0, captive: false })
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'])
    const host = await ctx.newPage()
    await host.goto(`http://127.0.0.1:${srv.port}/host`)

    // 1: how players join
    const link = host.getByTestId('host-join-link')
    await expect(link).toContainText(`/play?room=${srv.hub.session.roomCode}`)
    await host.getByTestId('host-copy-link').click()
    await expect(host.getByTestId('host-copy-link')).toHaveText('Copied')
    expect(await host.evaluate(() => navigator.clipboard.readText())).toBe(srv.hub.joinUrl())

    // 3: not ready yet, and it says why; starting is still possible
    const ready = host.getByTestId('host-ready')
    await expect(ready).toContainText('Nobody has joined yet')
    await expect(ready).toContainText('The board is not open')
    await expect(host.getByTestId('host-board-on')).toHaveCount(0)

    // a board and a phone connect: the checklist turns
    const board = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage()
    await board.goto(`http://127.0.0.1:${srv.port}/board`)
    await expect(host.getByTestId('host-board-on')).toBeVisible()
    await expect(ready).toContainText('The board is open')
    const phone = await (await browser.newContext({ ...iPhone })).newPage()
    await phone.goto(srv.hub.joinUrl().replace(/^http:\/\/[^/]+/, `http://127.0.0.1:${srv.port}`))
    await phone.getByLabel('Your name').fill('Anna')
    await phone.getByRole('button', { name: 'Join', exact: true }).click()
    await expect(ready).toContainText('Everyone is connected')
    await shot(host, 'host-lobby-ready')

    // 2: rare actions sit in the row's menu
    const anna = srv.hub.state.players[0]!.id
    host.once('dialog', (d) => void d.accept())
    await host.getByTestId(`player-menu-${anna}`).click()
    await host.getByRole('button', { name: 'Kick' }).click()
    await expect.poll(() => srv.hub.state.players.length).toBe(0)

    // the main action is the big start button, in the Ready panel
    await expect(ready.getByTestId('host-action-start')).toBeVisible()
    expect((await ready.getByTestId('host-action-start').boundingBox())!.height).toBeGreaterThanOrEqual(52)
  } finally {
    await srv.close()
    rmSync(dataDir, { recursive: true, force: true })
  }
})

test('Escape closes an open menu without closing the question', async ({ browser }) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'quiz-e2e-'))
  writeSettings(dataDir, { language: 'en' })
  const srv: RunningServer = await startServer({ dataDir, webDir, port: 0, captive: false })
  try {
    const host = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
    await host.goto(`http://127.0.0.1:${srv.port}/host`)
    const phone = await (await browser.newContext({ ...iPhone })).newPage()
    await phone.goto(`http://127.0.0.1:${srv.port}/play?room=${srv.hub.session.roomCode}`)
    await phone.getByLabel('Your name').fill('Anna')
    await phone.getByRole('button', { name: 'Join', exact: true }).click()
    await expect.poll(() => srv.hub.state.players.length).toBe(1)
    await host.getByTestId('host-action-start').click()
    await host.getByTestId('host-open-space-100').click()
    await expect.poll(() => srv.hub.state.current?.clueId).toBe('space-100')

    // a player's menu, inside the Players fold of the Scores panel
    await host.locator('.h-players > summary').click()
    const kick = host.getByRole('button', { name: 'Kick' })
    await host.getByTestId(`player-menu-${srv.hub.state.players[0]!.id}`).click()
    await expect(kick).toBeVisible()
    await host.keyboard.press('Escape')
    await expect(kick).toBeHidden()
    expect(srv.hub.state.current?.clueId).toBe('space-100') // the question is still open

    // with no menu open, Escape is the host's "close the question" key again
    await host.keyboard.press('Escape')
    await expect.poll(() => srv.hub.state.current).toBeNull()
  } finally {
    await srv.close()
    rmSync(dataDir, { recursive: true, force: true })
  }
})
