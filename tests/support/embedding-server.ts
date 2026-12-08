import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

const VOCABULARY = ['猫', '天气', '历史'] as const

/** Deterministic bag-of-words vector so ranking tests stay readable. */
export function mockVector(text: string): number[] {
  return VOCABULARY.map(word => (text.match(new RegExp(word, 'g')) ?? []).length)
}

export interface EmbeddingServer {
  url: string
  calls: string[][]
  /** Switch the next responses to a malformed vector shape. */
  setMalformed(value: boolean): void
  /** Override the `index` field per input; null restores the default sequence. */
  setIndexes(value: number[] | null): void
  /** Force an HTTP status for subsequent requests; null restores success. */
  setStatus(value: number | null): void
  close(): Promise<void>
}

export async function makeEmbeddingServer(t: any, options: { dimensions?: number } = {}): Promise<EmbeddingServer> {
  const calls: string[][] = []
  let malformed = false
  let indexes: number[] | null = null
  let status: number | null = null
  const dimensions = options.dimensions ?? VOCABULARY.length
  const server: Server = createServer((request, response) => {
    let body = ''
    request.setEncoding('utf8')
    request.on('data', chunk => { body += chunk })
    request.on('end', () => {
      if (request.method !== 'POST') {
        response.writeHead(405).end()
        return
      }
      let payload: any
      try {
        payload = JSON.parse(body)
      } catch {
        response.writeHead(400).end('bad json')
        return
      }
      const inputs: string[] = Array.isArray(payload?.input) ? payload.input : []
      calls.push(inputs)
      if (status !== null) {
        response.writeHead(status, { 'content-type': 'text/plain' })
        response.end('embedding failure')
        return
      }
      const data = inputs.map((text, index) => {
        const base = mockVector(text)
        const embedding = malformed
          ? [base[0], Number.NaN, ...base.slice(1)]
          : base.slice(0, dimensions)
        return { index: indexes?.[index] ?? index, embedding }
      })
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ data }))
    })
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())))
  return {
    url: `http://127.0.0.1:${port}`,
    calls,
    setMalformed(value: boolean) { malformed = value },
    setIndexes(value: number[] | null) { indexes = value },
    setStatus(value: number | null) { status = value },
    close: () => new Promise<void>(resolve => server.close(() => resolve())),
  }
}