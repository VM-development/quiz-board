import { networkInterfaces } from 'node:os'

/** Non-internal IPv4 addresses of this Mac, for the QR code. */
export function lanIps(): string[] {
  return Object.values(networkInterfaces())
    .flat()
    .filter((i) => i !== undefined && i.family === 'IPv4' && !i.internal)
    .map((i) => i!.address)
}

export function isLoopback(addr: string | undefined): boolean {
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1'
}

export function cleanIp(addr: string | undefined): string {
  return (addr ?? '').replace(/^::ffff:/, '')
}
