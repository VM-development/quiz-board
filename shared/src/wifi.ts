export interface WifiConfig {
  ssid: string
  password: string
  security: 'WPA' | 'WEP' | 'nopass'
  hidden?: boolean
}

const esc = (s: string) => s.replace(/([\\;,:"])/g, '\\$1')

/** Payload for a "join Wi-Fi" QR code: WIFI:T:<type>;S:<ssid>;P:<password>;H:true;; */
export function wifiQrString(w: WifiConfig): string {
  let out = `WIFI:T:${w.security};S:${esc(w.ssid)};`
  if (w.security !== 'nopass') out += `P:${esc(w.password)};`
  if (w.hidden) out += 'H:true;'
  return out + ';'
}
