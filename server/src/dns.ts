import { createSocket, type Socket } from 'node:dgram'

/** Build a DNS response that answers every A query with `ip` (other types: no answers). Null for malformed packets. */
export function dnsAnswer(query: Buffer, ip: string): Buffer | null {
  if (query.length < 12 || query.readUInt16BE(4) !== 1) return null
  if (query[2]! & 0x80) return null // a response, not a query
  if (((query[2]! >> 3) & 0x0f) !== 0) return null // not a standard query
  const octets = ip.split('.')
  if (octets.length !== 4 || !octets.every((p) => /^\d{1,3}$/.test(p) && Number(p) <= 255)) return null
  let o = 12
  while (o < query.length && query[o] !== 0) o += query[o]! + 1
  if (o + 5 > query.length) return null
  const qtype = query.readUInt16BE(o + 1)
  const isA = qtype === 1
  const header = Buffer.alloc(12)
  query.copy(header, 0, 0, 2) // id
  header.writeUInt16BE(0x8480 | (query.readUInt16BE(2) & 0x0100), 2) // QR + AA + RA, copy RD
  header.writeUInt16BE(1, 4) // questions
  header.writeUInt16BE(isA ? 1 : 0, 6) // answers
  const question = query.subarray(12, o + 5)
  if (!isA) return Buffer.concat([header, question])
  const answer = Buffer.alloc(16)
  answer.writeUInt16BE(0xc00c, 0) // name: pointer to the question
  answer.writeUInt16BE(1, 2) // type A
  answer.writeUInt16BE(1, 4) // class IN
  answer.writeUInt32BE(60, 6) // TTL
  answer.writeUInt16BE(4, 10)
  octets.forEach((part, i) => answer.writeUInt8(Number(part), 12 + i))
  return Buffer.concat([header, question, answer])
}

export function startDns(getIp: () => string, port = 53): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const sock = createSocket('udp4')
    sock.on('message', (msg, rinfo) => {
      try {
        const reply = dnsAnswer(msg, getIp())
        if (reply) sock.send(reply, rinfo.port, rinfo.address)
      } catch (e) {
        console.warn('[dns]', e)
      }
    })
    sock.once('error', reject)
    sock.bind(port, () => {
      sock.off('error', reject)
      sock.on('error', (e) => console.warn(`[dns] ${e.message}`))
      resolve(sock)
    })
  })
}
