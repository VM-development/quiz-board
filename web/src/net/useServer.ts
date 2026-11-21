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
    let stopped = false
    let refused = false
    let retry = 500
    let retryTimer: number | undefined
    let pinger: number | undefined
    let lastHealth = 0
    const rtts: number[] = []

    const connect = () => {
      window.clearTimeout(retryTimer)
      const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`)
      wsRef.current = ws
      setState((s) => ({ ...s, status: 'connecting' }))

      ws.onopen = () => {
        retry = 500
        const token = room ? (local.get(tokenKey(room)) ?? undefined) : undefined
        const hello: ClientMsg = { type: 'hello', v: PROTOCOL_VERSION, role, room, token, pin }
        ws.send(JSON.stringify(hello))
        pinger = window.setInterval(() => ws.send(JSON.stringify({ type: 'ping', t0: performance.now() } satisfies ClientMsg)), 2000)
      }

      ws.onmessage = (ev) => {
        const m = JSON.parse(String(ev.data)) as ServerMsg
        switch (m.type) {
          case 'welcome':
            if (m.you.token && room) local.set(tokenKey(room), m.you.token)
            setState((s) => ({
              ...s,
              status: 'open',
              error: null,
              view: m.view,
              runtime: m.runtime,
              playerId: m.you.playerId ?? null,
              resumeOffer: m.you.playerId ? null : s.resumeOffer,
            }))
            return
          case 'view':
            setState((s) => ({ ...s, view: m.view, runtime: m.runtime }))
            return
          case 'resumeOffer':
            setState((s) => ({ ...s, resumeOffer: { playerId: m.playerId, name: m.name } }))
            return
          case 'pong': {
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
            setState((s) => ({ ...s, error: { code: m.code, message: m.message }, status: refused ? 'refused' : s.status }))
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
        if (stopped || refused) return
        setState((s) => ({ ...s, status: 'closed' }))
        retryTimer = window.setTimeout(connect, retry)
        retry = Math.min(retry * 2, 5000)
      }
    }

    const onVisible = () => {
      if (document.visibilityState === 'visible' && !stopped && !refused && wsRef.current?.readyState === WebSocket.CLOSED) {
        retry = 500
        connect()
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    connect()
    return () => {
      stopped = true
      document.removeEventListener('visibilitychange', onVisible)
      window.clearTimeout(retryTimer)
      window.clearInterval(pinger)
      wsRef.current?.close()
    }
  }, [role, room, pin])

  return { ...state, send }
}
