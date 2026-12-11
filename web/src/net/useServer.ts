import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ClockSync, PROTOCOL_VERSION, type ClientMsg, type Role, type Runtime, type ServerMsg, type View } from '@quiz/shared'
import { setImageBase } from './imageBase'

export type ConnStatus = 'connecting' | 'open' | 'closed' | 'kicked' | 'refused'

export interface ServerState {
  status: ConnStatus
  view: View | null
  runtime: Runtime | null
  playerId: string | null
  resumeOffer: { playerId: string; name: string } | null
  error: { code: string; message: string } | null
  rttMs: number | null
}

/** Server time on this device from the clock-sync estimate (spec §5.1); null until the first pong. */
export interface ServerClock {
  now(): number | null
  uncertainty(): number
}

const INITIAL: ServerState = { status: 'connecting', view: null, runtime: null, playerId: null, resumeOffer: null, error: null, rttMs: null }

/** Error codes after which the server closes the socket and retrying cannot help. */
const REFUSED = new Set(['version', 'room', 'local-only', 'pin-required', 'bad-pin', 'signed-out', 'no-library'])

export const PRESS_MAX_AGE_MS = 2000
const OFFSET_WINDOW_MS = 30_000

export const tokenKey = (room: string) => `quiz:token:${room}`

export const local = {
  get(k: string): string | null {
    try {
      return localStorage.getItem(k)
    } catch {
      return null
    }
  },
  set(k: string, v: string): void {
    try {
      localStorage.setItem(k, v)
    } catch {
      // private mode: reconnect falls back to the server's resume-by-IP offer
    }
  },
  del(k: string): void {
    try {
      localStorage.removeItem(k)
    } catch {
      // ignore
    }
  },
}

