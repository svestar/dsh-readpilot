import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { createSearchModule } from '../src/host/modules/search/index.ts'
import { createSemanticIndexBuilder } from '../src/host/modules/search/index-build.ts'
import { deleteSemanticIndex, pruneSemanticIndexes } from '../src/host/modules/search/index-store.ts'
import { semanticConfigKey } from '../src/host/modules/search/semantic-config.ts'
import { makeLibrary } from './support/api-helpers.ts'
import { makeEmbeddingServer } from './support/embedding-server.ts'

const CHAPTERS = [{ id: 'c1', title: 'C', blocks: [{ type: 'p', text: '猫在窗台' }], chars: 4 }] as any
const FAST_CLIENT = { model: 'mock-embed', async embed() { return [[1, 0]] } }
const ENABLED = { read: async () => ({ enabled: true, consentedAt: '2026-12-14T00:00:00.000Z', consentedConfigKey: 'mock-key', config: null }) }

async function settle(builder: { status(): any }): Promise<any> {
  while (builder.status().running) await new Promise(resolve => setTimeout(resolve, 5))
  return builder.status()
}

test('builder_skips_book_deleted_after_membership_check', async t => {
  const { data } = await makeLibrary(t)
  const entry = { id: 'book1', contentKey: 'content1', supported: true } as any
  let reads = 0
  const builder = createSemanticIndexBuilder({
    dataDir: data,
    books: async () => {
      reads += 1
      // 第 3 次读取是构建前成员校验：完成删除清理后仍返回旧快照。
      if (reads === 3) {
        await deleteSemanticIndex(data, 'book1')
        return [entry]
      }
      return [entry]
    },
    ensureParsed: async () => ({ chapters: CHAPTERS }) as any,
    client: async () => FAST_CLIENT,
    settings: ENABLED,
  })
  await builder.start()
  const status = await settle(builder)
  assert.deepEqual([status.indexed, status.skipped, status.failed, status.done], [0, 1, 0, 1])
  assert.equal(existsSync(join(data, 'embeddings', 'book1.json')), false)
})

test('search_skips_build_for_removed_book', async t => {
  const server = await makeEmbeddingServer(t)
  const { data } = await makeLibrary(t)
  const config = { endpoint: `${server.url}/v1/embeddings`, model: 'mock-embed', apiKeyEnv: '' }
  const entries = ['book1', 'book2'].map(id => ({
    id, title: id, contentKey: `c-${id}`, path: `${id}.txt`, size: 10, supported: true,
  })) as any[]
  let current = [...entries]
  let parses = 0
  const search = createSearchModule({
    dataDir: data,
    resolveBook: async bookId => entries.find(entry => entry.id === bookId)!,
    libraryBooks: async () => current,
    ensureParsed: async book => {
      parses += 1
      current = current.filter(entry => entry.id !== book.id)
      await deleteSemanticIndex(data, book.id)
      await pruneSemanticIndexes(data, new Set(current.map(entry => entry.id)))
      return { chapters: CHAPTERS } as any
    },
    semantic: config,
  })
  await search.semanticSettings.write({
    enabled: true,
    consentedAt: '2026-12-14T00:00:00.000Z',
    consentedConfigKey: semanticConfigKey(config),
  })
  const chapter = await search.search({ bookId: 'book1', query: '猫在', scope: 'book', chapter: 'c1', mode: 'semantic' })
  const book = await search.search({ bookId: 'book2', query: '猫在', scope: 'book', mode: 'semantic' })
  assert.deepEqual(server.calls, [['猫在'], ['猫在']])
  assert.deepEqual([chapter.truncated, book.truncated], [true, true])
  assert.deepEqual([chapter.matches.length, book.matches.length], [0, 0])
  assert.deepEqual(
    [existsSync(join(data, 'embeddings', 'book1.json')), existsSync(join(data, 'embeddings', 'book2.json'))],
    [false, false],
  )
  assert.ok(parses >= 2)
})
