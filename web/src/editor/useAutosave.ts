import { useEffect, useRef, useState } from 'react'

export type SaveStatus = { state: 'saved' | 'saving' } | { state: 'error'; error: unknown }

/**
 * Debounced autosave: `save(value)` runs `ms` after the last change. Saves run one at a time, in order.
 * `adopt(v)` marks `v` as already saved (a copy taken from the server), so it is not sent back.
 * `dirty()` is true while the latest value has not been saved yet (including while its save is in flight).
 */
export function useAutosave<T>(value: T, save: (v: T) => Promise<void>, ms: number) {
  const [status, setStatus] = useState<SaveStatus>({ state: 'saved' })
  const saved = useRef(value)
  const latest = useRef(value)
  const queue = useRef(Promise.resolve())
  latest.current = value

  useEffect(() => {
    if (value === saved.current) return
    setStatus({ state: 'saving' })
    const t = window.setTimeout(() => {
      queue.current = queue.current.then(() =>
        save(value).then(
          () => {
            saved.current = value
            if (latest.current === value) setStatus({ state: 'saved' })
          },
          (error: unknown) => {
            if (latest.current === value) setStatus({ state: 'error', error })
          },
        ),
      )
    }, ms)
    return () => window.clearTimeout(t)
    // `save` is deliberately not a dependency: a new callback identity must not resend the same value
  }, [value, ms])

  return {
    status,
    dirty: () => latest.current !== saved.current,
    adopt: (v: T) => {
      saved.current = v
      latest.current = v
      setStatus({ state: 'saved' })
    },
  }
}