/** One WebSocket to the quiz server: hello, reconnect with backoff, clock sync, health, token storage, offline presses. */
export function useServer(role: Role, opts: { room?: string; pin?: string; board?: boolean } = {}) {
  const [state, setState] = useState<ServerState>(INITIAL)
  const wsRef = useRef<WebSocket | null>(null)
  const syncRef = useRef(new ClockSync())
  const bootRef = useRef<string | null>(null)
  const pendingRef = useRef<{ msg: ClientMsg; at: number; boot: string | null }[]>([])
  const { room, pin, board } = opts

  const send = useCallback((m: ClientMsg) => {
    const ws = wsRef.current
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m))
  }, [])

  /**
   * Send a press now if the socket is open, and always keep it for 2 s: a socket can report OPEN after the link died,
   * so every press under 2 s old is re-sent on the next welcome from the same server boot (spec §11.5).
   * The server ignores a repeated (player, seq).
   */
  const sendPress = useCallback((m: ClientMsg) => {
    const now = performance.now()
    pendingRef.current = pendingRef.current.filter((q) => now - q.at < PRESS_MAX_AGE_MS)
    pendingRef.current.push({ msg: m, at: now, boot: bootRef.current })
    const ws = wsRef.current
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m))
  }, [])

  const clock = useMemo<ServerClock>(
    () => ({
      now: () => {
        const e = syncRef.current.estimate()
        return e ? performance.now() + e.offset : null
      },
      uncertainty: () => syncRef.current.estimate()?.uncertainty ?? 0,
    }),
    [],
  )

  useEffect(() => {
    if (role === 'player' && !room) return // nothing to join
    let stopped = false
    let refused = false
    let retry = 500
    let retryTimer: number | undefined
    let pinger: number | undefined
    let visTimer: number | undefined
    let connectTimer: number | undefined
    let bursts: number[] = []
    let lastBurst = -Infinity
    let lastPong = performance.now()
    let lastHealth = 0
    let lastOpenAt: number | null = null
    const offsets: { t: number; offset: number }[] = []
    const sync = syncRef.current

    const ping = (ws: WebSocket) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'ping', t0: performance.now() } satisfies ClientMsg))
    }
    /**
     * Quick pings sharpen the clock estimate right when timing matters. A cold start (welcome, waking up) sends 30 at
     * random 25–45 ms spacing, so samples don't line up with periodic Wi-Fi delays; buzzers about to open send 10, 50 ms apart.
     * Throttled to one per second (rapid visibility toggles must not queue pings), except a welcome: a reconnect needs it.
     */
    const burst = (ws: WebSocket, cold: boolean, force = false) => {
      if (!force && performance.now() - lastBurst < 1000) return
      lastBurst = performance.now()
      clearBursts()
      let at = 0
      for (let k = 0; k < (cold ? 30 : 10); k++) {
        bursts.push(window.setTimeout(() => ping(ws), at))
        at += cold ? 25 + Math.random() * 20 : 50
      }
    }
    const clearBursts = () => {
      bursts.forEach((b) => window.clearTimeout(b))
      bursts = []
    }

    /** The socket may say OPEN while the phone is asleep and the link is gone: drop it and reconnect now. */
    const dead = () => {
      if (stopped || refused) return
      const ws = wsRef.current
      if (ws) {
        ws.onclose = ws.onmessage = ws.onopen = null
        ws.close()
      }
      window.clearInterval(pinger)
      window.clearTimeout(visTimer)
      window.clearTimeout(connectTimer)
      clearBursts()
      setState((s) => ({ ...s, status: 'closed' }))
      retry = 500
      connect()
    }

    const connect = () => {
      window.clearTimeout(retryTimer)
      // accounts on: the server picks the hub before the first message, from the cookie (hosts) or the room (boards, phones)
      const q = role === 'host' ? '?role=host' : room ? `?room=${encodeURIComponent(room)}` : ''
      const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws${q}`)
      wsRef.current = ws
      setState((s) => ({ ...s, status: 'connecting' }))
      // a half-dead network can leave CONNECTING hanging for minutes: give up after 4 s so the retry loop runs
      connectTimer = window.setTimeout(() => {
        if (ws.readyState === WebSocket.CONNECTING) ws.close()
      }, 4000)

      ws.onopen = () => {
        window.clearTimeout(connectTimer)
        retry = 500
        lastPong = performance.now()
        const token = room ? (local.get(tokenKey(room)) ?? undefined) : undefined
        const hello: ClientMsg = { type: 'hello', v: PROTOCOL_VERSION, role, room, token, pin, ...(board ? { board: true } : {}) }
        ws.send(JSON.stringify(hello))
        pinger = window.setInterval(() => {
          if (performance.now() - lastPong > 6000) return dead()
          ping(ws)
        }, 1000)
      }

      ws.onmessage = (ev) => {
        let m: ServerMsg
        try {
          m = JSON.parse(String(ev.data)) as ServerMsg
        } catch {
          return // ignore bad frames
        }
        if (m.type === 'welcome' || m.type === 'view') setImageBase(m.runtime.imageBase) // before the state update that renders pictures
        switch (m.type) {
          case 'welcome': {
            lastPong = performance.now()
            if (m.you.token && room) local.set(tokenKey(room), m.you.token)
            if (m.runtime.bootId !== bootRef.current) {
              // the server restarted, and so did its clock: old samples and queued presses are meaningless
              sync.reset()
              offsets.length = 0
              bootRef.current = m.runtime.bootId
            }
            if (m.you.playerId) {
              const fresh = pendingRef.current.filter((q) => q.boot === m.runtime.bootId && performance.now() - q.at < PRESS_MAX_AGE_MS)
              pendingRef.current = []
              for (const q of fresh) ws.send(JSON.stringify(q.msg))
            }
            burst(ws, true, true)
            lastOpenAt = m.runtime.buzz.openAt ?? m.runtime.buzzTest?.openAt ?? null
            setState((s) => ({
              ...s,
              status: 'open',
              error: null,
              view: m.view,
              runtime: m.runtime,
              playerId: m.you.playerId ?? null,
              resumeOffer: null, // the server sends any resumeOffer after welcome
            }))
            return
          }
          case 'view': {
            const openAt = m.runtime.buzz.openAt ?? m.runtime.buzzTest?.openAt ?? null
            if (openAt !== null && openAt !== lastOpenAt) burst(ws, false) // buzzers about to open: sharpen the clock now
            lastOpenAt = openAt
            setState((s) => ({ ...s, view: m.view, runtime: m.runtime }))
            return
          }
          case 'resumeOffer':
            setState((s) => ({ ...s, resumeOffer: { playerId: m.playerId, name: m.name } }))
            return
          case 'pong': {
            const now = performance.now()
            lastPong = now
            window.clearTimeout(visTimer)
            sync.add({ t0: m.t0, ts: m.ts, t1: now })
            const est = sync.estimate()
            if (est) {
              offsets.push({ t: now, offset: est.offset })
              while (offsets.length && offsets[0]!.t < now - OFFSET_WINDOW_MS) offsets.shift()
            }
            setState((s) => ({ ...s, rttMs: Math.round(now - m.t0) }))
            if (role === 'player' && est && Date.now() - lastHealth > 5000) {
              lastHealth = Date.now()
              const os = offsets.map((o) => o.offset)
              const health: ClientMsg = {
                type: 'health',
                rttMs: sync.rttMs() ?? now - m.t0,
                jitterMs: sync.jitterMs(),
                uncertaintyMs: est.uncertainty,
                offsetSpreadMs: os.length ? Math.max(...os) - Math.min(...os) : 0,
              }
              ws.send(JSON.stringify(health))
            }
            return
          }
          case 'error':
            if (REFUSED.has(m.code)) refused = true
            setState((s) => ({
              ...s,
              error: { code: m.code, message: m.message },
              status: refused ? 'refused' : s.status,
              resumeOffer: m.code === 'no-resume' ? null : s.resumeOffer, // offer is stale: show the join form
            }))
            return
          case 'kicked':
            stopped = true
            if (room) local.del(tokenKey(room))
            setState((s) => ({ ...s, status: 'kicked' }))
            return
        }
      }

      ws.onclose = () => {
        window.clearInterval(pinger)
        window.clearTimeout(visTimer)
        window.clearTimeout(connectTimer)
        clearBursts()
        if (stopped || refused) return
        setState((s) => ({ ...s, status: 'closed' }))
        retryTimer = window.setTimeout(connect, retry)
        retry = Math.min(retry * 2, 5000)
      }
    }

    const onVisible = () => {
      if (document.visibilityState !== 'visible' || stopped || refused) return
      const ws = wsRef.current
      if (ws?.readyState === WebSocket.CLOSED) {
        retry = 500
        connect()
      } else if (ws?.readyState === WebSocket.CONNECTING) {
        dead() // stuck connecting while the page was hidden: start over now
      } else if (ws?.readyState === WebSocket.OPEN) {
        burst(ws, true) // the phone slept: resync the clock, and check the link is alive
        window.clearTimeout(visTimer)
        visTimer = window.setTimeout(dead, 2500) // no pong: the link died while the screen was locked
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    connect()
    return () => {
      stopped = true
      document.removeEventListener('visibilitychange', onVisible)
      window.clearTimeout(retryTimer)
      window.clearInterval(pinger)
      window.clearTimeout(visTimer)
      window.clearTimeout(connectTimer)
      clearBursts()
      wsRef.current?.close()
    }
  }, [role, room, pin, board])

  return { ...state, send, sendPress, clock }
}
