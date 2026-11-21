import * as QRCode from 'qrcode'
import { useEffect, useState } from 'react'

/** QR code rendered locally to SVG (no network). */
export function Qr({ text, size = 320 }: { text: string; size?: number }) {
  const [svg, setSvg] = useState('')
  useEffect(() => {
    let live = true
    QRCode.toString(text, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#ffffff' } })
      .then((s) => {
        if (live) setSvg(s)
      })
      .catch(() => {
        if (live) setSvg('')
      })
    return () => {
      live = false
    }
  }, [text])
  // The SVG comes from the qrcode library, not from user input.
  return <div className="qr" style={{ width: size, height: size }} dangerouslySetInnerHTML={{ __html: svg }} />
}
