import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { devices, type Page } from '@playwright/test'
import type { AppSettings } from '@quiz/shared'
import { Store } from '../server/src/store'

export const root = fileURLToPath(new URL('..', import.meta.url))
export const webDir = join(root, 'web', 'dist')
if (!existsSync(join(webDir, 'index.html'))) throw new Error('web/dist/index.html is missing: run `npm run build` first')

export const { defaultBrowserType: _, ...iPhone } = devices['iPhone 13']

/** E2E_SHOTS=<dir> saves a numbered full-viewport PNG at each key moment for review; without it this is a no-op. One counter per spec. */
export function shooter() {
  let n = 0
  return async (page: Page, name: string) => {
    const dir = process.env.E2E_SHOTS
    if (!dir) return
    mkdirSync(dir, { recursive: true })
    await page.screenshot({ path: join(dir, `${String(++n).padStart(2, '0')}-${name}.png`) })
  }
}

/** Merge `patch` into the data dir's settings.json before the server starts (the specs that assert English text pass `{ language: 'en' }`). */
export function writeSettings(dataDir: string, patch: Partial<AppSettings>): void {
  const st = new Store(dataDir)
  st.saveSettings({ ...st.loadSettings(), ...patch })
  st.close()
}
