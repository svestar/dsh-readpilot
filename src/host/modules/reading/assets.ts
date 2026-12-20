import { readFile, realpath, stat } from 'node:fs/promises'
import { dirname, extname, join, resolve, sep } from 'node:path'
import type {
  EpubAssetResult,
  EpubDocumentResult,
  PageViewResult,
} from '../../../shared/contracts/reading.ts'
import type { Settings } from '../../../shared/contracts/library.ts'
import type { Book } from '../library/book.ts'
import { ReaderError } from '../../lib/errors.ts'
import { createLimiter } from '../../lib/limit.ts'
import type { PdfRenderer } from './visual/pdf.ts'
import type { EpubVisual } from './visual/epub/index.ts'

const PDF_COVER_SCALE = 0.5
const MAX_CONCURRENT_COVERS = 4
const MAX_BOOK_IMAGE_BYTES = 20 * 1024 * 1024
const BOOK_IMAGE_TYPES = new Map<string, string>([
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.gif', 'image/gif'],
  ['.webp', 'image/webp'],
  ['.avif', 'image/avif'],
  ['.svg', 'image/svg+xml'],
])

export interface ReadingAssetDependencies {
  dataDir: string
  resolveBook(bookId: unknown): Promise<Book>
  currentSettings(): Promise<Settings>
}

/** 内容指纹区分保留时间戳的替换；旧记录缺 contentKey 时退回 mtime。 */
function bookVersion(book: Book): string {
  return book.contentKey || String(Math.trunc(book.mtimeMs))
}

/** 路由 v 与当前书的 contentKey 或 mtime 一致时读取当前版本；过期 v 按保留版本读取。 */
function versionRequest(book: Book, version: unknown): { version?: string; expectedVersion: string } {
  const current = bookVersion(book)
  const requested = typeof version === 'string' && version ? version : undefined
  const stamp = String(Math.trunc(book.mtimeMs))
  const stale = requested !== undefined && requested !== current && requested !== stamp
  return { version: stale ? undefined : current, expectedVersion: stale ? requested! : current }
}

/** 封面与 PDF 页只按当前版本缓存：v 缺省视为当前版本，旧版本 URL 回退当前内容时关闭 immutable。 */
function matchesCurrentVersion(book: Book, version: unknown): boolean {
  if (typeof version !== 'string' || !version) return true
  return version === bookVersion(book) || version === String(Math.trunc(book.mtimeMs))
}

const NO_STORE = { cacheControl: 'no-store' }

