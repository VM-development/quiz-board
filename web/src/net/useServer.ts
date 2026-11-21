import { useCallback, useEffect, useRef, useState } from 'react'
import { PROTOCOL_VERSION, type ClientMsg, type Role, type Runtime, type ServerMsg, type View } from '@quiz/shared'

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

const INITIAL: ServerState = { status: 'connecting', view: null, runtime: null, playerId: null, resumeOffer: null, error: null, rttMs: null }

/** Error codes after which the server closes the socket and retrying cannot help. */
const REFUSED = new Set(['version', 'room', 'local-only', 'pin-required', 'bad-pin'])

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

function jitter(xs: number[]): number {
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length
  return Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / xs.length)
}

/** One WebSocket to the quiz server: hello, reconnect with backoff, ping/health, token storage. */
export function useServer(role: Role, opts: { room?: string; pin?: string } = {}) {
  const [state, setState] = useState<ServerState>(INITIAL)
  const wsRef = useRef<WebSocket | null>(null)
  const { room, pin } = opts

  const send = useCallback((m: ClientMsg) => {
    const ws = wsRef.current
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m))
  }, [])

  useEffect(() => {
    if (role === 'player' && !room) return // nothing to join
    let stopped = false
    let refused = false
    let retry = 500
    let retryTimer: number | undefined
    let pinger: number | undefined
    let visTimer: number | undefined
    let connectTimer: number | undefined
    let lastPong = performance.now()
    let lastHealth = 0
    const rtts: number[] = []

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
      setState((s) => ({ ...s, status: 'closed' }))
      retry = 500
      connect()
    }

    const connect = () => {
      window.clearTimeout(retryTimer)
      const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`)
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
        const hello: ClientMsg = { type: 'hello', v: PROTOCOL_VERSION, role, room, token, pin }
        ws.send(JSON.stringify(hello))
        pinger = window.setInterval(() => {
          if (performance.now() - lastPong > 6000) return dead()
          ws.send(JSON.stringify({ type: 'ping', t0: performance.now() } satisfies ClientMsg))
        }, 2000)
      }

      ws.onmessage = (ev) => {
        let m: ServerMsg
        try {
          m = JSON.parse(String(ev.data)) as ServerMsg
        } catch {
          return // ignore bad frames
        }
        switch (m.type) {
          case 'welcome':
            lastPong = performance.now()
            if (m.you.token && room) local.set(tokenKey(room), m.you.token)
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
          case 'view':
            setState((s) => ({ ...s, view: m.view, runtime: m.runtime }))
            return
          case 'resumeOffer':
            setState((s) => ({ ...s, resumeOffer: { playerId: m.playerId, name: m.name } }))
            return
          case 'pong': {
            lastPong = performance.now()
            window.clearTimeout(visTimer)
            const rtt = performance.now() - m.t0
            rtts.push(rtt)
            if (rtts.length > 10) rtts.shift()
            setState((s) => ({ ...s, rttMs: Math.round(rtt) }))
            if (role === 'player' && Date.now() - lastHealth > 5000) {
              lastHealth = Date.now()
              const health: ClientMsg = { type: 'health', rttMs: rtt, jitterMs: jitter(rtts), uncertaintyMs: Math.min(...rtts) / 2 }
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
        ws.send(JSON.stringify({ type: 'ping', t0: performance.now() } satisfies ClientMsg))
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
      wsRef.current?.close()
    }
  }, [role, room, pin])

  return { ...state, send }
}
