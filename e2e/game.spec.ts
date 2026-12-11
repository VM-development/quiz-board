import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { speedPoints } from '@quiz/shared'
import { startServer, type RunningServer } from '../server/src/main'
import { Store } from '../server/src/store'
import { iPhone, shooter, webDir, writeSettings } from './helpers'

/** A whole game in Chrome (spec §12.4): host, board and three phones against an in-process server. */

// sample game ids (shared/src/sample.ts)
const OPEN = 'space-100' // open, 100
const BUZZ_MC = 'space-400' // buzz & choose, 400, correct b («Сонце»)
const ALL_MC = 'space-200' // everyone answers, 200, correct b ("8")
const DD = 'animals-300' // Daily Double, open
const RESTART = 'food-100' // open, 100
const TIMER_SEC = 20 // sample default, used by speed scoring

const shot = shooter()

test('a full game: join, buzz race, both MC modes, Daily Double, undo, restart, final, podium', async ({ browser }) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'quiz-e2e-'))
  // the sample with mcSpeedScoring on, written before the first start (the hub then loads it instead of creating it).
  // graceMs 2000 (default 300): three Playwright clicks 120 ms apart across three browser contexts take longer than
  // 300 ms, and once the race locks the other phones swap the buzz button for "Ben is answering".
  const st = new Store(dataDir)
  st.ensureSample()
  const g = st.loadGame('sample')
  st.saveGame({ ...g, settings: { ...g.settings, mcSpeedScoring: true, graceMs: 2000, playedImage: 'images/planet.svg' } })
  st.close()
  writeSettings(dataDir, { language: 'en' })
  let srv: RunningServer = await startServer({ dataDir, webDir, port: 0, captive: false })
  const base = `http://127.0.0.1:${srv.port}`

  try {
    const host = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
    const board = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage()
    await host.goto(`${base}/host`)
    await board.goto(`${base}/board`)
    const room = (await host.locator('.host-bar b').textContent())?.trim()
    expect(room).toMatch(/^[A-Z]{4}$/)

    const names = ['Anna', 'Ben', 'Chris'] as const
    const phones: Page[] = []
    for (let i = 0; i < names.length; i++) phones.push(await (await browser.newContext({ ...iPhone })).newPage())
    const [anna, ben, chris] = phones as [Page, Page, Page]
    const id: Record<string, string> = {}
    const score = (page: Page, name: string) => page.getByTestId(`score-${id[name]}`)
    const expectScores = async (want: Record<string, number>) => {
      for (const [n, v] of Object.entries(want)) {
        await expect(score(board, n)).toHaveText(String(v))
        await expect(score(host, n)).toHaveText(String(v))
      }
    }
    const pillOrder = (page: Page) =>
      page.locator('[data-testid^="buzz-pill-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')!.slice('buzz-pill-'.length)))
    const armed = async (pages: Page[]) => {
      for (const p of pages) await expect(p.getByTestId('buzz-button')).toHaveClass(/\barmed\b/)
    }
    const status = (p: Page) => p.getByTestId('phone-status')

    await test.step('1. join', async () => {
      for (const [i, name] of names.entries()) {
        const p = phones[i]!
        await p.goto(`${base}/play?room=${room}`)
        // every phone here comes from 127.0.0.1, so from the second one on the server offers "Continue as Anna?"
        if (i > 0) await p.getByRole('button', { name: 'No, join as someone new' }).click()
        await p.getByLabel('Your name').fill(name)
        await p.locator('.swatch').nth(i).click()
        await p.getByRole('button', { name: 'Join', exact: true }).click()
        await expect(p.getByRole('heading', { name })).toBeVisible()
      }
      for (const name of names) {
        await expect(board.locator('.players')).toContainText(name)
        await expect(host.locator('main')).toContainText(name)
        id[name] = srv.hub.state.players.find((p) => p.name === name)!.id
      }
      await shot(board, 'board-lobby')
      await shot(host, 'host-lobby')
      await shot(anna, 'phone-lobby')
      await host.getByTestId('host-action-start').click()
      await expect(board.getByTestId(`tile-${OPEN}`)).toBeVisible()
    })

    await test.step('2. open clue with a buzz race', async () => {
      await host.getByTestId(`host-open-${OPEN}`).click()
      await expect(board.getByTestId('clue-card')).toBeVisible()
      await host.getByTestId('host-action-buzz').click()
      await expect(host.getByTestId('step-buzz')).toHaveAttribute('data-status', 'done')
      await expect(host.getByTestId('step-judge')).toHaveAttribute('data-status', 'current')
      await expect(host.getByTestId('step-reveal')).toHaveAttribute('data-status', 'todo')
      await armed(phones)
      await ben.getByTestId('buzz-button').click()
      await ben.waitForTimeout(120)
      await anna.getByTestId('buzz-button').click()
      await anna.waitForTimeout(120)
      await chris.getByTestId('buzz-button').click()
      const order = [id.Ben, id.Anna, id.Chris]
      await expect.poll(() => pillOrder(board)).toEqual(order)
      await expect.poll(() => pillOrder(host)).toEqual(order)
      await expect(status(anna)).toHaveText('Ben is answering') // locked
      await shot(board, 'board-buzz-pills')
      await shot(host, 'host-buzz-pills')
      await shot(anna, 'phone-buzz-locked')
      expect((await host.getByTestId(`judge-wrong-${id.Ben}`).boundingBox())!.height).toBeGreaterThanOrEqual(52) // the one who answers now gets large buttons
      expect((await host.getByTestId(`judge-wrong-${id.Anna}`).boundingBox())!.height).toBeLessThan(52)
      await host.getByTestId(`judge-wrong-${id.Ben}`).click()
      await expectScores({ Ben: -100 })
      await expect(status(ben)).toHaveText('Anna is answering')
      await host.getByTestId(`judge-correct-${id.Anna}`).click()
      await expectScores({ Anna: 100, Ben: -100, Chris: 0 })
      await host.getByTestId('host-action-close').click()
      await expect(board.getByTestId('clue-card')).toBeHidden()
      await expect(board.getByTestId(`tile-${OPEN}`).locator('img')).toBeVisible()
      await expect(board.getByTestId(`tile-${RESTART}`).locator('img')).toHaveCount(0) // not played yet
    })

    await test.step('3. buzz & choose with a wrong pick', async () => {
      await host.getByTestId(`host-open-${BUZZ_MC}`).click()
      await expect(board.getByTestId('clue-card')).toBeVisible()
      await host.getByTestId('host-action-buzz').click()
      await armed(phones)
      await chris.getByTestId('buzz-button').click()
      await chris.waitForTimeout(120)
      await anna.getByTestId('buzz-button').click()
      await expect.poll(() => pillOrder(board)).toEqual([id.Chris, id.Anna])
      await expect(status(anna)).toHaveText('Chris is answering')
      await host.getByTestId('host-action-options').click()
      await expect(chris.getByTestId('option-a')).toBeVisible()
      await expect(status(anna)).toHaveText('Chris is answering')
      await expect(status(ben)).toHaveText('Chris is answering')
      await chris.getByTestId('option-a').click() // wrong: «Проксима Центавра»
      await expect(board.getByTestId('option-a')).toHaveAttribute('data-mark', 'greyed') // struck through with an icon
      await expect(board.getByTestId('option-a').locator('.g-icon')).toBeVisible()
      await expect(anna.getByTestId('option-b')).toBeVisible()
      await shot(board, 'board-buzzchoose-wrong')
      await shot(anna, 'phone-buzzchoose-options')
      await anna.getByTestId('option-b').click()
      await expectScores({ Anna: 500, Ben: -100, Chris: -400 })
      await host.getByTestId('host-action-close').click()
      await expect(board.getByTestId('clue-card')).toBeHidden()
    })

    let annaPts = 0
    let benPts = 0
    await test.step('4. everyone answers with speed scoring', async () => {
      await host.getByTestId(`host-open-${ALL_MC}`).click()
      await expect(board.getByTestId('clue-card')).toBeVisible()
      await host.getByTestId('host-action-options').click()
      for (const p of phones) await expect(p.getByTestId('option-b')).toBeVisible()
      await anna.getByTestId('option-b').click()
      await chris.getByTestId('option-a').click() // wrong
      await ben.waitForTimeout(1500) // slow enough to lose speed points
      await ben.getByTestId('option-b').click()
      await expect(board.getByTestId('answered-count')).toHaveText('3/3 answered')
      await expect(host.getByTestId('host-action-close-answers')).toBeDisabled() // closed by itself
      await shot(board, 'board-everyone-answered')
      await shot(anna, 'phone-everyone-lockedin')
      expect(srv.hub.state.current?.answersClosed).toBe(true)
      await host.getByTestId('host-action-reveal').click()
      // who was right and who was wrong, next to each player; no list of names with answer times
      await expect(board.getByTestId(`mark-${id.Anna}`)).toHaveText('✓')
      await expect(board.getByTestId(`mark-${id.Ben}`)).toHaveText('✓')
      await expect(board.getByTestId(`mark-${id.Chris}`)).toHaveText('✗')
      await expect(board.locator('.b-speed')).toHaveCount(0)
      await shot(board, 'board-everyone-revealed')
      await shot(host, 'host-everyone-picks')
      const picks = srv.hub.state.current!.picks
      annaPts = speedPoints(200, picks.find((p) => p.playerId === id.Anna)!.elapsedMs, TIMER_SEC)
      benPts = speedPoints(200, picks.find((p) => p.playerId === id.Ben)!.elapsedMs, TIMER_SEC)
      expect(benPts).toBeLessThan(200)
      expect(annaPts).toBeGreaterThanOrEqual(benPts)
      await expectScores({ Anna: 500 + annaPts, Ben: -100 + benPts, Chris: -400 })
      await host.getByTestId('host-action-close').click()
      await expect(board.getByTestId('clue-card')).toBeHidden()
    })

    const annaAfter4 = 500 + annaPts
    const benBefore = -100 + benPts
    await test.step('5. Daily Double', async () => {
      await host.getByTestId(`host-open-${DD}`).click()
      await host.getByTestId(`dd-player-${id.Ben}`).click()
      await expect(ben.getByTestId('wager-input')).toBeVisible()
      await expect(status(anna)).toHaveText('Ben is answering')
      await expect(board.getByRole('dialog', { name: 'Daily Double' })).toBeVisible()
      await board.waitForTimeout(500) // the board is mid view-transition
      await shot(board, 'board-dd-splash')
      await shot(ben, 'phone-dd-wager')
      await ben.getByTestId('wager-input').fill('200')
      await ben.getByTestId('wager-submit').click()
      await expect(host.getByTestId('host-action-dd-confirm')).toBeEnabled()
      await shot(host, 'host-dd-confirm')
      await host.getByTestId('host-action-dd-confirm').click()
      await expect(status(ben)).toHaveText('Answer out loud')
      await host.getByTestId(`judge-correct-${id.Ben}`).click()
      await expectScores({ Ben: benBefore + 200 })
    })

    await test.step('6. undo', async () => {
      await host.locator('body').focus()
      await host.keyboard.press('z')
      await expectScores({ Anna: annaAfter4, Ben: benBefore, Chris: -400 })
      expect(srv.hub.state.current?.judgments[id.Ben]).toBeUndefined()
      await host.getByTestId('host-action-close').click()
      await expect(board.getByTestId('clue-card')).toBeHidden()
    })

    await test.step('7. server restart mid-clue', async () => {
      await host.getByTestId(`host-open-${RESTART}`).click()
      await host.getByTestId('host-action-buzz').click()
      await armed([anna])
      await anna.getByTestId('buzz-button').click()
      await expect(status(ben)).toHaveText('Anna is answering') // locked, on disk
      const port = srv.port
      await srv.close()
      await expect(ben.getByText('Reconnecting…')).toBeVisible()
      srv = await startServer({ dataDir, webDir, port, captive: false })
      await expect.poll(() => srv.hub.connectedIds().length, { timeout: 15_000 }).toBe(3)
      for (const p of [ben, chris]) await expect(status(p)).toHaveText('Anna is answering', { timeout: 15_000 })
      await expect(status(anna)).toHaveText("You're answering", { timeout: 15_000 })
      await expect(ben.getByText('Reconnecting…')).toBeHidden()
      await shot(ben, 'phone-reconnected')
      await expect.poll(() => pillOrder(host), { timeout: 15_000 }).toEqual([id.Anna])
      await expect.poll(() => pillOrder(board)).toEqual([id.Anna])
      await expect(host.locator('.h-queue h2')).not.toContainText('open') // buzzers came back closed
      expect(srv.hub.state.current?.buzzOpen).toBe(false)
      await host.getByTestId(`judge-correct-${id.Anna}`).click()
      await expectScores({ Anna: annaAfter4 + 100, Ben: benBefore, Chris: -400 })
      await host.getByTestId('host-action-close').click()
      await expect(board.getByTestId('clue-card')).toBeHidden()
    })

    const annaFinal = annaAfter4 + 100
    await test.step('8. final round', async () => {
      await host.getByTestId('host-action-final-start').click()
      await expect(status(chris)).toHaveText('Watching the final') // 0 or less: not eligible
      for (const [p, w] of [
        [anna, 300],
        [ben, 50],
      ] as const) {
        await expect(p.getByTestId('wager-input')).toBeVisible()
        if (p === anna) await shot(anna, 'phone-final-wager-form')
        await p.getByTestId('wager-input').fill(String(w))
        await p.getByTestId('wager-submit').click()
        await expect(status(p)).toHaveText('Wager locked in')
      }
      await expect(board.getByText('2/2 locked in')).toBeVisible()
      await shot(board, 'board-final-wagers-locked')
      await host.getByTestId('host-action-final-question').click()
      for (const [p, a] of [
        [anna, 'Alexander Graham Bell'],
        [ben, 'Thomas Edison'],
      ] as const) {
        await p.getByTestId('final-answer-input').fill(a)
        await p.getByTestId('final-answer-submit').click()
        await expect(status(p)).toHaveText('Answer locked in')
      }
      await expect(host.locator('.h-final .h-clue-head')).toContainText('answers closed') // closed by itself
      expect(srv.hub.state.final?.closed).toBe(true)
      for (const [n, ok] of [
        ['Anna', true],
        ['Ben', false],
      ] as const) {
        await host.getByTestId(`final-reveal-answer-${id[n]}`).click()
        await host.getByTestId(`final-reveal-wager-${id[n]}`).click()
        await host.getByTestId(`final-mark-${id[n]}-${ok ? 'correct' : 'wrong'}`).click()
      }
      await expect(board.locator('.b-final-cards')).toContainText('Alexander Graham Bell')
      await shot(board, 'board-final-reveal')
      await shot(host, 'host-final-panel')
      await expectScores({ Anna: annaFinal + 300, Ben: benBefore - 50, Chris: -400 })
    })

    await test.step('9. podium', async () => {
      await host.getByTestId('host-action-podium').click()
      const podium = board.getByTestId('podium')
      await expect(podium).toBeVisible()
      await shot(board, 'board-podium')
      await expect(podium.locator('.b-row').first()).toContainText('Anna') // sorted by score, the winner on top
      await expect(podium.locator('.b-row').first()).toHaveAttribute('data-winner', '')
      await expect(podium.getByTestId(`score-${id.Anna}`)).toHaveText(String(annaFinal + 300))
    })
  } finally {
    await srv.close()
    rmSync(dataDir, { recursive: true, force: true })
  }
})
