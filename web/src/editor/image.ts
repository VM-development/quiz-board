const MAX_EDGE = 1920

/** Long edge ≤ 1920 px, WebP 0.85; SVG and images already small enough in WebP are returned unchanged. */
export async function downscale(file: Blob): Promise<Blob> {
  if (file.type === 'image/svg+xml') return file
  const bmp = await createImageBitmap(file) // GIF: first frame only
  try {
    const s = Math.min(1, MAX_EDGE / Math.max(bmp.width, bmp.height))
    if (s === 1 && file.type === 'image/webp') return file
    const w = Math.max(1, Math.round(bmp.width * s))
    const h = Math.max(1, Math.round(bmp.height * s))
    if (typeof OffscreenCanvas !== 'undefined') {
      const c = new OffscreenCanvas(w, h)
      c.getContext('2d')!.drawImage(bmp, 0, 0, w, h)
      return await c.convertToBlob({ type: 'image/webp', quality: 0.85 })
    }
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    c.getContext('2d')!.drawImage(bmp, 0, 0, w, h)
    return await new Promise<Blob>((ok, fail) => c.toBlob((b) => (b ? ok(b) : fail(new Error('Could not encode the image'))), 'image/webp', 0.85))
  } finally {
    bmp.close()
  }
}
