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
const pages = ['/style', '/board']
const resolutions = [
  { name: '1080p', width: 1920, height: 1080 },
  { name: '4K', width: 3840, height: 2160 },
]

try {
  for (const res of resolutions) {
    const ctx = await browser.newContext({ viewport: { width: res.width, height: res.height }, deviceScaleFactor: 1 })
    const page = await ctx.newPage()
    for (const p of pages)
      for (const tier of [3, 2, 1]) {
        await page.goto(`${base}${p}?fps=1&tier=${tier}`)
        await page.waitForFunction(() => !!(window as unknown as { __quizFrames?: unknown }).__quizFrames, undefined, { timeout: 10_000 })
        await page.waitForTimeout(2000) // settle
        await page.evaluate(() => (window as unknown as FramesWindow).__quizFrames.reset())
        await page.waitForTimeout(10_000)
        const s = await page.evaluate(() => (window as unknown as FramesWindow).__quizFrames.stats())
        rows.push({ page: p, res: res.name, tier, fps: s.fps, p50: s.p50, p95: s.p95 })
        console.log(`${p} ${res.name} tier ${tier}: ${s.fps.toFixed(1)} fps, p50 ${s.p50.toFixed(1)} ms, p95 ${s.p95.toFixed(1)} ms`)
      }
    await ctx.close()
  }
} finally {
  await browser.close()
  await srv.close()
  rmSync(dataDir, { recursive: true, force: true })
}

const table = [
  '| Page | Resolution | Tier | fps | p50 frame | p95 frame | 60 fps budget (p95 ≤ 20 ms) |',
  '|---|---|---|---|---|---|---|',
  ...rows.map(
    (r) => `| ${r.page} | ${r.res} | ${r.tier} | ${r.fps.toFixed(1)} | ${r.p50.toFixed(1)} ms | ${r.p95.toFixed(1)} ms | ${r.p95 <= 20 ? 'yes' : 'NO'} |`,
  ),
].join('\n')
mkdirSync(join(root, 'docs', 'perf'), { recursive: true })
writeFileSync(
  join(root, 'docs', 'perf', 'glass-fps.md'),
  `# Glass frame rate (Chrome, ${new Date().toISOString().slice(0, 10)})\n\n` +
    `Measured by \`npm run fps\` in the installed Google Chrome, 10 s per row, viewport at deviceScaleFactor 1.\n` +
    `Headed Chrome on this Mac; numbers vary with the machine and what else is running.\n\n${table}\n\n` +
    `## Safari\n\nOpen \`/style?fps=1\` and \`/board?fps=1\` in Safari and read the overlay (Safari can't be driven without enabling remote automation). Record the numbers here.\n`,
)
console.log(`\n${table}\n\nwritten to docs/perf/glass-fps.md`)