export function createReadingAssets({ dataDir, resolveBook, currentSettings }: ReadingAssetDependencies) {
  const coverLimit = createLimiter(MAX_CONCURRENT_COVERS)
  let pdfRendererPromise: Promise<PdfRenderer> | undefined
  let epubVisualPromise: Promise<EpubVisual> | undefined

  async function getPdfRenderer(): Promise<PdfRenderer> {
    if (!pdfRendererPromise) {
      pdfRendererPromise = import('./visual/pdf.ts').then(({ createPdfPageRenderer }) =>
        createPdfPageRenderer({ cacheDir: join(dataDir, 'cache', 'pages') }))
    }
    return pdfRendererPromise
  }

  async function getEpubVisual(): Promise<EpubVisual> {
    if (!epubVisualPromise) {
      epubVisualPromise = import('./visual/epub/index.ts').then(({ createEpubVisual }) =>
        createEpubVisual({ dataDir }))
    }
    return epubVisualPromise
  }

  async function pageView({ bookId, page, scale, textItems }: any = {}): Promise<PageViewResult> {
    const book = await resolveBook(bookId)
    if (book.format !== 'pdf') throw new ReaderError('not-pdf', '只有 PDF 支持页面渲染')
    const renderer = await getPdfRenderer()
    // textItems: false 只取视口尺寸，供客户端先发图片请求；省略时保持原有行为。
    const contentKey = book.contentKey || undefined
    if (textItems === false) {
      const size = await renderer.measure({ bookId: book.id, filePath: book.path, page, scale, contentKey })
      return { width: size.width, height: size.height, pageCount: size.pageCount, textItems: [] }
    }
    const result = await renderer.render({ bookId: book.id, filePath: book.path, page, scale, contentKey })
    return {
      width: result.width,
      height: result.height,
      pageCount: result.pageCount,
      textItems: result.textItems,
    }
  }

  async function pdfPage(payload: any = {}): Promise<{ png: Buffer; contentType: string; cacheControl?: string }> {
    const book = await resolveBook(payload.bookId)
    if (book.format !== 'pdf') throw new ReaderError('not-pdf', '只有 PDF 支持页面渲染')
    const renderer = await getPdfRenderer()
    const result = await renderer.render({
      bookId: book.id,
      filePath: book.path,
      page: payload.page,
      scale: payload.scale,
      contentKey: book.contentKey || undefined,
    })
    const cache = matchesCurrentVersion(book, payload.version) ? {} : NO_STORE
    return { png: result.png, contentType: 'image/png', ...cache }
  }

  async function cover({ bookId, version }: any = {}): Promise<{ bytes: Buffer; contentType: string; cacheControl?: string }> {
    const book = await resolveBook(bookId)
    const cache = matchesCurrentVersion(book, version) ? {} : NO_STORE
    return coverLimit(async () => {
      if (book.format === 'epub') {
        const visual = await getEpubVisual()
        const result = await visual.cover({ bookId: book.id, filePath: book.path })
        if (!result) throw new ReaderError('no-cover', '这本书没有封面')
        return { bytes: Buffer.from(result.bytes), contentType: result.contentType, ...cache }
      }
      if (book.format === 'pdf') {
        const page = await pdfPage({ bookId: book.id, page: 1, scale: PDF_COVER_SCALE })
        return { bytes: page.png, contentType: page.contentType, ...cache }
      }
      throw new ReaderError('no-cover', '这本书没有封面')
    })
  }

  async function epubDocument({ bookId, href, version }: any = {}): Promise<EpubDocumentResult & { cacheControl?: string }> {
    const book = await resolveBook(bookId)
    if (book.format !== 'epub') throw new ReaderError('not-epub', '只有 EPUB 支持原书渲染')
    if (typeof href !== 'string' || !href) throw new ReaderError('invalid-href', '缺少 EPUB 章节 href')
    const visual = await getEpubVisual()
    const result = await visual.readDocument({
      bookId: book.id,
      filePath: book.path,
      href,
      assetBase: '/api/dsh-readpilot/epub-asset',
      docBase: '/api/dsh-readpilot/epub-doc',
      ...versionRequest(book, version),
    })
    const { html, contentType } = result
    return result.fallbackVersion ? { html, contentType, ...NO_STORE } : { html, contentType }
  }

  async function epubAsset({ bookId, path, version }: any = {}): Promise<EpubAssetResult & { cacheControl?: string }> {
    const book = await resolveBook(bookId)
    if (book.format !== 'epub') throw new ReaderError('not-epub', '只有 EPUB 支持原书资源')
    if (typeof path !== 'string' || !path) throw new ReaderError('invalid-path', '缺少 EPUB 资源路径')
    const visual = await getEpubVisual()
    const result = await visual.readAsset({
      bookId: book.id,
      filePath: book.path,
      path,
      ...versionRequest(book, version),
    })
    const { bytes, contentType } = result
    return result.fallbackVersion ? { bytes, contentType, ...NO_STORE } : { bytes, contentType }
  }

  async function bookAsset({ bookId, path }: any = {}): Promise<{ bytes: Buffer; contentType: string }> {
    const book = await resolveBook(bookId)
    if (book.format === 'epub') {
      const result = await epubAsset({ bookId: book.id, path })
      return { bytes: Buffer.from(result.bytes), contentType: result.contentType }
    }
    if (typeof path !== 'string' || !path) throw new ReaderError('invalid-path', '缺少图片路径')
    // URL 查询参数可能已解码一次，这里再解一次，让 `images/my%20pic.png` 命中真实文件名。
    // 文件名本身含字面 `%` 时解码会失败，退回原串继续走越界校验，不改变原有可读性。
    let decoded = path
    try {
      decoded = decodeURIComponent(path)
    } catch {
      // Keep the literal path; the checks below still reject absolute and escaping paths.
    }
    if (/^(?:[a-z][a-z0-9+.-]*:|\/)/i.test(decoded)) throw new ReaderError('invalid-path', '图片路径必须是书库内的相对路径')
    const settings = await currentSettings()
    if (!settings.libraryDir) throw new ReaderError('no-library', '还没有配置书库')
    const root = resolve(settings.libraryDir)
    const target = resolve(dirname(book.path), decoded)
    if (target !== root && !target.startsWith(`${root}${sep}`)) {
      throw new ReaderError('invalid-path', '图片路径越界')
    }
    const info = await stat(target)
    if (!info.isFile()) throw new ReaderError('invalid-path', '图片不是文件')
    const [rootReal, targetReal] = await Promise.all([realpath(root), realpath(target)])
    if (targetReal !== rootReal && !targetReal.startsWith(`${rootReal}${sep}`)) {
      throw new ReaderError('invalid-path', '图片路径越界')
    }
    if (info.size > MAX_BOOK_IMAGE_BYTES) throw new ReaderError('image-too-large', '图片超过大小限制')
    const contentType = BOOK_IMAGE_TYPES.get(extname(target).toLowerCase())
    if (!contentType) throw new ReaderError('unsupported-image', '不支持的图片格式')
    return { bytes: await readFile(target), contentType }
  }

  return { pageView, pdfPage, cover, epubDocument, epubAsset, bookAsset }
}
