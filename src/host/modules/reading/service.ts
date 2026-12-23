import type {
  ChapterContent,
  EpubAssetResult,
  EpubDocumentResult,
  OpenResult,
  PageViewResult,
} from '../../../shared/contracts/reading.ts'
import type { ReadingProgress, Settings } from '../../../shared/contracts/library.ts'
import type { Book } from '../library/book.ts'
import { createReadingAssets } from './assets.ts'
import { loadProgress, readingProgressEntry } from './progress-store.ts'
import { createBookParser, type BookParser } from './parse.ts'
import { createReadingOpen } from './open.ts'
import { createReadingProgress } from './progress.ts'
import { enqueueWrite } from '../../lib/write-queue.ts'
import type { BookCacheRecord } from './cache-store.ts'

export interface ReadingServiceDependencies {
  dataDir: string
  resolveBook(bookId: unknown): Promise<Book>
  currentSettings(): Promise<Settings>
  maxBookBytes?: number
  onBookOpened?(bookId: string): Promise<void> | void
}

export interface ReadingService {
  ensureParsed(book: Book): Promise<BookCacheRecord>
  open(payload?: { bookId?: unknown }): Promise<OpenResult>
  chapter(payload?: { bookId?: unknown; chapterId?: unknown }): Promise<ChapterContent>
  saveReadingProgress(payload?: any): Promise<{ bookId: string; chapterId: string }>
  pageView(payload?: any): Promise<PageViewResult>
  readingProgress(payload?: { bookId?: unknown }): Promise<ReadingProgress | null>
  pdfPage(payload?: any): Promise<{ png: Buffer; contentType: string; cacheControl?: string }>
  cover(payload?: any): Promise<{ bytes: Buffer; contentType: string; cacheControl?: string }>
  epubDocument(payload?: any): Promise<EpubDocumentResult & { cacheControl?: string }>
  epubAsset(payload?: any): Promise<EpubAssetResult & { cacheControl?: string }>
  bookAsset(payload?: any): Promise<{ bytes: Buffer; contentType: string }>
}

export function createReadingService(deps: ReadingServiceDependencies): ReadingService {
  const parser: BookParser = createBookParser({ dataDir: deps.dataDir, maxBookBytes: deps.maxBookBytes })
  const progress = async (bookId: string): Promise<ReadingProgress | null> =>
    enqueueWrite(`progress:${deps.dataDir}`, async () => (await loadProgress(deps.dataDir))[bookId] ?? null)
  const open = createReadingOpen({
    resolveBook: deps.resolveBook,
    parser,
    progress,
    libraryDir: async () => (await deps.currentSettings()).libraryDir,
    onBookOpened: deps.onBookOpened,
  })
  const saveReadingProgress = createReadingProgress({ dataDir: deps.dataDir, resolveBook: deps.resolveBook })
  const assets = createReadingAssets({
    dataDir: deps.dataDir,
    resolveBook: deps.resolveBook,
    currentSettings: deps.currentSettings,
  })

  return {
    ensureParsed: book => parser.ensureParsed(book),
    open: open.open,
    chapter: open.chapter,
    saveReadingProgress,
    readingProgress: async payload => readingProgressEntry(await loadProgress(deps.dataDir), payload?.bookId),
    ...assets,
  }
}
