import { useLayoutEffect, useRef, type RefObject } from 'react'

const FALLBACK = 'cubic-bezier(.2,.9,.3,1.2)'

/** FLIP via WAAPI: after each render, animates children carrying `keyAttr` from their previous position to the new one. */
export function useFlip(container: RefObject<HTMLElement>, keyAttr = 'data-flip'): void {
  const last = useRef(new Map<string, DOMRect>())
  useLayoutEffect(() => {
    const el = container.current
    if (!el) return
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
    // WAAPI can't resolve var(); read the curve once
    const spring = getComputedStyle(document.documentElement).getPropertyValue('--spring').trim()
    const next = new Map<string, DOMRect>()
    for (const child of Array.from(el.querySelectorAll<HTMLElement>(`[${keyAttr}]`))) {
      const key = child.getAttribute(keyAttr)!
      const r = child.getBoundingClientRect()
      next.set(key, r)
      const prev = last.current.get(key)
      if (!prev || reduce) continue
      const dx = prev.left - r.left
      const dy = prev.top - r.top
      if (!dx && !dy) continue
      const frames = [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }]
      try {
        child.animate(frames, { duration: 380, easing: spring || FALLBACK })
      } catch {
        try {
          child.animate(frames, { duration: 380, easing: FALLBACK })
        } catch {
          // no animation: the element is already in place
        }
      }
    }
    last.current = next
  })
}
