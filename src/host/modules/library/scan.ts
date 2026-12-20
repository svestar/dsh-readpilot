import { isSupportedFormat } from '../../../shared/book-format.ts'
import type { Settings } from '../../../shared/contracts/library.ts'
import type { HostContext } from '../../types.ts'
import { enqueueWrite } from '../../lib/write-queue.ts'
import { scanLibraryWithLegacyKeys, type Book, type ScanOptions } from './book.ts'
import { loadLibraryIndex, reconcileBooks, saveLibraryIndex, type LibraryIndex } from './index-store.ts'
import { findMissingRecordIds, isWithin, type MissingProbeError, type MissingProbeOptions } from './probe.ts'

export interface LibraryScanOptions {
  fresh?: boolean
}

export interface LibraryScan {
  books(options?: LibraryScanOptions): Promise<Book[]>
  invalidate(): void
  refreshWatch(dir: string | null): Promise<void>
  dispose(): Promise<void>
}

export interface LibraryScanDependencies {
  dataDir: string
  ctx?: HostContext
  currentSettings(): Promise<Settings>
  /** 测试注入点；生产使用 fs.stat。 */
  stat?: MissingProbeOptions['stat']
  onProbeError?: (error: MissingProbeError) => void
  /** 测试注入点：走查枚举结束、逐个 stat/哈希前调用。 */
  afterWalk?: ScanOptions['afterWalk']
}

function warnProbeError(error: MissingProbeError): void {
  console.warn('dsh-readpilot: library probe failed', error)
}

/** 索引里的活动记录；传入 `root` 时只保留该根内的书，避免把另一个书库暴露给当前根。 */
export function booksFromIndex(index: LibraryIndex, root?: string): Book[] {
  return Object.values(index.records)
    .filter(record => !record.vanished && (root === undefined || isWithin(root, record.path)))
    .map(record => ({
      id: record.bookId,
      title: record.title,
      path: record.path,
      format: record.format,
      supported: isSupportedFormat(record.format),
      size: record.size,
      mtimeMs: record.mtimeMs,
      contentKey: record.contentKey,
      ...(record.duplicateOf ? { duplicateOf: record.duplicateOf } : {}),
    }))
    .sort((left, right) => right.mtimeMs - left.mtimeMs || left.path.localeCompare(right.path))
}

/** 扫描目录并调和索引（不保存）；根不可访问时返回现有活动记录。 */
export async function reconcileLibraryDirectory(
  dataDir: string,
  libraryDir: string,
  options: MissingProbeOptions = {},
): Promise<Book[]> {
  const index = await loadLibraryIndex(dataDir)
  const snapshot = await scanLibraryWithLegacyKeys(libraryDir, { legacyIndex: Object.values(index.records) })
  if (!snapshot.rootAccessible) return booksFromIndex(index, libraryDir)
  const probe = await findMissingRecordIds(index, new Set(snapshot.books.map(book => book.path)), {
    stat: options.stat,
    onError: options.onError ?? warnProbeError,
    coverage: snapshot,
  })
  return reconcileBooks(snapshot.books, index, snapshot.legacyKeys, {
    missingBookIds: probe.vanished,
    unreadableBookIds: probe.unreadable,
    root: libraryDir,
  })
}

const SCAN_TTL_MS = 30_000

