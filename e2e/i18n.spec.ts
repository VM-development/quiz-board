import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { startServer, type RunningServer } from '../server/src/main'
import { iPhone, shooter, webDir, writeSettings } from './helpers'

/** Language (spec part 5): a fresh data dir is Ukrainian everywhere; the host switches to English in the lobby and every screen follows live; the switch locks once the game starts. */

const shot = shooter()
const SSID = 'QuizNet'
const PASSWORD = 'tea-and-cake'

test('Ukrainian by default with Wi-Fi as text; switching to English in the lobby reaches board and phone; locked after start', async ({ browser }) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'quiz-e2e-'))
  writeSettings(dataDir, { wifi: { ssid: SSID, password: PASSWORD } }) // no language: the default applies
  const srv: RunningServer = await startServer({ dataDir, webDir, port: 0, captive: false })
  const base = `http://127.0.0.1:${srv.port}`

  try {
    const host = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
    const board = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage()
    const phone = await (await browser.newContext({ ...iPhone })).newPage()
    const lang = (p: Page) => p.evaluate(() => document.documentElement.lang)
    const wifiLines = board.getByTestId('lobby-wifi').locator('.lobby-wifi-line')
    const language = host.getByTestId('host-language')

    await test.step('1. Ukrainian: board lobby with the Wi-Fi name and password, host, phone', async () => {
      await host.goto(`${base}/host`)
      await host.getByTestId('host-settings-toggle').click() // settings are folded; the fold stays open for the rest of the test
      await board.goto(`${base}/board`)
      await expect(board.locator('.lobby-title')).toHaveText('Вікторина')
      await expect(board.locator('.lobby .tip')).toHaveText('Увімкніть режим польоту → увімкніть Wi-Fi → скануйте код')
      await expect(wifiLines).toHaveText([`Wi-Fi: ${SSID}`, `Пароль: ${PASSWORD}`])
      await expect(board.getByTestId('lobby-wifi')).toContainText('Підключіться до Wi-Fi')
      expect(await lang(board)).toBe('uk')
      await expect(host.getByRole('heading', { name: 'Налаштування' })).toBeVisible()
      await expect(language).toHaveValue('uk')
      await expect(language).toBeEnabled()

      const room = (await host.locator('.host-bar b').textContent())?.trim()
      await phone.goto(`${base}/play?room=${room}`)
      await expect(phone.getByRole('heading', { name: 'Приєднатися до гри' })).toBeVisible()
      await phone.getByLabel("Ваше ім'я").fill('Олена')
      await phone.locator('.swatch').first().click()
      await phone.getByRole('button', { name: 'Увійти', exact: true }).click()
      await expect(phone.getByRole('heading', { name: 'Олена' })).toBeVisible()
      await expect(phone.getByText('Ви в грі')).toBeVisible()
      expect(await lang(phone)).toBe('uk')
      await expect(board.locator('.players')).toContainText('Олена')
      await shot(board, 'board-lobby-uk')
      await shot(phone, 'phone-lobby-uk')
    })

    await test.step('2. the host picks English: board and phone switch without a reload', async () => {
      // a reload would drop these markers
      for (const p of [board, phone]) await p.evaluate(() => ((window as unknown as { stay: number }).stay = 1))
      await language.selectOption('en')
      await expect(board.locator('.lobby-title')).toHaveText('Quiz Board')
      await expect(wifiLines).toHaveText([`Wi-Fi: ${SSID}`, `Password: ${PASSWORD}`])
      await expect(board.getByTestId('lobby-wifi')).toContainText('Join the Wi-Fi')
      await expect(phone.getByText("You're in")).toBeVisible()
      await expect(host.getByRole('heading', { name: 'Settings' })).toBeVisible()
      await expect(language).toHaveValue('en')
      for (const p of [board, phone]) {
        expect(await lang(p)).toBe('en')
        expect(await p.evaluate(() => (window as unknown as { stay?: number }).stay)).toBe(1)
      }
      await shot(board, 'board-lobby-en')
      await shot(phone, 'phone-lobby-en')
    })

    await test.step('3. after Start game the language select is locked', async () => {
      await host.getByTestId('host-action-start').click()
      await expect(board.getByTestId('tile-space-100')).toBeVisible()
      await expect(language).toBeDisabled()
      await expect(language).toHaveValue('en')
      await expect(host.getByText('Can be changed before the game')).toBeVisible()
      await shot(host, 'host-language-locked')
    })
  } finally {
    await srv.close()
    rmSync(dataDir, { recursive: true, force: true })
  }
})
