import { useEffect, useRef, useState, type ComponentProps } from 'react'
import type { Side } from '@quiz/shared'
import { Glass } from '../glass/Glass'
import { api, apiErrorText } from '../net/api'
import { imageUrl } from '../board/ImageZoom'
import { downscale } from './image'
import { useT } from '../i18n'

/** A small glass button used across the clue panel. */
export const Btn = ({ className, ...p }: Omit<ComponentProps<typeof Glass>, 'variant' | 'as'>) => (
  <Glass variant="button" as="button" pressable className={className ? `ce-btn ${className}` : 'ce-btn'} {...p} />
)

/** The same object with `image` set, or without the key when cleared. */
export function withImage<T extends { image?: string }>(o: T, image: string | undefined): T {
  const { image: _, ...rest } = o
  return (image ? { ...rest, image } : rest) as T
}

const TYPES = 'image/png,image/jpeg,image/webp,image/gif,image/svg+xml'
const imageIn = (d: DataTransfer | null) => Array.from(d?.files ?? []).find((f) => f.type.startsWith('image/'))

/**
 * Image picker with drop and paste (spec §7 Images). Pastes are caught on the nearest `[data-paste]` ancestor
 * (the field's own group in the panel), so pasting while typing in the matching text box works too.
 */
export function ImageField(p: { gameId: string; value?: string; readOnly: boolean; onChange: (path: string | undefined) => void; label: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const { lang, t } = useT()
  const HINT = t('editor.image.hint')
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const latest = useRef(p)
  latest.current = p
  const busyRef = useRef(false)

  const upload = async (file: Blob) => {
    if (busyRef.current || latest.current.readOnly) return
    // the onChange of upload start: it targets the clue/side/option this field showed then
    const { gameId, onChange } = latest.current
    busyRef.current = true
    setBusy(true)
    setError(null)
    try {
      const path = await api.uploadImage(gameId, await downscale(file))
      if (!latest.current.readOnly) onChange(path)
    } catch (e) {
      const m = e instanceof Error ? e.message : ''
      const reason = m === 'image-unsupported' ? t('editor.image.unsupported') : m === 'image-encode' ? t('editor.image.encode') : apiErrorText(e, lang)
      setError(t('editor.image.failed', { error: reason }))
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  useEffect(() => {
    const zone = ref.current?.closest<HTMLElement>('[data-paste]') ?? ref.current
    if (!zone) return
    const onPaste = (e: ClipboardEvent) => {
      // the innermost zone wins: a deeper field already handled it
      if (e.defaultPrevented || latest.current.readOnly) return
      // Word/Excel/Keynote put text and a PNG on the clipboard: in a text box, paste the text
      const t = e.target as HTMLElement
      if ((t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') && e.clipboardData?.types.includes('text/plain')) return
      const file = imageIn(e.clipboardData)
      if (!file) return
      e.preventDefault()
      void upload(file)
    }
    zone.addEventListener('paste', onPaste)
    return () => zone.removeEventListener('paste', onPaste)
  }, [])

  const src = imageUrl(p.gameId, p.value)
  const off = p.readOnly || busy
  return (
    <div
      ref={ref}
      className="ce-image"
      role="group"
      aria-label={p.label}
      tabIndex={p.readOnly ? -1 : 0}
      title={HINT}
      onDragOver={(e) => {
        if (!off) e.preventDefault()
      }}
      onDrop={(e) => {
        e.preventDefault()
        const file = imageIn(e.dataTransfer)
        if (!off && file) void upload(file)
      }}
    >
      {src ? <img src={src} alt={p.label} /> : <span className="ce-image-empty">{p.label}</span>}
      <span className="ce-row">
        <Btn disabled={off} title={HINT} onClick={() => input.current?.click()}>
          {p.value ? t('editor.image.replace') : t('editor.image.add')}
        </Btn>
        {p.value && (
          <Btn level="danger" disabled={off} onClick={() => p.onChange(undefined)}>
            {t('editor.remove')}
          </Btn>
        )}
      </span>
      <input
        ref={input}
        type="file"
        accept={TYPES}
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) void upload(file)
        }}
      />
      {busy && <span role="status">{t('editor.image.uploading')}</span>}
      {error && (
        <span role="alert" className="warn">
          {error}
        </span>
      )}
    </div>
  )
}

/**
 * Question or answer: text plus image. With `paste` the group is its own paste zone; without it pastes fall
 * through to the panel's zone, so the question side also catches pastes from anywhere else in the panel.
 */
export function SideFields(p: {
  gameId: string
  kind: 'question' | 'answer'
  side: Side
  readOnly: boolean
  onText: (text: string) => void
  /** May arrive after an upload: apply it to the latest game. */
  onImage: (image: string | undefined) => void
  paste?: boolean
}) {
  const { t } = useT()
  return (
    <div className="ce-side" data-paste={p.paste ? '' : undefined}>
      <label>
        {t(`editor.${p.kind}`)}
        <textarea rows={2} value={p.side.text} onChange={(e) => p.onText(e.target.value)} />
      </label>
      <ImageField gameId={p.gameId} value={p.side.image} readOnly={p.readOnly} label={t(`editor.image.${p.kind}`)} onChange={p.onImage} />
    </div>
  )
}