export function createLibraryScan({ dataDir, ctx, currentSettings, stat, onProbeError, afterWalk }: LibraryScanDependencies): LibraryScan {
  let scanCache: { dir: string; at: number; books: Book[] } | null = null
  let scanInflight: { dir: string; promise: Promise<Book[]> } | null = null
  let libraryWatch: { dir: string; controller: AbortController; close: () => Promise<void> } | null = null
  let watchAttemptedDir: string | null = null
  let generation = 0
  // 记录代次：晚到的探测结果只对代次未变的记录生效，避免覆盖另一轮已提交的活跃记录。
  const recordGenerations = new Map<string, number>()
  let recordGeneration = 0

  function bumpRecordGenerations(bookIds: Iterable<string>): void {
    recordGeneration += 1
    for (const bookId of bookIds) recordGenerations.set(bookId, recordGeneration)
  }

  function invalidate(): void {
    generation += 1
    scanCache = null
    scanInflight = null
  }

  async function refreshWatch(dir: string | null): Promise<void> {
    if (libraryWatch?.dir === dir) return
    if (!libraryWatch && watchAttemptedDir === dir) return
    const previous = libraryWatch
    libraryWatch = null
    if (previous) {
      previous.controller.abort()
      await previous.close().catch(() => {})
    }
    if (!dir) {
      watchAttemptedDir = null
      return
    }
    watchAttemptedDir = dir
    const fs = typeof ctx?.get === 'function' ? ctx.get('fs') : undefined
    if (!fs || typeof fs.resolve !== 'function' || typeof fs.watch !== 'function') return
    try {
      const target = await fs.resolve(dir)
      const controller = new AbortController()
      const close = await fs.watch(target, () => invalidate(), controller.signal)
      libraryWatch = { dir, controller, close }
    } catch {
      // Watching is an optimization; the 30s TTL remains the fallback.
    }
  }

  async function books(options: LibraryScanOptions = {}): Promise<Book[]> {
    const settings = await currentSettings()
    const dir = settings.libraryDir
    if (!dir) {
      invalidate()
      return []
    }
    const now = Date.now()
    if (!options.fresh && scanCache && scanCache.dir === dir && now - scanCache.at < SCAN_TTL_MS) {
      return scanCache.books
    }
    if (!options.fresh && scanInflight && scanInflight.dir === dir) return scanInflight.promise
    const scanGeneration = generation
    const promise = (async () => {
      const hintIndex = await loadLibraryIndex(dataDir)
      const probeGenerations = new Map(recordGenerations)
      const snapshot = await scanLibraryWithLegacyKeys(dir, {
        legacyIndex: Object.values(hintIndex.records),
        ...(afterWalk ? { afterWalk } : {}),
      })
      if (!snapshot.rootAccessible) {
        if (scanGeneration !== generation) return books({ fresh: true })
        return booksFromIndex(hintIndex, dir)
      }
      const probe = await findMissingRecordIds(hintIndex, new Set(snapshot.books.map(book => book.path)), {
        stat,
        onError: onProbeError ?? warnProbeError,
        coverage: snapshot,
      })
      const reconciled = await enqueueWrite(`library-index:${dataDir}`, async () => {
        if (scanGeneration !== generation) return null
        const index = await loadLibraryIndex(dataDir)
        if (scanGeneration !== generation) return null
        const isStale = (bookId: string): boolean =>
          (probeGenerations.get(bookId) ?? 0) !== (recordGenerations.get(bookId) ?? 0)
        const missingBookIds = new Set([...probe.vanished].filter(bookId => !isStale(bookId)))
        const unreadableBookIds = new Set([...probe.unreadable].filter(bookId => !isStale(bookId)))
        const next = reconcileBooks(snapshot.books, index, snapshot.legacyKeys, {
          missingBookIds,
          unreadableBookIds,
          root: dir,
        })
        if (scanGeneration !== generation) return null
        await saveLibraryIndex(dataDir, index)
        bumpRecordGenerations([...next.map(book => book.id), ...missingBookIds, ...unreadableBookIds])
        return next
      })
      if (reconciled === null || scanGeneration !== generation) return books({ fresh: true })
      scanCache = { dir, at: Date.now(), books: reconciled }
      return reconciled
    })()
      .finally(() => {
        if (scanInflight?.promise === promise) scanInflight = null
      })
    if (!options.fresh) scanInflight = { dir, promise }
    return promise
  }

  return {
    books,
    invalidate,
    refreshWatch,
    async dispose() {
      const current = libraryWatch
      libraryWatch = null
      watchAttemptedDir = null
      if (!current) return
      current.controller.abort()
      await current.close().catch(() => {})
    },
  }
}
