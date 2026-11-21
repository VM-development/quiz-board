import { useEffect } from 'react'
import { guard, hostKeyAction, type ClientMsg, type HostView } from '@quiz/shared'

const TYPING = new Set(['INPUT', 'TEXTAREA', 'SELECT'])

/** Host keys (spec §7) on `window`; ignored while typing in a form field. */
export function useHostKeys(view: HostView, send: (m: ClientMsg) => void): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return
      const t = e.target as HTMLElement | null
      if (t && (TYPING.has(t.tagName) || t.isContentEditable)) return
      const key = /^Digit[1-9]$/.test(e.code) ? e.code : e.key
      const a = hostKeyAction(view.game, view.state, key, { shift: e.shiftKey, meta: e.metaKey, ctrl: e.ctrlKey })
      if (!a) return
      if (e.key !== 'Escape') e.preventDefault() // handled keys only: unhandled Space/Enter still activate a focused control
      if ('cmd' in a) send({ type: 'cmd', cmd: a.cmd })
      else if (a.local === 'fullscreen') document.documentElement.requestFullscreen?.().catch(() => undefined)
      else if (!guard(view.game, view.state, { type: 'close' }, 'host')) {
        e.preventDefault()
        send({ type: 'cmd', cmd: { type: 'close' } })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [view, send])
}
