import { isIP } from 'node:net'

/** Host header without its port: strips `[...]` for IPv6. */
function bareHost(host: string): string {
  if (host.startsWith('[')) return host.slice(1, host.indexOf(']'))
  const i = host.lastIndexOf(':')
  return i < 0 ? host : host.slice(0, i)
}

/**
 * Gate for WebSocket upgrades. The Host must be localhost or an IP literal (blocks DNS rebinding),
 * and a browser-sent Origin must be this same host:port (blocks cross-site hijack). Native clients send no Origin.
 * Online, `publicHost` (the host of PUBLIC_URL) is accepted too: as Host, and as Origin behind a proxy that rewrites Host.
 */
export function allowedUpgrade(host?: string, origin?: string, publicHost?: string): boolean {
  if (!host) return false
  const h = bareHost(host)
  if (host.toLowerCase() !== publicHost && h !== 'localhost' && isIP(h) === 0) return false
  if (origin === undefined) return true
  try {
    const o = new URL(origin).host
    return o === host || o === publicHost
  } catch {
    return false
  }
}
