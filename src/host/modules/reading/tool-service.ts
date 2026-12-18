import { buildReaderJumpUrl } from '../../../shared/jump-url.ts'
import { toLocator } from '../../../shared/contracts/location.ts'
import { buildKnowledgeSource } from '../../../shared/contracts/location.ts'
import type { Book } from '../library/book.ts'
import { bookLookupError } from '../library/book.ts'
import type { WorkspaceLanguage } from '../../../shared/contracts/library.ts'
import { ReaderError } from '../../lib/errors.ts'
import { chapterNotFound, findChapterByKey } from './chapter-key.ts'
import { buildBookDigest } from './digest.ts'
import { chapterText } from './formats.ts'
import type { ReadingService } from './service.ts'
import type { CompanionReadingRecord, CompanionReadingView } from '../../../shared/contracts/companion.ts'
import type { VisibleReadingContext } from '../../../shared/contracts/companion.ts'
import type { ReadResult } from '../../../shared/contracts/read-result.ts'
import { blockIndexAtOffset, blockRangeOf, nextBlockAtOffset } from './block-offsets.ts'
import type { BlockReadSpan } from './block-offsets.ts'
import { buildVisibleContext, visibleRangeOf } from './visible-context.ts'
import type { VisibleReadingRange } from './visible-context.ts'

const DEFAULT_READ_LIMIT = 4000
const MAX_READ_LIMIT = 8000
const TOC_WINDOW_RADIUS = 2
const ANNOTATION_LIMIT = 3
const ANNOTATION_QUOTE_LIMIT = 120
const SELECTION_PREVIEW_LIMIT = 300
const RECENT_ACTION_LIMIT = 3

function tocWindow<T extends { id: string }>(toc: readonly T[], anchorId: string | undefined): T[] {
  const index = anchorId ? toc.findIndex(item => item.id === anchorId) : -1
  const start = index < 0 ? 0 : Math.max(0, index - TOC_WINDOW_RADIUS)
  return toc.slice(start, start + TOC_WINDOW_RADIUS * 2 + 1)
}

type CompactReadingView = Omit<CompanionReadingView, 'visibleBlocks'> & { selectionTruncated?: boolean }

/**
 * The context view is a compact preview: visible block indexes move to
 * `visibleRange`/`visible`, and a full selection can reach 4000 characters.
 */
function compactReadingView(view: CompanionReadingView | undefined): CompactReadingView | null {
  if (!view) return null
  const compact: CompanionReadingView = { ...view }
  delete compact.visibleBlocks
  if (!compact.selection) return compact
  const preview = compact.selection.slice(0, SELECTION_PREVIEW_LIMIT)
  return {
    ...compact,
    selection: preview,
    ...(preview.length < compact.selection.length ? { selectionTruncated: true } : {}),
  }
}

export interface ReadingToolDependencies {
  books(): Promise<Book[]>
  findBook(books: Book[], key: unknown): Book | undefined
  reading: ReadingService
  notes(bookId: string, limit: number): Promise<{
    items: Array<{ id: string; chapterId: string; quote: string; note: string }>
    total: number
  }>
  recentActions(bookId: string): Array<{ id: string; type: string; summary: string; createdAt: number; undoable: boolean; status: string }>
  ensureSessionReading(sessionId: string): Promise<CompanionReadingRecord | undefined>
  progress(): Promise<Record<string, { chapterId?: string; chapterTitle?: string; percent?: number; updatedAt?: number }>>
  workspaceLanguage(): Promise<WorkspaceLanguage>
}

