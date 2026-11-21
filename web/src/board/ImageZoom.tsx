import { useEffect } from 'react'
import { createPortal } from 'react-dom'

/** Full-screen clue image (spec §7 Images). Click or Escape closes. Portalled: glass (backdrop-filter) would trap position: fixed. */
export function ImageZoom({ src, onClose }: { src: string; onClose: () => void }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onClose])
  return createPortal(
    <button type="button" className="b-zoom" aria-label="Close image" onClick={onClose}>
      <img src={src} alt="" />
    </button>,
    document.body,
  )
}

/**
 * Clue images are stored per game (`images/x.svg` → `/games/<id>/images/x.svg`). The public view carries no game id,
 * so only the single-screen board (host view) can build the URL; absolute paths pass through.
 */
export function imageUrl(gameId: string | undefined, path: string | undefined): string | null {
  if (!path) return null
  if (/^(\/|https?:|data:|blob:)/.test(path)) return path
  return gameId ? `/games/${encodeURIComponent(gameId)}/${path}` : null
}
