import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

const root = fileURLToPath(new URL('../../', import.meta.url))
const built = existsSync(join(root, 'web', 'dist', 'index.html'))
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number }
      s.close(() => resolve(port))
    })
  })

const portIsFree = (port: number) =>
  new Promise<boolean>((resolve) => {
    const s = createServer()
    s.once('error', () => resolve(false))
    s.listen(port, () => s.close(() => resolve(true)))
  })

interface Run {
  child: ChildProcess
  out: () => string
  pids: () => number[]
  exited: Promise<number | null>
}

const runs: Run[] = []
const dirs: string[] = []

function launch(dataDir: string, port: number): Run {
  const child = spawn('bash', [join(root, 'Start Quiz.command')], {
    env: { ...process.env, QUIZ_NO_OPEN: '1', QUIZ_NO_SETUP: '1', QUIZ_DATA_DIR: dataDir, PORT: String(port), TMPDIR: dataDir },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let out = ''
  child.stdout!.on('data', (d) => (out += d))
  child.stderr!.on('data', (d) => (out += d))
  const exited = new Promise<number | null>((r) => child.once('exit', (code) => r(code)))
  const run: Run = { child, out: () => out, pids: () => [...out.matchAll(/server pid (\d+)/g)].map((m) => Number(m[1])), exited }
  runs.push(run)
  return run
}

async function waitFor(run: Run, test: (out: string) => boolean, ms: number): Promise<void> {
  const end = Date.now() + ms
  while (!test(run.out())) {
    if (Date.now() > end) throw new Error(`timed out; output so far:\n${run.out()}`)
    await sleep(50)
  }
}

const count = (s: string, re: RegExp) => s.match(re)?.length ?? 0

afterEach(() => {
  for (const r of runs.splice(0)) {
    for (const pid of r.pids()) {
      try {
        process.kill(pid, 'SIGKILL')
      } catch {}
    }
    r.child.kill('SIGKILL')
  }
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'quiz-launch-'))
  dirs.push(d)
  return d
}

describe.skipIf(!built)(built ? 'Start Quiz.command' : 'Start Quiz.command (skipped: web/dist/index.html missing, run npm run build)', () => {
  it('starts, restarts after a crash, and stops cleanly on SIGINT', { timeout: 60_000 }, async () => {
    const port = await freePort()
    const run = launch(tmp(), port)
    await waitFor(run, (o) => o.includes('Quiz Board is running'), 20_000)
    const started = Date.now()
    expect((await fetch(`http://127.0.0.1:${port}/host`)).status).toBe(200)

    // a crash only restarts once the server has been up for 10 s
    await sleep(Math.max(0, 10_500 - (Date.now() - started)))
    const [first] = run.pids()
    process.kill(first, 'SIGKILL')
    await waitFor(run, (o) => o.includes('The server stopped unexpectedly; restarting in 2 s'), 5_000)
    await waitFor(run, (o) => count(o, /Quiz Board is running/g) === 2, 10_000)
    expect(run.pids()).toHaveLength(2)
    expect(run.pids()[1]).not.toBe(first)
    expect((await fetch(`http://127.0.0.1:${port}/host`)).status).toBe(200)

    run.child.kill('SIGINT')
    const code = await Promise.race([run.exited, sleep(5_000).then(() => 'timeout')])
    expect(code).toBe(0)
    expect(run.out()).toContain('Quiz Board stopped. Your games and scores are saved in')
    expect(await portIsFree(port)).toBe(true)
  })

  it('does not loop when another server holds the data dir', { timeout: 60_000 }, async () => {
    const dir = tmp()
    const a = launch(dir, await freePort())
    await waitFor(a, (o) => o.includes('Quiz Board is running'), 20_000)

    const b = launch(dir, await freePort())
    const code = await Promise.race([b.exited, sleep(10_000).then(() => 'timeout')])
    expect(code).toBe(1)
    expect(b.out()).toContain('The server could not start (see the message above).')
    expect(b.pids()).toHaveLength(1)

    a.child.kill('SIGINT')
    expect(await Promise.race([a.exited, sleep(5_000).then(() => 'timeout')])).toBe(0)
  })
})
