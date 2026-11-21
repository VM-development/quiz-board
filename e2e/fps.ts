import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'
import { startServer } from '../server/src/main'

/** Measures the glass frame rate in the installed Chrome (spec §9.6, §12.5): 10 s per page × resolution × tier. */
const root = fileURLToPath(new URL('..', import.meta.url))
const dataDir = mkdtempSync(join(tmpdir(), 'quiz-fps-'))
const srv = await startServer({ dataDir, webDir: join(root, 'web', 'dist'), port: 0, captive: false })
const base = `http://127.0.0.1:${srv.port}`
const browser = await chromium.launch({ channel: 'chrome', headless: false })

// page.evaluate callbacks run in the browser, so they reach window.__quizFrames themselves (no Node-side helpers)
type Frames = { reset(): void; stats(): { fps: number; p50: number; p95: number } }
type FramesWindow = { __quizFrames: Frames }

type Row = { page: string; res: string; tier: number; fps: number; p50: number; p95: number }
const rows: Row[] = []
const resolutions = [
  { name: '1080p', width: 1920, height: 1080 },
  { name: '4K', width: 3840, height: 2160 },
]

// A live game for the board cases. The server runs in this process, so its clock (performance.now()) is ours too and
// presses need no clock sync. The host and players talk over real sockets (Node's global WebSocket).
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
async function until(ok: () => boolean, what: string): Promise<void> {
  for (const end = Date.now() + 5000; !ok(); await sleep(20)) if (Date.now() > end) throw new Error(`timed out waiting for ${what}`)
}
async function socket(hello: object): Promise<WebSocket> {
  const ws = new WebSocket(`ws://127.0.0.1:${srv.port}/ws`)
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', reject, { once: true })
  })
  ws.send(JSON.stringify({ v: 1, ...hello }))
  return ws
}
const sockets: WebSocket[] = [] // host first, then the players
const hostCmd = (cmd: object) => sockets[0]!.send(JSON.stringify({ type: 'cmd', cmd }))
const state = () => srv.hub.state

async function startGame(): Promise<void> {
  sockets.push(await socket({ type: 'hello', role: 'host' }))
  for (const name of ['Anna', 'Ben', 'Chris']) {
    const ws = await socket({ type: 'hello', role: 'player', room: srv.hub.session.roomCode })
    ws.send(JSON.stringify({ type: 'join', name, color: '#ef4444' }))
    sockets.push(ws)
  }
  await until(() => state().players.length === 3, '3 players')
  hostCmd({ type: 'gameStart' })
  await until(() => state().phase === 'board', 'the grid')
}
async function openClueWithPills(): Promise<void> {
  const clueId = 'space-100'
  hostCmd({ type: 'open', clueId })
  await until(() => state().current?.clueId === clueId, 'the clue')
  hostCmd({ type: 'buzzOpen', leadMs: 0 })
  await until(() => srv.hub.buzzer.openAt !== null && performance.now() > srv.hub.buzzer.openAt + 50, 'buzzers open')
  for (const ws of sockets.slice(1)) {
    ws.send(JSON.stringify({ type: 'buzz', pressAt: performance.now(), uncertaintyMs: 0, seq: 1, clueId }))
    await sleep(40)
  }
  await until(() => state().current?.queue.length === 3 && !!state().current?.buzzLocked, '3 locked buzzes')
}

// Each case sets the server up once, then runs at every resolution and tier; `ready` is what the page must show first.
const cases: { name: string; path: string; setup?: () => Promise<void>; ready?: string }[] = [
  { name: '/style', path: '/style' },
  { name: '/board (lobby)', path: '/board' },
  { name: '/board (grid, 30 tiles)', path: '/board', setup: startGame, ready: '[data-testid^="tile-"] >> nth=24' },
  { name: '/board (clue, 3 buzz pills)', path: '/board', setup: openClueWithPills, ready: '[data-testid^="buzz-pill-"] >> nth=2' },
]

try {
  for (const c of cases) {
    await c.setup?.()
    for (const res of resolutions) {
      const ctx = await browser.newContext({ viewport: { width: res.width, height: res.height }, deviceScaleFactor: 1 })
      const page = await ctx.newPage()
      for (const tier of [3, 2, 1]) {
        await page.goto(`${base}${c.path}?fps=1&tier=${tier}`)
        await page.waitForFunction(() => !!(window as unknown as { __quizFrames?: unknown }).__quizFrames, undefined, { timeout: 10_000 })
        if (c.ready) await page.locator(c.ready).waitFor({ timeout: 10_000 })
        await page.waitForTimeout(2000) // settle
        await page.evaluate(() => (window as unknown as FramesWindow).__quizFrames.reset())
        await page.waitForTimeout(10_000)
        const s = await page.evaluate(() => (window as unknown as FramesWindow).__quizFrames.stats())
        rows.push({ page: c.name, res: res.name, tier, fps: s.fps, p50: s.p50, p95: s.p95 })
        console.log(`${c.name} ${res.name} tier ${tier}: ${s.fps.toFixed(1)} fps, p50 ${s.p50.toFixed(1)} ms, p95 ${s.p95.toFixed(1)} ms`)
      }
      await ctx.close()
    }
  }
} finally {
  for (const ws of sockets) ws.close()
  await browser.close()
  await srv.close()
  rmSync(dataDir, { recursive: true, force: true })
}

const ok = (r: Row) => r.p95 <= 20
const at1080 = rows.filter((r) => r.res === '1080p')
const summary = [
  at1080.every(ok)
    ? '- 1080p: every page holds p95 ≤ 20 ms at every tier.'
    : `- 1080p: over budget: ${at1080
        .filter((r) => !ok(r))
        .map((r) => `${r.page} tier ${r.tier}`)
        .join(', ')}.`,
  ...cases.map((c) => {
    const best = [3, 2, 1].find((t) => rows.some((r) => r.page === c.name && r.res === '4K' && r.tier === t && ok(r)))
    return `- 4K, ${c.name}: ${best ? `tier ${best} is the highest tier that holds 60 fps` : 'no tier holds 60 fps'}.`
  }),
].join('\n')

const table = [
  '| Page | Resolution | Tier | fps | p50 frame | p95 frame | 60 fps budget (p95 ≤ 20 ms) |',
  '|---|---|---|---|---|---|---|',
  ...rows.map(
    (r) => `| ${r.page} | ${r.res} | ${r.tier} | ${r.fps.toFixed(1)} | ${r.p50.toFixed(1)} ms | ${r.p95.toFixed(1)} ms | ${ok(r) ? 'yes' : 'NO'} |`,
  ),
].join('\n')
mkdirSync(join(root, 'docs', 'perf'), { recursive: true })
writeFileSync(
  join(root, 'docs', 'perf', 'glass-fps.md'),
  `# Glass frame rate (Chrome, ${new Date().toISOString().slice(0, 10)})\n\n` +
    `Measured by \`npm run fps\` in the installed Google Chrome, 10 s per row, viewport at deviceScaleFactor 1.\n` +
    `Headed Chrome on this Mac; numbers vary with the machine and what else is running.\n` +
    `The board cases after the lobby play the sample game live: the grid (25 clue tiles and 5 category tiles), then an open clue with 3 buzz pills injected over WebSocket.\n\n` +
    `${table}\n\n${summary}\n\n` +
    `## Safari\n\nOpen \`/style?fps=1\` and \`/board?fps=1\` in Safari and read the overlay (Safari can't be driven without enabling remote automation). Record the numbers here.\n`,
)
console.log(`\n${table}\n\n${summary}\n\nwritten to docs/perf/glass-fps.md`)
