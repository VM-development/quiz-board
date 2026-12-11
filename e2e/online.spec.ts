import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { startServer } from '../server/src/main'
import { iPhone, webDir, writeSettings } from './helpers'

/** Online mode (PUBLIC_URL): the app is reached by a hostname, as behind a tunnel. Chrome resolves *.localhost to this Mac. */

const PASS = 'quiz-night-pass'

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, () => {
      const { port } = s.address() as { port: number }
      s.close(() => resolve(port))
    })
  })

test('online: the quiz Mac itself needs the host password, the board shows the public link, a phone joins through it', async ({ browser }) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'quiz-e2e-'))
  writeSettings(dataDir, { language: 'en', hostPin: PASS, wifi: { ssid: 'Home', password: 'pw' } })
  const port = await freePort()
  const publicUrl = `http://quiz.localhost:${port}`
  const srv = await startServer({ dataDir, webDir, port, captive: false, publicUrl })

  try {
    const host = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
    await host.goto(`http://localhost:${port}/host`)
    const password = host.locator('input[type="password"]') // the prompt comes before the server says which language to use
    await password.fill(PASS)
    await password.press('Enter')
    const room = (await host.getByTestId('host-room').textContent())?.trim()
    expect(room).toBe(srv.hub.session.roomCode)

    const board = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage()
    await board.goto(`${publicUrl}/board`)
    await expect(board.getByText(`${publicUrl}/play?room=${room}`)).toBeVisible()
    await expect(board.getByTestId('lobby-wifi')).toHaveCount(0)
    await expect(board.locator('.tip')).toHaveCount(0) // no "airplane mode, then Wi-Fi" advice for remote players

    const phone = await (await browser.newContext({ ...iPhone })).newPage()
    await phone.goto(`${publicUrl}/play?room=${room}`)
    await phone.getByLabel('Your name').fill('Anna')
    await phone.getByRole('button', { name: 'Join', exact: true }).click()
    await expect(phone.getByRole('heading', { name: 'Anna' })).toBeVisible()
    await expect(host.getByText('Anna').first()).toBeVisible()
  } finally {
    await srv.close()
    rmSync(dataDir, { recursive: true, force: true })
  }
})
