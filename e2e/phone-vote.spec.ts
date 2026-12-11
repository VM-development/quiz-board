import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { startServer } from '../server/src/main'
import { iPhone, webDir, writeSettings } from './helpers'

/** A phone's vote on a bad link: the options must never show a choice the server did not take, and must free themselves. */

const ALL_MC = 'space-200' // everyone answers

/** One entry per WebSocket the phone opens; the test breaks a link by setting its flags. */
interface Link {
  dropUp: boolean // phone → server frames vanish
  holdDown: boolean // server → phone frames wait in `held`
  held: (() => void)[]
}

test('a refused or lost vote does not stay highlighted, and the phone can vote again', async ({ browser }) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'quiz-e2e-'))
  writeSettings(dataDir, { language: 'en' })
  const srv = await startServer({ dataDir, webDir, port: 0, captive: false })
  const base = `http://127.0.0.1:${srv.port}`

  try {
    const host = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
    const phone = await (await browser.newContext({ ...iPhone })).newPage()
    const links: Link[] = []
    await phone.routeWebSocket(/\/ws(\?.*)?$/, (ws) => {
      const link: Link = { dropUp: false, holdDown: false, held: [] }
      links.push(link)
      const server = ws.connectToServer()
      ws.onMessage((m) => {
        if (!link.dropUp) server.send(m)
      })
      server.onMessage((m) => {
        if (link.holdDown) link.held.push(() => ws.send(m))
        else ws.send(m)
      })
    })
    const option = phone.getByTestId('option-b')
    const tappable = phone.locator('button[data-testid="option-b"]')

    await host.goto(`${base}/host`)
    const room = (await host.locator('.host-bar b').textContent())?.trim()
    await phone.goto(`${base}/play?room=${room}`)
    await phone.getByLabel('Your name').fill('Anna')
    await phone.getByRole('button', { name: 'Join', exact: true }).click()
    await expect(phone.getByRole('heading', { name: 'Anna' })).toBeVisible()
    await host.getByTestId('host-action-start').click()
    await host.getByTestId(`host-open-${ALL_MC}`).click()
    await host.getByTestId('host-action-options').click()
    await expect(tappable).toBeVisible()

    await test.step('1. a tap that arrives after answers closed is not shown as chosen', async () => {
      const link = links.at(-1)!
      link.holdDown = true // the phone has not heard yet that answers closed
      await host.getByTestId('host-action-close-answers').click()
      await expect.poll(() => srv.hub.state.current?.answersClosed).toBe(true)
      await option.click()
      await expect.poll(() => link.held.length).toBeGreaterThanOrEqual(2) // the closed view, then the refusal
      link.holdDown = false
      link.held.splice(0).forEach((send) => send())
      await expect(phone.getByText('Buzzers are closed')).toBeVisible()
      await expect(option).toHaveAttribute('data-mark', 'idle')
      expect(srv.hub.state.current!.picks).toEqual([])
    })

    await test.step('2. a vote lost on a dead link frees the options after the reconnect', async () => {
      await host.getByTestId('host-action-timer').click() // more time: answers reopen
      await expect(tappable).toBeVisible()
      await host.getByTestId('host-action-timer').click() // paused, so the countdown cannot close them mid-test
      const link = links.at(-1)!
      link.dropUp = link.holdDown = true // the link is dead but the socket still says open
      await option.click()
      await expect(option).toHaveAttribute('data-mark', 'mine')
      await expect.poll(() => links.length, { timeout: 15_000 }).toBe(2) // the phone noticed (no pong for 6 s) and reconnected
      await expect(tappable).toBeVisible()
      await expect(option).toHaveAttribute('data-mark', 'idle')
      expect(srv.hub.state.current!.picks).toEqual([])
      await option.click()
      await expect(phone.getByText('Locked in')).toBeVisible()
      expect(srv.hub.state.current!.picks.map((p) => p.optionId)).toEqual(['b'])
    })
  } finally {
    await srv.close()
    rmSync(dataDir, { recursive: true, force: true })
  }
})
