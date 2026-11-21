import { createSocket } from 'node:dgram'
import { describe, expect, it } from 'vitest'
import { dnsAnswer, startDns } from './dns'

function query(name: string, qtype: number, id = 0x1234): Buffer {
  const labels = name.split('.').flatMap((l) => [l.length, ...Buffer.from(l)])
  const q = Buffer.from([...labels, 0, 0, 0, 0, 0])
  q.writeUInt16BE(qtype, labels.length + 1)
  q.writeUInt16BE(1, labels.length + 3)
  const h = Buffer.alloc(12)
  h.writeUInt16BE(id, 0)
  h.writeUInt16BE(0x0100, 2) // RD
  h.writeUInt16BE(1, 4)
  return Buffer.concat([h, q])
}

describe('dnsAnswer', () => {
  it('answers an A query with the given IP', () => {
    const r = dnsAnswer(query('captive.apple.com', 1), '192.168.1.10')!
    expect(r.readUInt16BE(0)).toBe(0x1234)
    expect(r.readUInt16BE(2) & 0x8000).toBe(0x8000) // QR: response
    expect(r.readUInt16BE(6)).toBe(1) // one answer
    expect([...r.subarray(r.length - 4)]).toEqual([192, 168, 1, 10])
  })
  it('gives no answers for AAAA and null for garbage', () => {
    const r = dnsAnswer(query('example.com', 28), '192.168.1.10')!
    expect(r.readUInt16BE(6)).toBe(0)
    expect(dnsAnswer(Buffer.from([1, 2, 3]), '1.2.3.4')).toBeNull()
  })
  it('answers over UDP', async () => {
    const server = await startDns(() => '10.0.0.5', 0)
    const port = server.address().port
    const client = createSocket('udp4')
    const reply = await new Promise<Buffer>((resolve) => {
      client.once('message', resolve)
      client.send(query('connectivitycheck.gstatic.com', 1), port, '127.0.0.1')
    })
    client.close()
    server.close()
    expect([...reply.subarray(reply.length - 4)]).toEqual([10, 0, 0, 5])
  })
})
