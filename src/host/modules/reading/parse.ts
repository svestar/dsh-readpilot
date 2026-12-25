import { readFile, stat } from 'node:fs/promises'
import { isSupportedFormat, parseBookAsync } from './formats.ts'
import { loadBookCache, saveBookCache, type BookCacheRecord } from './cache-store.ts'
import { markChapterReferencesUnresolved, migrateChapterReferences } from './chapter-migration.ts'
import type { Book } from '../library/book.ts'
import { ReaderError } from '../../lib/errors.ts'

const PARSER_VERSION = 14
const DEFAULT_MAX_BOOK_BYTES = 100 * 1024 * 1024

export interface BookParser {
  ensureParsed(book: Book): Promise<BookCacheRecord>
}

export function createBookParser({
  dataDir,
  maxBookBytes = DEFAULT_MAX_BOOK_BYTES,
}: {
  dataDir: string
  maxBookBytes?: number
}): BookParser {
  const inFlight = new Map<string, Promise<BookCacheRecord>>()

  async function parseAndCache(book: Book): Promise<BookCacheRecord> {
    if (!isSupportedFormat(book.format)) {
      throw new ReaderError('unsupported-format', `暂不支持 ${book.format} 格式，当前支持 txt 与 md`)
    }
    const cached = await loadBookCache(dataDir, book.id)
    if (
      cached
      && cached.parserVersion === PARSER_VERSION
      && cached.source
      && cached.source.mtimeMs === book.mtimeMs
      && cached.source.size === book.size
      && sourceMatches(cached.source.contentKey, book.contentKey)
    ) {
      return cached
    }
    const info = await stat(book.path)
    if (info.size > maxBookBytes) {
      throw new ReaderError('book-too-large', `书籍超过 ${Math.round(maxBookBytes / 1024 / 1024)} MB 限制`)
    }
    const buffer = await readFile(book.path)
    const parsed = await parseBookAsync(buffer, book.format, book.path)
    let migrationPending = false
    const cachedKey = cached?.source?.contentKey
    const cachedHasKey = typeof cachedKey === 'string' && cachedKey !== ''
    const bookHasKey = typeof book.contentKey === 'string' && book.contentKey !== ''
    const hasBothKeys = cachedHasKey && bookHasKey
    const contentChanged = hasBothKeys
      ? cachedKey !== book.contentKey
      : cachedHasKey !== bookHasKey || cached?.source?.mtimeMs !== book.mtimeMs || cached?.source?.size !== book.size
    const sourceUnchanged = hasBothKeys
      ? cachedKey === book.contentKey
      : !cachedHasKey && !bookHasKey && cached?.source?.mtimeMs === book.mtimeMs && cached?.source?.size === book.size
    if (cached && cached.source) {
      if (contentChanged) {
        try {
          await markChapterReferencesUnresolved({ dataDir, bookId: book.id })
        } catch {
          // 标记失败不阻止本次阅读，也不推进缓存版本；旧缓存留待下次重试。
          migrationPending = true
        }
      } else if (cached.parserVersion !== PARSER_VERSION && sourceUnchanged) {
        try {
          await migrateChapterReferences({
            dataDir,
            bookId: book.id,
            oldChapters: cached.chapters ?? [],
            newChapters: parsed.chapters,
            targetVersion: PARSER_VERSION,
          })
        } catch {
          // 迁移失败不阻止本次阅读，也不推进缓存版本；旧缓存与记录级标记留待下次重试。
          migrationPending = true
        }
      }
    }
    const record: BookCacheRecord = {
      parserVersion: PARSER_VERSION,
      source: {
        path: book.path,
        mtimeMs: info.mtimeMs,
        size: info.size,
        ...(typeof book.contentKey === 'string' && book.contentKey ? { contentKey: book.contentKey } : {}),
      },
      ...parsed,
    }
    if (!migrationPending) await saveBookCache(dataDir, book.id, record)
    return record
  }

  function ensureParsed(book: Book): Promise<BookCacheRecord> {
    const running = inFlight.get(book.id)
    if (running) return running
    const task = parseAndCache(book).finally(() => {
      if (inFlight.get(book.id) === task) inFlight.delete(book.id)
    })
    inFlight.set(book.id, task)
    return task
  }

  return { ensureParsed }
}

/** Content fingerprint beats stat; legacy fixtures without one keep the stat check. */
function sourceMatches(cachedKey: string | undefined, bookKey: string | undefined): boolean {
  if (typeof bookKey !== 'string' || bookKey === '') return true
  return typeof cachedKey === 'string' && cachedKey !== '' && cachedKey === bookKey
}
