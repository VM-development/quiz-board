import { useEffect, useState } from 'react'
import { FrameMonitor, type Tier } from '@quiz/shared'

declare global {
  interface Window {
    __quizFrames?: { stats: () => ReturnType<FrameMonitor['stats']>; reset: () => void }
  }
}

/** `?fps=1`: live frame stats for measuring (spec §9.6); e2e/fps.ts reads window.__quizFrames. */
export function FpsOverlay({ tier }: { tier: Tier }) {
  const [text, setText] = useState('…')
  useEffect(() => {
    const m = new FrameMonitor(Infinity, Infinity, 10_000) // stats only: never asks for a step-down
    window.__quizFrames = { stats: () => m.stats(), reset: () => m.reset() }
    let last = performance.now()
    let raf = 0
    const tick = (t: number) => {
      m.push(t, t - last)
      last = t
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    const show = window.setInterval(() => {
      const s = m.stats()
      setText(`${s.fps.toFixed(0)} fps · p50 ${s.p50.toFixed(1)} ms · p95 ${s.p95.toFixed(1)} ms · tier ${tier}`)
    }, 500)
    return () => {
      cancelAnimationFrame(raf)
      window.clearInterval(show)
      delete window.__quizFrames
    }
  }, [tier])
  return <div className="fps-overlay">{text}</div>
}
