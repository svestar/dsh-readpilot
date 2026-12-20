import { stat as fsStat } from 'node:fs/promises'
import { dirname, isAbsolute, relative } from 'node:path'
import type { ScanCoverage } from './book.ts'
import type { LibraryIndex } from './index-store.ts'

const PROBE_STAT_CONCURRENCY = 16
const MISSING_CODES = new Set(['ENOENT', 'ENOTDIR'])
const TRANSIENT_CODES = new Set(['EACCES', 'EPERM', 'EBUSY', 'EMFILE', 'ENFILE', 'EAGAIN'])

export interface FileStatLike {
  isFile(): boolean
  size: number
}

export interface MissingProbeError {
  bookId: string
  path: string
  code?: string
  message: string
}

export interface MissingProbeOptions {
  /** 扫描完整性信息；根不可访问或扫描截断时不判定消失。 */
  coverage?: ScanCoverage
  /** 测试注入点；生产使用 fs.stat。 */
  stat?(path: string): Promise<FileStatLike>
  /** 非缺失错误回调；同一错误也随结果返回。 */
  onError?(error: MissingProbeError): void
}

export interface MissingProbeResult {
  /** 路径确认消失或确定性排除的旧记录 bookId。 */
  vanished: Set<string>
  /** 非权限、非缺失读取失败的记录 bookId，由 reconcile 连续计数后退休。 */
  unreadable: Set<string>
  /** 本次探测观察到的非缺失错误。 */
  errors: MissingProbeError[]
}

function codeOf(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException | null)?.code
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** 路径是否严格位于 `parent` 内；跨盘或不同根返回 false。 */
export function isWithin(parent: string, child: string): boolean {
  const rel = relative(parent, child)
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel)
}

function insideExcluded(path: string, dirs: ReadonlySet<string>): boolean {
  for (const dir of dirs) {
    if (isWithin(dir, path)) return true
  }
  return false
}

/** 沿父目录上溯：最近的现存祖先本轮被完整枚举则路径确认消失，否则保留等待下一轮。 */
async function confirmedAbsent(
  recordPath: string,
  coverage: ScanCoverage,
  statFn: (path: string) => Promise<FileStatLike>,
): Promise<{ absent: boolean; error?: unknown }> {
  let current = dirname(recordPath)
  while (true) {
    if (coverage.visitedDirs.has(current)) return { absent: true }
    try {
      const info = await statFn(current)
      // 祖先已是普通文件时 recordPath 必然不可达（ENOTDIR），按缺失处理。
      return { absent: info.isFile() }
    } catch (error) {
      const code = codeOf(error)
      if (!code || !MISSING_CODES.has(code)) return { absent: false, error }
      const parent = dirname(current)
      if (parent === current) return { absent: false }
      current = parent
    }
  }
}

/**
 * 对索引中本轮未扫描到的活动旧记录做存在性探测（调用方应在写队列外执行）。
 * 根不可访问、扫描截断、祖先目录未完整访问或走查后消失（权限/竞态）时不判定消失；
 * 空文件/目录/被排除目录等确定性排除与确认路径不存在的记录返回 vanished；
 * 非缺失错误记录并回调，不被静默吞掉。
 */
export async function findMissingRecordIds(
  index: LibraryIndex,
  scannedPaths: ReadonlySet<string>,
  options: MissingProbeOptions = {},
): Promise<MissingProbeResult> {
  const result: MissingProbeResult = { vanished: new Set(), unreadable: new Set(), errors: [] }
  const coverage = options.coverage
  if (coverage && (!coverage.rootAccessible || coverage.truncated)) return result
  const statFn = options.stat ?? fsStat
  const report = (bookId: string, path: string, code: string | undefined, message: string) => {
    const entry: MissingProbeError = { bookId, path, ...(code ? { code } : {}), message }
    result.errors.push(entry)
    options.onError?.(entry)
  }
  const classifyError = (bookId: string, path: string, code: string | undefined, message: string) => {
    report(bookId, path, code, message)
    if (!code || !TRANSIENT_CODES.has(code)) result.unreadable.add(bookId)
  }
  const candidates = Object.values(index.records).filter(record => !record.vanished && !scannedPaths.has(record.path))
  let next = 0
  const workers = Array.from({ length: Math.min(PROBE_STAT_CONCURRENCY, candidates.length) }, async () => {
    while (next < candidates.length) {
      const record = candidates[next++]
      if (coverage?.excludedPaths.has(record.path)) {
        result.vanished.add(record.bookId)
        continue
      }
      const scannedError = coverage?.unreadablePaths.get(record.path)
      if (scannedError !== undefined) {
        if (MISSING_CODES.has(scannedError)) continue
        classifyError(record.bookId, record.path, scannedError, `scan read failed: ${scannedError}`)
        continue
      }
      if (coverage && insideExcluded(record.path, coverage.excludedDirs)) {
        result.vanished.add(record.bookId)
        continue
      }
      let info: FileStatLike
      try {
        info = await statFn(record.path)
      } catch (error) {
        const code = codeOf(error)
        if (!code || !MISSING_CODES.has(code)) {
          classifyError(record.bookId, record.path, code, messageOf(error))
          continue
        }
        if (!coverage || !isWithin(coverage.root, record.path)) {
          result.vanished.add(record.bookId)
          continue
        }
        const probe = await confirmedAbsent(record.path, coverage, statFn)
        if (probe.absent) {
          result.vanished.add(record.bookId)
        } else if (probe.error !== undefined) {
          classifyError(record.bookId, record.path, codeOf(probe.error), messageOf(probe.error))
        }
        continue
      }
      if (!info.isFile() || info.size <= 0) result.vanished.add(record.bookId)
    }
  })
  await Promise.all(workers)
  return result
}
