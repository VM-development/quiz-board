import type { IncomingMessage, ServerResponse } from 'node:http'
import type { z } from 'zod'

export const MB = 1024 * 1024
const JSON_LIMIT = 2 * MB

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly error: string,
    readonly issues?: string[],
  ) {
    super(error)
  }
}

/** Reads the whole body; past `limit` it stops listening and rejects 413 (the error handler drains a bounded rest). */
export function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (c: Buffer) => {
      size += c.length
      if (size <= limit) return void chunks.push(c)
      req.removeAllListeners('data')
      reject(new HttpError(413, 'too-large'))
    })
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

export async function readJson(req: IncomingMessage): Promise<unknown> {
  const buf = await readBody(req, JSON_LIMIT)
  try {
    return JSON.parse(buf.toString('utf8'))
  } catch {
    throw new HttpError(400, 'invalid', ['The body is not valid JSON'])
  }
}

export const issuesOf = (e: z.ZodError) => e.issues.map((i) => `${i.path.join('.') || '(body)'}: ${i.message}`)

export function send(res: ServerResponse, status: number, body: unknown, extra: Record<string, string> = {}, done?: () => void): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra })
  res.end(JSON.stringify(body), done)
}
