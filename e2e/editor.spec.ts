import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Locator } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { referencedImages, type Game, type GameSummary } from '@quiz/shared'
import { startServer, type RunningServer } from '../server/src/main'
import { iPhone, root, shooter, webDir, writeSettings } from './helpers'

/** The editor end to end (spec §8, §11.3): build a game with an image and MC in the host's editor, play it, round-trip it as a zip. */

const shot = shooter()
const TITLE = 'E2E Quiz'
const PICTURE = join(root, 'docs/screens/m5/e2e/01-board-lobby.png') // 1920×1080 PNG

const imgSize = (img: Locator) => img.evaluate((e: HTMLImageElement) => ({ w: e.naturalWidth, h: e.naturalHeight }))

test('build a game with images and MC in the editor, play it, round-trip it through zip export/import', async ({ browser }) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'quiz-e2e-'))
  writeSettings(dataDir, { language: 'en' })
  const srv: RunningServer = await startServer({ dataDir, webDir, port: 0, captive: false })
  const base = `http://127.0.0.1:${srv.port}`
  // GETs only: loopback needs no PIN, and only non-GET requests need an Origin header
  const get = (path: string) => fetch(`${base}${path}`).then((r) => (expect(r.ok, path).toBe(true), r))
  const api = {
    games: () => get('/api/games').then((r) => r.json() as Promise<{ games: GameSummary[]; activeId: string }>),
    game: (id: string) => get(`/api/games/${id}`).then((r) => r.json() as Promise<Game>),
    image: (id: string, ref: string) => get(`/games/${id}/${ref}`).then(async (r) => new Uint8Array(await r.arrayBuffer())),
  }

  try {
    const host = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })).newPage()
    const board = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage()
    host.on('dialog', (d) => {
      if (d.type() === 'prompt') void d.accept(TITLE)
      else if (d.message().startsWith('Open the new game now')) void d.dismiss() // opened below with its own Open button
      else void d.accept()
    })
    await host.goto(`${base}/host`)
    await board.goto(`${base}/board`)
    const saved = () => expect(host.getByTestId('editor-save-status')).toHaveText('Saved')

    let id = ''
    let c1 = ''
    let c2 = ''
    await test.step('1. create and open "E2E Quiz" in the library', async () => {
      await host.getByTestId('tab-library').click()
      await host.getByTestId('lib-new').click()
      await expect(host.locator('.lib-list')).toContainText(TITLE)
      id = (await api.games()).games.find((g) => g.title === TITLE)!.id
      await expect(host.getByTestId(`lib-row-${id}`)).toContainText('25 clues')
      await host.getByTestId(`lib-open-${id}`).click()
      await expect(host.getByTestId(`lib-row-${id}`)).toContainText('On the board now')
      expect((await api.games()).activeId).toBe(id)
      await shot(host, 'host-library')
      const g = await api.game(id)
      c1 = g.rounds[0]!.categories[0]!.clues[0]!.id
      c2 = g.rounds[0]!.categories[0]!.clues[1]!.id
    })

    await test.step('2. edit: category, image clue, MC clue, final', async () => {
      await host.getByTestId('tab-edit').click()
      await expect(host.getByTestId('editor-title')).toHaveValue(TITLE)
      await expect(host.getByTestId('editor-problems')).toHaveText('! 25 clues with problems')
      await host.getByTestId('editor-category-0').fill('Pictures')

      // clue 1: open, with a question image
      await expect(host.getByTestId(`editor-warn-${c1}`)).toBeVisible()
      await host.getByTestId(`editor-tile-${c1}`).click()
      const panel = host.getByTestId('clue-editor')
      await panel.getByLabel('Question', { exact: true }).fill('Which screen is this?')
      await panel.getByLabel('Answer', { exact: true }).fill('The board lobby')
      await expect(host.getByTestId(`editor-warn-${c1}`)).toBeHidden()
      const qImage = panel.getByRole('group', { name: 'Question image' })
      await qImage.locator('input[type=file]').setInputFiles(PICTURE)
      const thumb = qImage.locator('img')
      await expect(thumb).toBeVisible()
      await expect.poll(async () => (await imgSize(thumb)).w).toBeGreaterThan(0)
      const size = await imgSize(thumb)
      expect(Math.max(size.w, size.h)).toBeLessThanOrEqual(1920)
      await saved()
      await expect.poll(async () => (await api.game(id)).rounds[0]!.categories[0]!.clues[0]!.question.image).toMatch(/^images\/[0-9a-f]{12}\.webp$/)
      await shot(host, 'editor-image-clue')

      // clue 2: multiple choice, 3 options, B correct, everyone answers
      await expect(host.getByTestId(`editor-warn-${c2}`)).toBeVisible()
      await host.getByTestId(`editor-tile-${c2}`).click()
      await panel.getByLabel('Question', { exact: true }).fill('Which planet is the largest?')
      await panel.getByLabel('Multiple choice').check()
      await expect(host.getByTestId(`editor-warn-${c2}`)).toHaveText('! 1') // options are empty
      await panel.getByRole('button', { name: 'Remove option D' }).click()
      for (const [letter, text] of [
        ['A', 'Mars'],
        ['B', 'Jupiter'],
        ['C', 'Venus'],
      ])
        await panel.getByLabel(`Option ${letter}`, { exact: true }).fill(text)
      await panel.getByRole('radio', { name: 'B is correct' }).check()
      await panel.getByLabel('Mode').selectOption('all')
      await expect(host.getByTestId(`editor-warn-${c2}`)).toBeHidden()
      await panel.evaluate((e) => e.scrollIntoView()) // the tiles and the options in one shot
      await host.waitForTimeout(500) // the tiles repaint after the scroll
      await shot(host, 'editor-mc-clue')

      // the final: open
      await host.getByTestId('editor-add-final').click()
      await expect(host.getByTestId('editor-warn-final')).toBeVisible()
      const final = host.getByTestId('final-editor')
      await final.getByLabel('Category').fill('Inventors')
      await final.getByLabel('Question', { exact: true }).fill('Who patented the telephone in 1876?')
      await final.getByLabel('Answer', { exact: true }).fill('Alexander Graham Bell')
      await expect(host.getByTestId('editor-warn-final')).toBeHidden()
      await expect(host.getByTestId('editor-problems')).toHaveText('! 23 clues with problems') // the 23 untouched clues
      await saved()
      await shot(host, 'editor-final')

      await expect
        .poll(async () => {
          const g = await api.game(id)
          const cat = g.rounds[0]!.categories[0]!
          const mc = cat.clues[1]!
          return [cat.name, mc.kind, mc.options?.map((o) => o.text), mc.correctOptionId, mc.choiceMode, g.final?.answer.text]
        })
        .toEqual(['Pictures', 'choice', ['Mars', 'Jupiter', 'Venus'], 'b', 'all', 'Alexander Graham Bell'])
    })

    await test.step('3. play: the image on the board, an everyone-answers MC', async () => {
      const room = (await host.locator('.host-bar b').textContent())?.trim()
      const phone = await (await browser.newContext({ ...iPhone })).newPage()
      await phone.goto(`${base}/play?room=${room}`)
      await phone.getByLabel('Your name').fill('Anna')
      await phone.locator('.swatch').first().click()
      await phone.getByRole('button', { name: 'Join', exact: true }).click()
      await expect(phone.getByRole('heading', { name: 'Anna' })).toBeVisible()
      const anna = srv.hub.state.players.find((p) => p.name === 'Anna')!.id

      await host.getByTestId('tab-play').click()
      await host.getByTestId('host-action-start').click()
      await host.getByTestId('host-start-anyway').click() // the 23 blank clues
      await expect(board.getByText('Pictures')).toBeVisible()

      await host.getByTestId(`host-open-${c1}`).click()
      const card = board.getByTestId('clue-card')
      await expect(card).toContainText('Which screen is this?')
      const img = card.locator('img')
      await expect(img).toBeVisible()
      await expect.poll(async () => (await imgSize(img)).w).toBeGreaterThan(0)
      await board.waitForTimeout(500) // the card is mid view-transition
      await shot(board, 'board-image-clue')
      await host.getByTestId('host-action-close').click()
      await expect(card).toBeHidden()

      await host.getByTestId(`host-open-${c2}`).click()
      await expect(card).toBeVisible()
      await host.getByTestId('host-action-options').click()
      await phone.getByTestId('option-b').click()
      await expect(board.getByTestId('answered-count')).toHaveText('1/1 answered')
      await host.getByTestId('host-action-reveal').click()
      await expect(board.getByTestId(`score-${anna}`)).toHaveText('200')
      await expect(host.getByTestId(`score-${anna}`)).toHaveText('200')
      await shot(board, 'board-mc-revealed')
      await host.getByTestId('host-action-close').click()
      await expect(card).toBeHidden()
    })

    await test.step('4. export, delete, import: the same game and images', async () => {
      await host.getByTestId('tab-library').click()
      const [download] = await Promise.all([host.waitForEvent('download'), host.getByTestId(`lib-menu-${id}`).click().then(() => host.getByTestId(`lib-export-${id}`).click())])
      expect(download.suggestedFilename()).toBe(`${TITLE}.quizboard.zip`)
      const zipPath = join(dataDir, 'export.quizboard.zip')
      await download.saveAs(zipPath)
      const zip = unzipSync(readFileSync(zipPath))
      const exported = JSON.parse(strFromU8(zip['game.json']!)) as Game
      expect(exported).toEqual(await api.game(id))
      const refs = referencedImages(exported)
      expect(refs).toHaveLength(1)
      const before = new Map<string, Uint8Array>()
      for (const ref of refs) {
        before.set(ref, await api.image(id, ref))
        expect(zip[ref]).toEqual(before.get(ref))
      }

      // opening another game needs the lobby or the podium
      await expect(host.getByTestId('lib-open-sample')).toBeDisabled()
      await host.getByTestId('tab-play').click() // "Start over" lives with the game, not in the library
      await host.getByTestId('host-start-over').click()
      await host.getByTestId('tab-library').click()
      await expect(host.getByTestId('lib-open-sample')).toBeEnabled()
      await host.getByTestId('lib-open-sample').click()
      await expect(host.getByTestId('lib-row-sample')).toContainText('On the board now')
      await host.getByTestId(`lib-menu-${id}`).click()
      await host.getByTestId(`lib-delete-${id}`).click()
      await expect(host.getByTestId(`lib-row-${id}`)).toBeHidden()
      expect((await api.games()).games.map((g) => g.id)).not.toContain(id)

      await host.getByTestId('lib-import').setInputFiles(zipPath)
      await expect(host.getByTestId(`lib-row-${id}`)).toContainText(TITLE) // the id was free again, so it is kept
      expect(await api.game(id)).toEqual(exported)
      for (const ref of refs) expect(await api.image(id, ref)).toEqual(before.get(ref))
      await shot(host, 'host-library-imported')
    })
  } finally {
    await srv.close()
    rmSync(dataDir, { recursive: true, force: true })
  }
})

