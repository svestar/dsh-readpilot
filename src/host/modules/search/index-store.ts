import { readdir, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { readJson, writeJson } from '../../lib/fs-json.ts'
import { enqueueWrite } from '../../lib/write-queue.ts'
import { chapterText, type Chapter } from '../reading/formats.ts'
import type { Book } from '../library/book.ts'
import type { EmbeddingClient } from './embeddings.ts'

const EMBEDDINGS_DIR = 'embeddings'
const CHUNK_CHARS = 1_200
const CHUNK_OVERLAP = 200
const EMBED_BATCH = 24
const MAX_CHUNKS = 800
const BOOK_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/

export interface SemanticChunk { chapterId: string; offset: number; length: number; vector: number[] }

export interface SemanticIndex {
  version: 1
  model: string
  contentKey: string
  configFingerprint: string
  dimensions: number
  truncated: boolean
  createdAt: string
  chunks: SemanticChunk[]
}

export interface ChapterChunk { chapterId: string; offset: number; length: number }

/** Fixed-size overlapping windows over one chapter's canonical text. */
export function chapterChunks(chapterId: string, text: string): ChapterChunk[] {
  if (!text.trim()) return []
  const chunks: ChapterChunk[] = []
  let offset = 0
  while (offset < text.length) {
    const end = Math.min(text.length, offset + CHUNK_CHARS)
    if (text.slice(offset, end).trim()) {
      chunks.push({ chapterId, offset, length: end - offset })
    }
    if (end >= text.length) break
    offset = end - CHUNK_OVERLAP
  }
  return chunks
}

function indexDir(dataDir: string): string {
  return join(dataDir, EMBEDDINGS_DIR)
}

function indexPath(dataDir: string, bookId: string): string {
  return join(indexDir(dataDir), `${bookId}.json`)
}

// 所有索引写入、删除和清空共用同一队列，版本号阻止清理期间开始的构建写回。
const generations = new Map<string, number>()
const activeBooks = new Map<string, Map<string, number>>()

/** 测试专用同步钩子；生产调用不传，用于在判定与删除前后插入确定性 barrier。 */
export interface SemanticIndexTestHooks { beforeScan?(): Promise<void> | void; beforeRemove?(): Promise<void> | void }

function indexQueueKey(dataDir: string): string {
  return `semantic-index:${dataDir}`
}

function bookGenerationKey(dataDir: string, bookId: string): string {
  return `semantic-index-book:${dataDir}:${bookId}`
}

function generationOf(key: string): number {
  return generations.get(key) ?? 0
}

function invalidate(key: string): void { generations.set(key, generationOf(key) + 1) }

function invalidateAfter<T>(key: string, task: () => Promise<T>): Promise<T> {
  return task().finally(() => invalidate(key))
}

export type SemanticIndexGeneration = { dir: number; book: number; release(): void }

/**
 * Snapshot taken before membership validation; delete/clear/prune after it invalidate the write.
 * The book stays visible to prune until release, closing the membership-check/build gap.
 */
export function captureSemanticIndexGeneration(dataDir: string, bookId: string): SemanticIndexGeneration {
  const dir = generationOf(indexQueueKey(dataDir))
  const book = generationOf(bookGenerationKey(dataDir, bookId))
  const active = activeBooks.get(dataDir) ?? new Map<string, number>()
  activeBooks.set(dataDir, active)
  active.set(bookId, (active.get(bookId) ?? 0) + 1)
  return {
    dir,
    book,
    release() {
      const count = active.get(bookId) ?? 0
      if (count <= 1) active.delete(bookId)
      else active.set(bookId, count - 1)
      if (active.size === 0) activeBooks.delete(dataDir)
    },
  }
}

function vectorOf(value: unknown, dimensions: number): number[] | null {
  if (!Array.isArray(value) || value.length !== dimensions) return null
  if (!value.every(item => typeof item === 'number' && Number.isFinite(item))) return null
  return value as number[]
}

function indexOf(value: unknown, book: Book, model: string, configFingerprint: string): SemanticIndex | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Partial<SemanticIndex>
  if (record.version !== 1 || record.model !== model || record.contentKey !== book.contentKey) return null
  if (typeof record.configFingerprint !== 'string' || record.configFingerprint !== configFingerprint) return null
  if (!Number.isInteger(record.dimensions) || (record.dimensions ?? 0) <= 0) return null
  const dimensions = record.dimensions as number
  if (typeof record.createdAt !== 'string' || typeof record.truncated !== 'boolean') return null
  if (!Array.isArray(record.chunks)) return null
  const chunks: SemanticChunk[] = []
  for (const chunk of record.chunks) {
    if (!chunk || typeof chunk !== 'object') return null
    const candidate = chunk as Partial<SemanticChunk>
    const chapterId = candidate.chapterId
    const offset = candidate.offset
    const length = candidate.length
    if (typeof chapterId !== 'string' || !Number.isInteger(offset) || !Number.isInteger(length)) return null
    if ((length as number) <= 0) return null
    const vector = vectorOf(candidate.vector, dimensions)
    if (!vector) return null
    chunks.push({ chapterId, offset: offset as number, length: length as number, vector })
  }
  return { ...record as SemanticIndex, chunks }
}

