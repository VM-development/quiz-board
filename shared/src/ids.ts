const ID_ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789' // 32 chars, so x & 31 has no bias
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ' // no I or O

function bytes(n: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(n))
}

export function newId(len = 10): string {
  let out = ''
  for (const b of bytes(len)) out += ID_ALPHABET[b & 31]
  return out
}

export function newToken(): string {
  return Array.from(bytes(16), (b) => b.toString(16).padStart(2, '0')).join('')
}

// ponytail: tiny modulo bias (256 % 24), irrelevant for a 4-letter party room code
export function roomCode(): string {
  let out = ''
  for (const b of bytes(4)) out += ROOM_ALPHABET[b % ROOM_ALPHABET.length]
  return out
}
