import { useEffect, useRef, useState } from 'react'
import { ApiError } from '../net/api'

export type SaveStatus = { state: 'saved' | 'saving' } | { state: 'error'; error: unknown }

/** 400 (invalid), 404 (deleted) and 409 (locked) fail the same way again; anything else (network, 5xx) is retried. */
const retryable = (e: unknown) => !(e instanceof ApiError && (e.status === 400 || e.status === 404 || e.status === 409))
const FIRST_RETRY_MS = 3000
const MAX_RETRY_MS = 30000

/**
 * Debounced autosave: `save(latest)` runs `ms` after the last change, one save at a time, in order.
 * Pending edits are flushed on unmount and on `pagehide`. Failed saves retry with backoff (3 s doubling to 30 s).
 * `adopt(v)` takes `v` as already saved (a copy from the server) and drops results of saves started before it.
 * `dirty()` is true while the latest value is unsaved or any save is in flight.
 */
export function useAutosave<T>(value: T, save: (v: T) => Promise<void>, ms: number) {
  const [status, setStatus] = useState<SaveStatus>({ state: 'saved' })
  const saveRef = useRef(save)
  saveRef.current = save
  const latest = useRef(value)
  latest.current = value
  const saved = useRef(value)
  const gen = useRef(0)
  const inFlight = useRef(0)
  const queue = useRef(Promise.resolve())
  const timer = useRef<number | undefined>(undefined)
  const backoff = useRef(0)
  const alive = useRef(true) // after unmount: one final flush, but no retries that could later overwrite newer edits

  // stable: it reads only refs
  const [flush] = useState(() => () => {
    window.clearTimeout(timer.current)
    const v = latest.current
    if (v === saved.current) return
    const g = gen.current
    inFlight.current++
    queue.current = queue.current
      .then(() => saveRef.current(v))
      .then(
        () => {
          if (g !== gen.current) return
          saved.current = v
          backoff.current = 0
          if (latest.current === v) setStatus({ state: 'saved' })
        },
        (error: unknown) => {
          if (g !== gen.current || latest.current !== v) return // a newer edit has its own save coming
          setStatus({ state: 'error', error })
          if (!alive.current || !retryable(error)) return
          backoff.current = Math.min(backoff.current ? backoff.current * 2 : FIRST_RETRY_MS, MAX_RETRY_MS)
          timer.current = window.setTimeout(flush, backoff.current)
        },
      )
      .finally(() => void inFlight.current--)
  })

  useEffect(() => {
    if (value === saved.current) return
    setStatus({ state: 'saving' })
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(flush, ms)
  }, [value, ms, flush])

  useEffect(() => {
    alive.current = true // StrictMode re-mounts after a cleanup
    window.addEventListener('pagehide', flush)
    return () => {
      window.removeEventListener('pagehide', flush)
      alive.current = false
      flush() // unmount: do not lose the last edits
    }
  }, [flush])

  return {
    status,
    dirty: () => latest.current !== saved.current || inFlight.current > 0,
    retryNow: flush,
    adopt: (v: T) => {
      gen.current++
      window.clearTimeout(timer.current)
      backoff.current = 0
      saved.current = v
      latest.current = v
      setStatus({ state: 'saved' })
    },
  }
}
