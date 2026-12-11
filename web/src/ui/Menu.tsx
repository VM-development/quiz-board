import { useEffect, useRef, type ReactNode } from 'react'

/** Rare actions folded behind one control, on <details>. Closes on a click outside, on Escape, and after a button in it is used. */
export function Menu({ label, text = '⋯', testId, children }: { label: string; text?: ReactNode; testId?: string; children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    const close = (e: Event) => {
      const d = ref.current
      if (!d?.open) return
      if (e instanceof KeyboardEvent) {
        if (e.key !== 'Escape') return
        // the host's Escape also means "close the question" (useHostKeys, on window): while a menu is open it only closes the menu
        e.stopPropagation()
        e.preventDefault()
        d.open = false
        d.querySelector('summary')?.focus()
      } else if (!d.contains(e.target as Node)) d.open = false
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', close)
    }
  }, [])
  return (
    <details className="menu" ref={ref}>
      <summary aria-label={label} data-testid={testId}>
        {text}
      </summary>
      <div
        className="menu-items"
        onClick={(e) => {
          if ((e.target as HTMLElement).closest('button') && ref.current) ref.current.open = false
        }}
      >
        {children}
      </div>
    </details>
  )
}