test('an editor holding an older copy does not overwrite a newer save: it takes the new copy and says so', async ({ browser }) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'quiz-e2e-'))
  writeSettings(dataDir, { language: 'en' })
  const srv: RunningServer = await startServer({ dataDir, webDir, port: 0, captive: false })
  try {
    const host = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
    await host.goto(`http://127.0.0.1:${srv.port}/host`)
    await host.getByTestId('tab-edit').click()
    const title = host.getByTestId('editor-title')
    await expect(title).toBeVisible()
    // another window saves while this one has an unsaved edit (so it does not take the server's copy)
    await title.fill('Mine')
    expect(srv.hub.setGame({ ...srv.hub.game, title: 'Other window' })).toBeNull()
    await expect(host.getByTestId('editor-stale')).toBeVisible()
    await expect(title).toHaveValue('Other window')
    expect(srv.hub.game.title).toBe('Other window')
    // the next edit is based on the fresh copy and saves
    await title.fill('Mine again')
    await expect.poll(() => srv.hub.game.title).toBe('Mine again')
    await expect(host.getByTestId('editor-stale')).toHaveCount(0)
  } finally {
    await srv.close()
    rmSync(dataDir, { recursive: true, force: true })
  }
})

test('a library game is edited without putting it on the board', async ({ browser }) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'quiz-e2e-'))
  writeSettings(dataDir, { language: 'en' })
  const srv: RunningServer = await startServer({ dataDir, webDir, port: 0, captive: false })
  try {
    const other = srv.store.duplicateGame('sample', 'Second quiz')
    const host = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
    await host.goto(`http://127.0.0.1:${srv.port}/host`)
    await host.getByTestId('tab-library').click()
    await host.getByTestId(`lib-edit-${other}`).click()
    await expect(host.getByTestId('editor-other')).toBeVisible()
    const title = host.getByTestId('editor-title')
    await expect(title).toHaveValue('Second quiz')
    await shot(host, 'edit-library-game')
    await title.fill('Second quiz, edited')
    await expect.poll(() => srv.store.loadGame(other).title).toBe('Second quiz, edited')
    expect(srv.hub.activeId()).toBe('sample') // the board did not switch
    // back to the game on the board
    await host.getByTestId('editor-back').click()
    await expect(host.getByTestId('editor-other')).toHaveCount(0)
    await expect(title).toHaveValue(srv.hub.game.title)
    // "Edit" on the active game is the normal editor
    await host.getByTestId('tab-library').click()
    await host.getByTestId('lib-edit-sample').click()
    await expect(title).toHaveValue(srv.hub.game.title)
    await expect(host.getByTestId('editor-other')).toHaveCount(0)
  } finally {
    await srv.close()
    rmSync(dataDir, { recursive: true, force: true })
  }
})

test('an unsaved edit survives another window switching the board to a different game', async ({ browser }) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'quiz-e2e-'))
  writeSettings(dataDir, { language: 'en' })
  const srv: RunningServer = await startServer({ dataDir, webDir, port: 0, captive: false })
  try {
    const other = srv.store.duplicateGame('sample', 'Second quiz')
    const host = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
    await host.goto(`http://127.0.0.1:${srv.port}/host`)
    await host.getByTestId('tab-edit').click()
    const title = host.getByTestId('editor-title')
    await title.fill('Mine') // not saved yet: the autosave waits 500 ms
    expect(srv.hub.openGame(other)).toBeNull() // another host window opens a different game
    await expect(title).toHaveValue('Second quiz')
    await expect.poll(() => srv.store.loadGame('sample').title).toBe('Mine')
    await expect(host.getByTestId('editor-stale')).toHaveCount(0)
    // and the first edit of the new game saves
    await title.fill('Second quiz, edited')
    await expect.poll(() => srv.hub.game.title).toBe('Second quiz, edited')
    await expect(host.getByTestId('editor-stale')).toHaveCount(0)
  } finally {
    await srv.close()
    rmSync(dataDir, { recursive: true, force: true })
  }
})
