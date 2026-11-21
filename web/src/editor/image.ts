const MAX_EDGE = 1920

/** Long edge ≤ 1920 px, WebP 0.85; SVG and images already small enough in WebP are returned unchanged. */
export async function downscale(file: Blob): Promise<Blob> {
  if (file.type === 'image/svg+xml') return file
  const bmp = await createImageBitmap(file).catch(() => {
    throw new Error('Unsupported image format') // HEIC and friends
  }) // GIF: first frame only
  try {
    const s = Math.min(1, MAX_EDGE / Math.max(bmp.width, bmp.height))
    if (s === 1 && file.type === 'image/webp') return file
    const w = Math.max(1, Math.round(bmp.width * s))
    const h = Math.max(1, Math.round(bmp.height * s))
    let encode: (type: string) => Promise<Blob>
    if (typeof OffscreenCanvas !== 'undefined') {
      const c = new OffscreenCanvas(w, h)
      c.getContext('2d')!.drawImage(bmp, 0, 0, w, h)
      encode = (type) => c.convertToBlob({ type, quality: 0.85 })
    } else {
      const c = document.createElement('canvas')
      c.width = w
      c.height = h
      c.getContext('2d')!.drawImage(bmp, 0, 0, w, h)
      encode = (type) => new Promise<Blob>((ok, fail) => c.toBlob((b) => (b ? ok(b) : fail(new Error('Could not encode the image'))), type, 0.85))
    }
    const webp = await encode('image/webp')
    // browsers without a WebP encoder (Safari) fall back to PNG: JPEG keeps the size down instead
    return webp.type === 'image/webp' ? webp : await encode('image/jpeg')
  } finally {
    bmp.close()
  }
}
