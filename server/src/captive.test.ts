import { connect } from 'node:net'
import { describe, expect, it } from 'vitest'
import { captiveResponse, startCaptive, type CaptiveOptions } from './captive'

const opts = (markOnline: boolean, joined: boolean): CaptiveOptions => ({
  playUrl: () => 'http://192.168.1.10:4000/play?room=ABCD',
  markOnline: () => markOnline,
  hasJoined: () => joined,
})

describe('captiveResponse', () => {
  it('redirects everything to the play page by default', () => {
    const r = captiveResponse('captive.apple.com', '/hotspot-detect.html', '192.168.1.50', opts(false, true))
    expect(r.status).toBe(302)
    expect(r.headers.Location).toBe('http://192.168.1.10:4000/play?room=ABCD')
    expect(r.headers['Cache-Control']).toBe('no-store')
  })
  it('redirects players who have not joined even with markOnline', () => {
    expect(captiveResponse('connectivitycheck.gstatic.com', '/generate_204', '192.168.1.50', opts(true, false)).status).toBe(302)
  })
  it('reports "online" to joined players when markOnline is on', () => {
    const apple = captiveResponse('captive.apple.com', '/hotspot-detect.html', '192.168.1.50', opts(true, true))
    expect(apple.status).toBe(200)
    expect(apple.body).toContain('Success')
    expect(captiveResponse('connectivitycheck.gstatic.com', '/generate_204', 'x', opts(true, true)).status).toBe(204)
    expect(captiveResponse('www.msftconnecttest.com', '/connecttest.txt', 'x', opts(true, true)).body).toBe('Microsoft Connect Test')
    expect(captiveResponse('example.com', '/news', 'x', opts(true, true)).status).toBe(302)
  })
  it('serves the redirect over HTTP', async () => {
    const server = await startCaptive(opts(false, false), 0)
    const addr = server.address()
    const port = typeof addr === 'object' && addr ? addr.port : 0
    const res = await fetch(`http://127.0.0.1:${port}/generate_204`, { redirect: 'manual' })
    server.close()
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('http://192.168.1.10:4000/play?room=ABCD')
  })
  it('survives malformed request targets', async () => {
    const server = await startCaptive(opts(false, false), 0)
    const addr = server.address()
    const port = typeof addr === 'object' && addr ? addr.port : 0
    const raw = await new Promise<string>((resolve, reject) => {
      const s = connect(port, '127.0.0.1', () => s.write('GET // HTTP/1.1\r\nHost: x\r\n\r\n'))
      let data = ''
      s.on('data', (d) => { data += d; if (data.includes('\r\n\r\n')) s.destroy() })
      s.on('close', () => resolve(data))
      s.on('error', reject)
    })
    expect(raw.split('\r\n')[0]).toContain('302')
    const res = await fetch(`http://127.0.0.1:${port}/generate_204`, { redirect: 'manual' })
    server.close()
    expect(res.status).toBe(302)
  })
  it('only treats the exact Apple host as Apple', () => {
    expect(captiveResponse('captive.apple.com.evil.test', '/x', 'x', opts(true, true)).status).toBe(302)
    expect(captiveResponse('captive.apple.com:80', '/x', 'x', opts(true, true)).status).toBe(200)
  })
})
