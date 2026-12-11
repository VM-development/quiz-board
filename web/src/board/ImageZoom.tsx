import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { useT } from '../i18n'

export { imageUrl } from '../net/imageBase'

/** Full-screen clue image (spec §7 Images). Click or Escape closes. Portalled: glass (backdrop-filter) would trap position: fixed. */
export function ImageZoom({ src, onClose }: { src: string; onClose: () => void }) {
  const { t } = useT()
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onClose])
  return createPortal(
    <button type="button" className="b-zoom" aria-label={t('board.closeImage')} onClick={onClose}>
      <img src={src} alt="" />
    </button>,
    document.body,
  )
}
