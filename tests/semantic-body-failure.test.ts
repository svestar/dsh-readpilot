import test from 'node:test'
import assert from 'node:assert/strict'
import type { Book } from '../src/host/modules/library/book.ts'
import { createEmbeddingClient, EmbeddingError } from '../src/host/modules/search/embeddings.ts'
import { createHybridSearchProvider } from '../src/host/modules/search/hybrid.ts'
import { createLiteralSearchProvider, SearchProviderError } from '../src/host/modules/search/provider.ts'
import { createSemanticSearchProvider } from '../src/host/modules/search/semantic.ts'

const book: Book = {
  id: 'book-1',
  title: 'demo',
  path: 'demo.txt',
  format: 'txt',
  supported: true,
  size: 10,
  mtimeMs: 0,
  contentKey: 'key',
}
const chapters = [{ id: 'c001', title: '第一章', blocks: [{ type: 'p', text: '猫在窗台' }], chars: 4 }]
const ensureParsed = async () => ({ chapters }) as any
const request = {
  query: '猫在',
  books: [book],
  maxResults: 20,
  contextBefore: 0,
  contextAfter: 0,
  normalized: false,
  applyBudget: false,
}

/** Headers arrive, then the body stream breaks (timeout or connection reset). */
function responseWithBrokenBody(status = 200): typeof fetch {
  return (async () => ({
    ok: status < 400,
    status,
    headers: { get: () => null },
    async text(): Promise<string> {
      throw new TypeError('terminated')
    },
  })) as unknown as typeof fetch
}

function clientWithBrokenBody(status = 200) {
  return createEmbeddingClient(
    { endpoint: 'http://127.0.0.1:9/v1/embeddings', model: 'mock-embed', apiKeyEnv: '' },
    { fetch: responseWithBrokenBody(status) },
  )
}

test('body_failure_is_retryable', async () => {
  await assert.rejects(
    () => clientWithBrokenBody().embed(['猫在']),
    (error: any) => error instanceof EmbeddingError
      && error.retryable === true
      && /embedding response read failed/.test(error.message)
      && /terminated/.test(error.message),
  )
})

test('body_failure_keeps_status_retry_semantics', async () => {
  for (const status of [400, 429, 503]) {
    await assert.rejects(
      () => clientWithBrokenBody(status).embed(['猫在']),
      (error: any) => error instanceof EmbeddingError
        && error.retryable === (status === 429 || status >= 500)
        && error.message.includes(`HTTP ${status}`),
    )
  }
})

test('body_failure_keeps_literal', async () => {
  const semantic = createSemanticSearchProvider({
    dataDir: 'unused',
    client: async () => clientWithBrokenBody(),
    ensureParsed,
    books: async () => [book],
  })
  await assert.rejects(
    () => semantic.search(request),
    (error: any) => error instanceof SearchProviderError && error.retryable === true,
  )
  const hybrid = createHybridSearchProvider(createLiteralSearchProvider(ensureParsed), semantic)
  const result = await hybrid.search(request)
  assert.ok(result.matches.length > 0)
  assert.deepEqual([result.fallback?.from, result.limited], ['hybrid', true])
})
