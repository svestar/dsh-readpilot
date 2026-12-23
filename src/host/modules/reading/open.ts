import { stat } from 'node:fs/promises'
import { dirname, resolve, sep } from 'node:path'
import type { Chapter } from './formats.ts'
import type { BookCacheRecord } from './cache-store.ts'
import type {
  ChapterContent,
  OpenResult,
  OutlineItem,
  TextBlock,
  TocItem,
} from '../../../shared/contracts/reading.ts'
import type { Book } from '../library/book.ts'
import { ReaderError } from '../../lib/errors.ts'
import type { BookParser } from './parse.ts'
import { isRelativeImageSrc, rewriteInlineImages } from './markdown-images.ts'

export interface ReadingOpenDependencies {
  resolveBook(bookId: unknown): Promise<Book>
  parser: BookParser
  progress(bookId: string): Promise<import('../../../shared/contracts/library.ts').ReadingProgress | null>
  /** 书库根：书内图片按书目录解析相对路径，按书库根判定是否越界；未接线时只在书目录内取版本。 */
  libraryDir?(): Promise<string | null>
  onBookOpened?(bookId: string): Promise<void> | void
}

export interface ReadingOpenService {
  open(payload?: { bookId?: unknown }): Promise<OpenResult>
  chapter(payload?: { bookId?: unknown; chapterId?: unknown }): Promise<ChapterContent>
}

export function createReadingOpen({ resolveBook, parser, progress, libraryDir, onBookOpened }: ReadingOpenDependencies): ReadingOpenService {
  async function loadChapter({ bookId, chapterId }: { bookId?: unknown; chapterId?: unknown } = {}): Promise<{ book: Book; parsed: BookCacheRecord; chapter: Chapter }> {
    const book = await resolveBook(bookId)
    const parsed = await parser.ensureParsed(book)
    const chapter = parsed.chapters.find(candidate => candidate.id === chapterId) ?? parsed.chapters[0]
    if (!chapter) throw new ReaderError('chapter-not-found', '这本书没有可读的章节')
    return { book, parsed, chapter }
  }

  async function open({ bookId }: { bookId?: unknown } = {}): Promise<OpenResult> {
    const book = await resolveBook(bookId)
    await onBookOpened?.(book.id)
    if (!book.supported) {
      return { book, supported: false, toc: [], progress: await progress(book.id) }
    }
    // 解析可能触发旧章节引用迁移，进度必须在迁移完成后再读。
    const parsed = await parser.ensureParsed(book)
    const readingProgress = await progress(book.id)
    if (parsed.chapters.length === 0) {
      if (book.format === 'pdf' && (parsed.pageCount ?? 0) > 0) {
        return {
          book: { ...book, author: parsed.author || '' },
          supported: true,
          toc: [{ id: 'scan', title: book.title, chars: 0, page: 1 }],
          outline: (Array.isArray(parsed.outline) ? parsed.outline : []).map(item => ({
            id: item.id,
            title: item.title,
            level: item.level,
            page: item.page,
          })),
          progress: readingProgress,
          scanOnly: true,
          pageCount: parsed.pageCount,
        }
      }
      throw new ReaderError(
        'no-extractable-text',
        book.format === 'pdf'
          ? '这个 PDF 没有可提取的文本层；扫描版需要 OCR，当前不支持'
          : '这本书没有可提取的文本',
      )
    }
    const visibleChapters = parsed.chapters.filter(chapter => !chapter.skip)
    const tocSource = visibleChapters.length > 0 ? visibleChapters : parsed.chapters
    const chapterByPage = new Map<number, Chapter>()
    for (const chapter of parsed.chapters) {
      if (Number.isInteger(chapter.page) && !chapterByPage.has(chapter.page as number)) {
        chapterByPage.set(chapter.page as number, chapter)
      }
    }
    return {
      book: { ...book, author: parsed.author || '' },
      supported: true,
      toc: tocSource.map(chapter => {
        const item: TocItem = { id: chapter.id, title: chapter.title, chars: chapter.chars }
        if (Number.isInteger(chapter.page)) item.page = chapter.page
        if (typeof chapter.href === 'string') item.href = chapter.href
        return item
      }),
      outline: (Array.isArray(parsed.outline) ? parsed.outline : []).map(item => {
        const chapter = chapterByPage.get(item.page)
        const outlineItem: OutlineItem = {
          id: item.id,
          title: item.title,
          level: item.level,
          page: item.page,
          ...(chapter ? { chapterId: chapter.id } : {}),
        }
        return outlineItem
      }),
      progress: readingProgress,
      ...(typeof parsed.reflowConfidence === 'number' ? { reflowConfidence: parsed.reflowConfidence } : {}),
      ...(parsed.reflowNotes?.length ? { reflowNotes: parsed.reflowNotes } : {}),
    }
  }

  async function chapter({ bookId, chapterId }: { bookId?: unknown; chapterId?: unknown } = {}): Promise<ChapterContent> {
    const loaded = await loadChapter({ bookId, chapterId })
    // 先收集书内相对图片，再异步取每张图片自己的版本，最后按版本构造 URL。
    const sources = new Set<string>()
    rewriteBlocks(loaded.chapter.blocks, src => {
      sources.add(src)
      return src
    })
    const versions = await imageVersions(loaded.book, sources, (await libraryDir?.()) ?? null)
    return {
      chapterId: loaded.chapter.id,
      title: loaded.chapter.title,
      blocks: rewriteBlocks(loaded.chapter.blocks, src => imageAssetUrl(loaded.book, src, versions.get(src))),
      locator: `${loaded.book.id}:${loaded.chapter.id}`,
    }
  }

  return { open, chapter }
}