export function createReadingToolService(deps: ReadingToolDependencies) {
  // 展示截断只作用于 reader_open；内部导航/选区需要完整目录。
  async function toolOpen({ book, fullToc }: any = {}): Promise<any> {
    const language = await deps.workspaceLanguage()
    const books = await deps.books()
    const found = deps.findBook(books, book)
    if (!found) throw bookLookupError(language, book, books)
    const detail = await deps.reading.open({ bookId: found.id })
    const limit = fullToc === true ? detail.toc.length : 200
    return {
      bookId: found.id,
      title: detail.book.title,
      author: detail.book.author,
      format: found.format,
      toc: detail.toc.slice(0, limit).map(item => ({
        ...item,
        jumpUrl: buildReaderJumpUrl(found.id, item.id),
      })),
      tocTotal: detail.toc.length,
      tocTruncated: detail.toc.length > limit,
      ...(detail.scanOnly ? { scanOnly: true, pageCount: detail.pageCount } : {}),
      progress: detail.progress?.chapterId
        ? { ...detail.progress, jumpUrl: buildReaderJumpUrl(found.id, detail.progress.chapterId) }
        : detail.progress,
    }
  }

  async function toolDigest({ book, maxChars, perChapterChars }: any = {}): Promise<any> {
    const language = await deps.workspaceLanguage()
    const books = await deps.books()
    const found = deps.findBook(books, book)
    if (!found) throw bookLookupError(language, book, books)
    const parsed = await deps.reading.ensureParsed(found)
    const digest = buildBookDigest(
      parsed.chapters.map(chapter => ({
        id: chapter.id,
        title: chapter.title,
        text: chapterText(chapter),
      })),
      { maxChars, perChapterChars },
    )
    return {
      bookId: found.id,
      title: found.title,
      format: found.format,
      ...digest,
      note: language === 'en'
        ? 'This is an extractive whole-book summary, not the full text; use reader_read for a specific chapter when you need details.'
        : '这是抽取式全书摘要，不是逐字全文；需要细节时用 reader_read 读取指定章节。',
    }
  }

  async function toolContext({ book, sessionId, includeVisible }: any = {}): Promise<any> {
    const language = await deps.workspaceLanguage()
    const books = await deps.books()
    const activeReading = typeof sessionId === 'string' ? await deps.ensureSessionReading(sessionId) : undefined
    let found: Book | undefined
    if (book) {
      found = deps.findBook(books, book)
      if (!found) throw bookLookupError(language, book, books)
    } else {
      if (activeReading) found = books.find(candidate => candidate.id === activeReading.bookId)
      if (!found) {
        const progress = await deps.progress()
        found = books
          .filter(candidate => progress[candidate.id])
          .sort((left, right) => (progress[right.id].updatedAt ?? 0) - (progress[left.id].updatedAt ?? 0))[0]
      }
      if (!found) {
        throw new ReaderError(
          'no-current-book',
          language === 'en'
            ? 'No current book; use reader_books to choose one first'
            : '还没有最近阅读的书籍，请先用 reader_books 选择一本书',
        )
      }
    }
    const detail = await deps.reading.open({ bookId: found.id })
    const notes = await deps.notes(found.id, ANNOTATION_LIMIT)
    const visiblePayload = await visiblePayloadOf(found, activeReading, includeVisible === true)
    const anchorId = (activeReading?.bookId === found.id ? activeReading.view?.chapterId : undefined)
      ?? detail.progress?.chapterId
    const toc = tocWindow(detail.toc, anchorId)
    return {
      bookId: found.id,
      title: detail.book.title,
      author: detail.book.author,
      format: found.format,
      view: activeReading?.bookId === found.id ? compactReadingView(activeReading.view) : null,
      ...visiblePayload,
      readingSource: activeReading?.bookId === found.id ? activeReading.source : detail.progress ? 'progress' : null,
      readingUpdatedAt: activeReading?.bookId === found.id ? activeReading.updatedAt : detail.progress?.updatedAt ?? null,
      progress: detail.progress?.chapterId
        ? { ...detail.progress, jumpUrl: buildReaderJumpUrl(found.id, detail.progress.chapterId) }
        : detail.progress,
      toc: toc.map(item => ({
        id: item.id,
        title: item.title,
        ...(item.page === undefined ? {} : { page: item.page }),
        jumpUrl: buildReaderJumpUrl(found.id, item.id),
      })),
      tocTotal: detail.toc.length,
      tocTruncated: toc.length < detail.toc.length,
      ...(detail.scanOnly ? { scanOnly: true, pageCount: detail.pageCount } : {}),
      annotations: notes.items.map(note => {
        const quote = note.quote.slice(0, ANNOTATION_QUOTE_LIMIT)
        return {
          id: note.id,
          chapterId: note.chapterId,
          quote,
          quoteTruncated: note.quote.length > quote.length,
          hasNote: note.note.trim().length > 0,
        }
      }),
      annotationsTotal: notes.total,
      annotationsTruncated: notes.total > ANNOTATION_LIMIT,
      recentActions: deps.recentActions(found.id)
        .slice(0, RECENT_ACTION_LIMIT)
        .map(action => ({ type: action.type, summary: action.summary, status: action.status })),
    }
  }

  async function visiblePayloadOf(book: Book, activeReading: CompanionReadingRecord | undefined, includeVisible: boolean): Promise<{
    visible: VisibleReadingContext | null
    visibleRange: VisibleReadingRange | null
  }> {
    const empty = { visible: null, visibleRange: null }
    const view = activeReading?.bookId === book.id ? activeReading.view : undefined
    if (!view?.chapterId || !view.visibleBlocks?.length) return empty
    const parsed = await deps.reading.ensureParsed(book)
    const chapter = parsed.chapters.find(item => item.id === view.chapterId)
    if (!chapter) return empty
    return {
      visible: includeVisible ? buildVisibleContext(book.id, chapter, view.visibleBlocks) : null,
      visibleRange: visibleRangeOf(chapter, view.visibleBlocks),
    }
  }

  async function toolRead({ book, chapter: chapterKey, offset, limit, blockStart, blockEnd }: any = {}): Promise<ReadResult> {
    const language = await deps.workspaceLanguage()
    const books = await deps.books()
    const found = deps.findBook(books, book)
    if (!found) throw bookLookupError(language, book, books)
    const parsed = await deps.reading.ensureParsed(found)
    const hasChapterKey = chapterKey !== undefined && chapterKey !== null && String(chapterKey).trim() !== ''
    const target = hasChapterKey
      ? findChapterByKey(parsed.chapters, chapterKey)
      : parsed.chapters[0]
    if (!target) {
      throw hasChapterKey
        ? chapterNotFound(language, chapterKey, parsed.chapters)
        : new ReaderError(
          'chapter-not-found',
          language === 'en' ? 'This book has no readable chapter' : '这本书没有可读的章节',
        )
    }
    const text = chapterText(target)
    const hasBlockRange = blockStart !== undefined || blockEnd !== undefined
    if (hasBlockRange && offset !== undefined) {
      throw new ReaderError(
        'invalid-read',
        language === 'en'
          ? 'Use either blockStart/blockEnd or offset, not both'
          : '不能同时使用 offset 与 blockStart/blockEnd',
      )
    }
    let requested: BlockReadSpan | null = null
    let start: number
    if (hasBlockRange) {
      const first = blockStart === undefined ? 0 : blockStart
      const last = blockEnd === undefined ? first : blockEnd
      requested = blockRangeOf(target, first, last)
      if (!requested) {
        throw new ReaderError(
          'block-not-found',
          language === 'en' ? 'Block range is outside the chapter' : '块范围超出章节范围',
        )
      }
      start = requested.start
    } else {
      start = Math.min(Math.max(Number.isInteger(offset) ? offset : 0, 0), text.length)
    }
    const maxSize = Math.min(Math.max(Number.isInteger(limit) ? limit : DEFAULT_READ_LIMIT, 200), MAX_READ_LIMIT)
    const size = requested ? Math.min(maxSize, requested.end - start) : maxSize
    const slice = text.slice(start, start + size)
    const nextOffset = start + slice.length
    const coveredEnd = nextOffset
    const rangeDone = requested ? coveredEnd >= requested.end : false
    const actualBlockEnd = requested
      ? rangeDone
        ? requested.blockEnd
        : blockIndexAtOffset(target.blocks, Math.max(start, coveredEnd - 1))
      : undefined
    const jumpUrl = buildReaderJumpUrl(found.id, target.id, start)
    const result: ReadResult = {
      bookId: found.id,
      bookTitle: found.title,
      chapterId: target.id,
      chapterTitle: target.title,
      offset: start,
      limit: size,
      text: slice,
      nextOffset,
      hasMore: nextOffset < text.length,
      locator: toLocator({ bookId: found.id, chapterId: target.id, offset: start }),
      jumpUrl,
      source: buildKnowledgeSource({
        location: {
          bookId: found.id,
          chapterId: target.id,
          blockIndex: requested?.blockStart ?? blockIndexAtOffset(target.blocks, start),
          offset: start,
        },
        bookTitle: found.title,
        chapterTitle: target.title,
        jumpUrl,
      }),
      range: {
        start,
        end: nextOffset,
        ...(requested ? { blockStart: requested.blockStart, blockEnd: actualBlockEnd } : {}),
      },
    }
    if (requested) {
      result.blockStart = requested.blockStart
      result.blockEnd = actualBlockEnd as number
      result.nextBlock = rangeDone ? null : nextBlockAtOffset(target.blocks, coveredEnd)
    }
    return result
  }

  return { toolOpen, toolDigest, toolContext, toolRead }
}