export async function loadSemanticIndex(
  dataDir: string,
  book: Book,
  model: string,
  configFingerprint: string,
): Promise<SemanticIndex | null> {
  if (!BOOK_ID_PATTERN.test(book.id)) return null
  const value = await readJson<unknown>(indexPath(dataDir, book.id), null)
  return indexOf(value, book, model, configFingerprint)
}

export async function buildSemanticIndex(options: {
  dataDir: string
  book: Book
  chapters: readonly Chapter[]
  client: EmbeddingClient
  configFingerprint: string
  index?: string
  /** Keep the result in memory only; chapter-scoped searches must not write a partial book index. */
  persist?: boolean
  /** Called when the queued write was dropped because a delete/prune/clear invalidated this build. */
  onPersistSkipped?(): void
  /** Generation snapshot captured before membership validation instead of at build start. */
  generation?: SemanticIndexGeneration
}): Promise<SemanticIndex> {
  const { dataDir, book, chapters, client, configFingerprint } = options
  if (!BOOK_ID_PATTERN.test(book.id)) throw new Error(`invalid book id for semantic index: ${book.id}`)
  const queueKey = indexQueueKey(dataDir)
  const bookKey = bookGenerationKey(dataDir, book.id)
  const generation = options.generation ?? captureSemanticIndexGeneration(dataDir, book.id)
  const ownsGeneration = options.generation === undefined
  const { dir: dirGeneration, book: bookGeneration } = generation
  try {
    const pending: Array<{ chapterId: string; offset: number; length: number; text: string }> = []
    let truncated = false
    for (const chapter of chapters) {
      if (chapter.skip) continue
      const text = chapterText(chapter)
      for (const chunk of chapterChunks(chapter.id, text)) {
        if (pending.length >= MAX_CHUNKS) {
          truncated = true
          break
        }
        pending.push({ ...chunk, text: text.slice(chunk.offset, chunk.offset + chunk.length) })
      }
      if (truncated) break
    }
    const chunks: SemanticChunk[] = []
    let dimensions = 0
    for (let start = 0; start < pending.length; start += EMBED_BATCH) {
      const batch = pending.slice(start, start + EMBED_BATCH)
      const vectors = await client.embed(batch.map(item => item.text))
      if (vectors.length !== batch.length) throw new Error('embedding provider returned a partial batch')
      vectors.forEach((vector, index) => {
        if (!Array.isArray(vector) || vector.length === 0) throw new Error('embedding provider returned an empty vector')
        if (dimensions === 0) dimensions = vector.length
        if (vector.length !== dimensions) throw new Error('embedding provider returned inconsistent dimensions')
        const item = batch[index]
        chunks.push({ chapterId: item.chapterId, offset: item.offset, length: item.length, vector })
      })
    }
    const index: SemanticIndex = {
      version: 1,
      model: client.model,
      contentKey: book.contentKey,
      configFingerprint,
      dimensions: dimensions || 1,
      truncated,
      createdAt: new Date().toISOString(),
      chunks,
    }
    if (options.persist !== false) {
      await enqueueWrite(queueKey, async () => {
        if (generationOf(queueKey) !== dirGeneration || generationOf(bookKey) !== bookGeneration) {
          options.onPersistSkipped?.()
          return
        }
        await writeJson(indexPath(dataDir, book.id), index)
      })
    }
    return index
  } finally {
    if (ownsGeneration) generation.release()
  }
}

