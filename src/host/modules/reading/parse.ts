import { readFile, stat } from 'node:fs/promises'
import { chapterText, isSupportedFormat, parseBookAsync, type ParsedBook } from './formats.ts'
import { loadBookCache, saveBookCache, type BookCacheRecord } from './cache-store.ts'
import { markChapterReferencesUnresolved, migrateChapterReferences } from './chapter-migration.ts'
import type { Book } from '../library/book.ts'
import { ReaderError } from '../../lib/errors.ts'

const PARSER_VERSION = 15
const DEFAULT_MAX_BOOK_BYTES = 100 * 1024 * 1024
const MIN_LEGACY_CONTENT_ANCHOR = 4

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
    // 旧缓存没有内容键时只能对照解析结果判断内容是否改变；仅凭当前书带键不能认定源文件已变化。
    // 解析器升级允许旧文本被重新切分或补出先前漏掉的文字，但源信息未变时旧文本仍须整体保留；
    // 只忽略旧解析器误当成正文的 Markdown 围栏行。
    const legacyContentMatches = Boolean(cached && !cachedHasKey && bookHasKey && (
      sameParsedChapters(cached, parsed)
      || (cached.parserVersion < PARSER_VERSION
        && cached.source?.mtimeMs === book.mtimeMs
        && cached.source?.size === book.size
        && legacyContentPreserved(cached, parsed))
    ))
    const contentChanged = hasBothKeys
      ? cachedKey !== book.contentKey
      : legacyContentMatches
        ? false
        : cachedHasKey !== bookHasKey || cached?.source?.mtimeMs !== book.mtimeMs || cached?.source?.size !== book.size
    const sourceUnchanged = hasBothKeys
      ? cachedKey === book.contentKey
      : legacyContentMatches
        ? true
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

/** 缺内容键的旧缓存只有在新解析结果章节标题与正文完全一致时才视为源文件未变。 */
function sameParsedChapters(cached: BookCacheRecord, parsed: ParsedBook): boolean {
  const oldChapters = cached.chapters ?? []
  if (oldChapters.length !== parsed.chapters.length) return false
  return oldChapters.every((chapter, index) => {
    const next = parsed.chapters[index]
    return chapter.title === next.title && chapterText(chapter) === chapterText(next)
  })
}

/** 旧解析器结果可能重切章节或补出文字；旧标题和正文须全部保留，只放行围栏泄漏这种已知旧解析产物。 */
function legacyContentPreserved(cached: BookCacheRecord, parsed: ParsedBook): boolean {
  const newText = parsed.chapters
    .map(chapter => squashContent(`${chapter.title}\n${chapterText(chapter)}`))
    .join('')
  if (!newText) return false
  let preserved = 0
  for (const chapter of cached.chapters ?? []) {
    const title = typeof chapter.title === 'string' ? squashContent(chapter.title) : ''
    if (title && !newText.includes(title)) return false
    for (const block of Array.isArray(chapter.blocks) ? chapter.blocks : []) {
      const raw = typeof block.text === 'string' ? block.text : ''
      const text = squashContent(raw)
      if (!text) continue
      if (/^(?:`{3,}|~{3,})/.test(raw.trim())) continue
      if (!newText.includes(text)) return false
      preserved += text.length
    }
  }
  return preserved >= MIN_LEGACY_CONTENT_ANCHOR
}

function squashContent(value: string): string {
  return value.replace(/\s+/g, '')
}
