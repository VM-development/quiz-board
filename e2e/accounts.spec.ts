import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { startServer } from '../server/src/main'
import { iPhone, shooter, webDir } from './helpers'

/** Accounts on: invite, sign up, two hosts live at once, sign out and in again. Chrome resolves *.localhost to this Mac. */

const shot = shooter()
const PASS = 'correct horse'

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, () => {
      const { port } = s.address() as { port: number }
      s.close(() => resolve(port))
    })
  })

const desktop = async (browser: Browser) => (await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' })).newPage()
async function signUp(page: Page, link: string, name: string) {
  await page.goto(link)
  await page.getByTestId('invite-name').fill(name)
  await page.getByTestId('invite-password').fill(PASS)
  await page.getByTestId('invite-submit').click()
  await expect(page.getByTestId('host-me')).toHaveText(name)
}
const roomOf = async (page: Page) => (await page.getByTestId('host-room').textContent())!.trim()

test('accounts: the admin invites a second host, both run a lobby at once, and signing out closes the host screen', async ({ browser }) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'quiz-e2e-'))
  const port = await freePort()
  const site = `http://quiz.localhost:${port}`
  const srv = await startServer({ dataDir, webDir, port, captive: false, publicUrl: site, accounts: true })
  try {
    // nobody is signed in: the host screen asks for a name and a password
    const stranger = await desktop(browser)
    await stranger.goto(`${site}/host`)
    await expect(stranger.getByTestId('signin-name')).toBeVisible()

    // the start-up link creates the admin
    const admin = await desktop(browser)
    await signUp(admin, srv.adminInvite!, 'Olena')
    await shot(admin, 'accounts-admin-lobby')
    const adminRoom = await roomOf(admin)
    expect(adminRoom).toMatch(/^[A-Z]{6}$/)

    // the admin makes an invite; the link is shown once in a prompt
    let link = ''
    admin.once('dialog', async (d) => {
      link = d.defaultValue()
      await d.accept()
    })
    await admin.getByTestId('host-me').click() // the account menu
    await admin.getByTestId('host-invite').click()
    await expect.poll(() => link).toContain(`${site}/invite/`)

    const ben = await desktop(browser)
    await signUp(ben, link, 'Ben')
    await expect(ben.getByTestId('host-invite')).toHaveCount(0) // not an admin
    const benRoom = await roomOf(ben)
    expect(benRoom).not.toBe(adminRoom)

    // a used invite is dead
    const late = await desktop(browser)
    await late.goto(link)
    await expect(late.getByTestId('invite-dead')).toBeVisible()

    // a new host's screens are Ukrainian until they choose otherwise; the choice is theirs alone
    await ben.getByTestId('host-settings-toggle').click() // settings are folded
    await ben.getByTestId('host-language').selectOption('en')
    await expect(ben.getByTestId('host-signout')).toHaveText('Sign out')
    await expect(admin.getByTestId('host-signout')).not.toHaveText('Sign out')

    // a phone joins Ben's room and shows up only on Ben's host screen
    const phone = await (await browser.newContext({ ...iPhone, locale: 'en-US' })).newPage()
    await phone.goto(`${site}/play?room=${benRoom}`)
    await phone.getByLabel('Your name').fill('Anna')
    await phone.getByRole('button', { name: 'Join', exact: true }).click()
    await expect(ben.getByText('Anna').first()).toBeVisible()
    await expect(admin.getByText('Anna')).toHaveCount(0)

    // Ben's board, opened from the link on his host screen, shows his join address
    const board = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage()
    await board.goto(`${site}${await ben.getByTestId('host-open-board').getAttribute('href')}`)
    await expect(board.getByText(`${site}/play?room=${benRoom}`)).toBeVisible()

    // a new room code sends the phone away and changes the board link
    ben.once('dialog', (d) => void d.accept())
    await ben.getByTestId('host-new-room').click()
    await expect.poll(() => roomOf(ben)).not.toBe(benRoom)

    // sign out, then back in with the password
    await ben.getByTestId('host-me').click()
    await ben.getByTestId('host-signout').click()
    await expect(ben.getByTestId('signin-name')).toBeVisible()
    await ben.getByTestId('signin-name').fill('ben')
    await ben.getByTestId('signin-password').fill('wrong password')
    await ben.getByTestId('signin-submit').click()
    await expect(ben.getByRole('alert')).toBeVisible()
    await ben.waitForTimeout(5100) // the name is locked for 5 s after a wrong password
    await ben.getByTestId('signin-password').fill(PASS)
    await ben.getByTestId('signin-submit').click()
    await expect(ben.getByTestId('host-me')).toHaveText('Ben')
  } finally {
    await srv.close()
    rmSync(dataDir, { recursive: true, force: true })
  }
})