async function removeIndex(dataDir: string, bookId: string, hooks?: SemanticIndexTestHooks): Promise<void> {
  await invalidateAfter(bookGenerationKey(dataDir, bookId), async () => {
    await hooks?.beforeRemove?.()
    await rm(indexPath(dataDir, bookId), { recursive: true, force: true })
  })
}

export async function deleteSemanticIndex(dataDir: string, bookId: string, hooks?: SemanticIndexTestHooks): Promise<void> {
  if (!BOOK_ID_PATTERN.test(bookId)) return
  await enqueueWrite(indexQueueKey(dataDir), () => removeIndex(dataDir, bookId, hooks))
}

export async function semanticIndexStats(dataDir: string, bookIds?: ReadonlySet<string>): Promise<{ books: number; bytes: number }> {
  const files = await readdir(indexDir(dataDir)).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return []
    throw error
  })
  let books = 0
  let bytes = 0
  for (const file of files) {
    if (!file.endsWith('.json')) continue
    if (bookIds && !bookIds.has(file.slice(0, -'.json'.length))) continue
    try {
      const info = await stat(join(indexDir(dataDir), file))
      if (!info.isFile()) continue
      books += 1
      bytes += info.size
    } catch {
      // A concurrently removed index is simply absent.
    }
  }
  return { books, bytes }
}

export async function clearSemanticIndexes(dataDir: string, hooks?: SemanticIndexTestHooks): Promise<number> {
  const queueKey = indexQueueKey(dataDir)
  return await enqueueWrite(queueKey, () => invalidateAfter(queueKey, async () => {
    const before = await semanticIndexStats(dataDir)
    await hooks?.beforeRemove?.()
    await rm(indexDir(dataDir), { recursive: true, force: true })
    return before.books
  }))
}

function invalidateInactiveBooks(dataDir: string, bookIds: ReadonlySet<string>): void {
  const active = activeBooks.get(dataDir)
  if (!active) return
  for (const bookId of active.keys()) {
    if (!bookIds.has(bookId)) invalidate(bookGenerationKey(dataDir, bookId))
  }
}

/** Remove indexes whose book is no longer present in the library. */
export async function pruneSemanticIndexes(dataDir: string, bookIds: ReadonlySet<string>, hooks?: SemanticIndexTestHooks): Promise<number> {
  const queueKey = indexQueueKey(dataDir)
  return await enqueueWrite(queueKey, async () => {
    try {
      invalidateInactiveBooks(dataDir, bookIds)
      await hooks?.beforeScan?.()
      const files = await readdir(indexDir(dataDir)).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return null
        throw error
      })
      if (!files) return 0
      let removed = 0
      for (const file of files) {
        if (!file.endsWith('.json')) continue
        const bookId = file.slice(0, -'.json'.length)
        if (bookIds.has(bookId)) continue
        await removeIndex(dataDir, bookId, hooks)
        removed += 1
      }
      return removed
    } finally {
      // 删除循环期间启动的构建不在起始快照里，收尾时再按活跃构建失效一次。
      invalidateInactiveBooks(dataDir, bookIds)
    }
  })
}