function rewriteBlocks(blocks: TextBlock[], url: (src: string) => string): TextBlock[] {
  return blocks.map(block => {
    const next = { ...block }
    if (block.type === 'image' && block.src && isRelativeImageSrc(block.src)) next.src = url(block.src)
    if (block.type !== 'code' && typeof block.text === 'string') {
      next.text = rewriteInlineImages(block.text, url)
    }
    if (block.rows) {
      next.rows = block.rows.map(row => row.map(cell => rewriteInlineImages(cell, url)))
    }
    return next
  })
}

/** 非 EPUB 书内图片按图片自身 mtime 与大小生成版本；读取失败时回退书版本。EPUB 已有自己的版本机制。 */
async function imageVersions(book: Book, sources: Set<string>, libraryDir: string | null): Promise<Map<string, string>> {
  const versions = new Map<string, string>()
  if (book.format === 'epub' || sources.size === 0) return versions
  const base = resolve(dirname(book.path))
  // 资产接口以书库根做越界校验，版本也取同一范围，否则库内跨目录图片只能回退书版本。
  const root = libraryDir ? resolve(libraryDir) : base
  await Promise.all([...sources].map(async src => {
    // 图片地址可能带 percent-encoding，按与 bookAsset 相同的解码规则定位真实文件。
    let relative = src
    try {
      relative = decodeURIComponent(src)
    } catch {
      // 含字面 `%` 的文件名保持原样。
    }
    const target = resolve(base, relative)
    if (target !== root && !target.startsWith(`${root}${sep}`)) return
    try {
      const info = await stat(target)
      if (info.isFile()) versions.set(src, `${Math.floor(info.mtimeMs)}-${info.size}`)
    } catch {
      // 图片缺失时保留书版本，读取请求会自行报错。
    }
  }))
  return versions
}

function imageAssetUrl(book: Book, src: string, version?: string): string {
  const endpoint = book.format === 'epub' ? 'epub-asset' : 'book-asset'
  const stamp = version || book.contentKey || String(Math.floor(book.mtimeMs))
  return `/api/dsh-readpilot/${endpoint}?bookId=${encodeURIComponent(book.id)}&path=${encodeURIComponent(src)}&v=${encodeURIComponent(stamp)}`
}
