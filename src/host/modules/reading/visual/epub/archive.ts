import { mkdir, mkdtemp, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join, posix } from 'node:path'
import type JSZip from 'jszip'
import { ReaderError } from '../../../../lib/errors.ts'
import type { EpubPrepared, EpubRecord, EpubSnapshotIo } from './types.ts'
import {
  ASSET_ROOT, CONTAINER_PATH, createEpubMetaStore, EPUB_META_VERSION, findCoverPath, loadZip, missingAsNull,
  readEpubSnapshot, readManifest, readMetadata, readSpine, sameSource, type SourceSnapshot,
} from './types.ts'
import { assertBookId, findFirst, normalizeZipPath, parseXml } from './xml.ts'

const MAX_PREPARE_ATTEMPTS = 5
const MAX_VERSIONS_PER_BOOK = 2
const ACTIVE_STAGING = new Set<string>()

export interface EpubArchive {
  root: string
  prepare(request?: { bookId?: string; filePath?: string; version?: string; hold?: boolean }): Promise<EpubPrepared>
  acquire(bookId: string, root: string): () => void
}

const defaultRemoveDir = (path: string) => rm(path, { recursive: true, force: true })
function attach(prepared: EpubPrepared, release?: () => void, fallback = false): EpubPrepared { return { ...prepared, ...(release ? { release } : {}), ...(fallback ? { fallback: true } : {}) } }
function matchesVersion(source: SourceSnapshot, version: string): boolean {
  return /^[0-9a-f]{64}$/i.test(version) ? source.sourceKey === version : Math.trunc(source.mtimeMs) === Number(version)
}
/** 始终完整重读并复算哈希：同大小/同 mtime 替换、粗粒度或不可靠的 ctime/ino 都不能放过。 */
async function sourceChanged(filePath: string, source: SourceSnapshot, snapshotIo?: EpubSnapshotIo): Promise<boolean> {
  const latest = await readEpubSnapshot(filePath, MAX_PREPARE_ATTEMPTS, snapshotIo)
  return latest.identity !== source.identity
}

export function createEpubArchive({
  dataDir,
  openZip = (_filePath, bytes) => loadZip(bytes),
  removeDir = defaultRemoveDir,
  beforeAcquire,
  snapshotIo,
}: {
  dataDir: string
  openZip?: (filePath: string, bytes: Buffer) => Promise<JSZip>
  removeDir?: (path: string) => Promise<void>
  beforeAcquire?: (target: { bookId: string; root: string }) => Promise<void> | void
  snapshotIo?: EpubSnapshotIo
}): EpubArchive {
  const rootDir = dataDir
  const pending = new Map<string, Promise<EpubPrepared>>()
  const holds = new Map<string, number>()
  const metaStore = createEpubMetaStore()
  const bookQueues = new Map<string, Promise<void>>()

  /** 单进程内按书串行化版本选择、租约获取与 prune，跨进程并发只尽力而为。 */
  function withBookLock<T>(id: string, task: () => Promise<T>): Promise<T> {
    const previous = bookQueues.get(id) ?? Promise.resolve()
    const next = previous.then(task)
    const tail = next.then(() => {}, () => {})
    bookQueues.set(id, tail)
    void tail.then(() => {
      if (bookQueues.get(id) === tail) bookQueues.delete(id)
    })
    return next
  }

  function bookBase(bookId: string): string { return join(rootDir, 'assets', assertBookId(bookId)) }

  function versionRoot(bookId: string, source: SourceSnapshot): string {
    return join(bookBase(bookId), `${source.sourceKey.slice(0, 32)}-${Math.trunc(source.mtimeMs).toString(36)}`)
  }

  function holdKey(bookId: string, root: string): string { return `${bookId}\u0000${root}` }

  function isHeld(bookId: string, root: string): boolean {
    return (holds.get(holdKey(bookId, root)) ?? 0) > 0
  }

  function acquire(bookId: string, root: string): () => void {
    const key = holdKey(assertBookId(bookId), root)
    holds.set(key, (holds.get(key) ?? 0) + 1)
    let released = false
    return () => {
      if (released) return
      released = true
      const remaining = (holds.get(key) ?? 0) - 1
      if (remaining > 0) holds.set(key, remaining)
      else holds.delete(key)
    }
  }

  async function findRetainedVersion(id: string, version: string): Promise<EpubPrepared | null> {
    const entries = await missingAsNull(readdir(bookBase(id), { withFileTypes: true }))
    if (!entries) return null
    const isContentKey = /^[0-9a-f]{64}$/i.test(version)
    const stamp = isContentKey ? null : Number(version)
    if (!isContentKey && !Number.isFinite(stamp)) return null
    const matches: Array<{ prepared: EpubPrepared; mtimeMs: number }> = []
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.build-')) continue
      const root = join(bookBase(id), entry.name)
      const meta = await metaStore.read(root)
      if (!meta) continue
      const matched = isContentKey ? meta.sourceKey === version : Math.trunc(meta.sourceMtimeMs) === stamp
      if (!matched) continue
      const info = await missingAsNull(stat(root))
      if (info) matches.push({ prepared: { ...meta, root }, mtimeMs: info.mtimeMs })
    }
    matches.sort((left, right) => right.mtimeMs - left.mtimeMs)
    return matches[0]?.prepared ?? null
  }

  async function cleanupBuildDirs(dir: string): Promise<void> {
    const entries = await missingAsNull(readdir(dir, { withFileTypes: true }))
    if (!entries) return
    for (const entry of entries) {
      if (!entry.name.startsWith('.build-')) continue
      const path = join(dir, entry.name)
      if (ACTIVE_STAGING.has(path)) continue
      await rm(path, { recursive: true, force: true }).catch(() => {})
    }
  }

  async function cleanupAllBuilds(): Promise<void> {
    const assetsDir = join(rootDir, 'assets')
    const entries = await missingAsNull(readdir(assetsDir, { withFileTypes: true }))
    if (!entries) return
    for (const entry of entries) {
      if (entry.isDirectory()) await cleanupBuildDirs(join(assetsDir, entry.name))
    }
  }

  async function pruneVersions(id: string, keepRoot: string): Promise<void> {
    const base = bookBase(id)
    const entries = await missingAsNull(readdir(base, { withFileTypes: true }))
    if (!entries) return
    const candidates: Array<{ path: string; mtimeMs: number }> = []
    let keepExists = false
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.build-')) continue
      const path = join(base, entry.name)
      if (path === keepRoot) { keepExists = true; continue }
      if (isHeld(id, path)) continue
      const info = await missingAsNull(stat(path))
      if (info) candidates.push({ path, mtimeMs: info.mtimeMs })
    }
    candidates.sort((left, right) => right.mtimeMs - left.mtimeMs)
    for (const item of candidates.slice(MAX_VERSIONS_PER_BOOK - (keepExists ? 1 : 0))) {
      // 收集候选与真正删除之间可能有读请求取得租约，删除前必须复查。
      if (isHeld(id, item.path)) continue
      await removeDir(item.path).catch(() => {})
      metaStore.delete(item.path)
    }
  }

  const initialCleanup = cleanupAllBuilds()

  async function prepare(request: { bookId?: string; filePath?: string; version?: string; hold?: boolean } = {}): Promise<EpubPrepared> {
    const { bookId, filePath, version, hold } = request
    const id = assertBookId(bookId)
    if (typeof filePath !== 'string' || !filePath) throw new Error('filePath is required')
    await initialCleanup
    const requested = typeof version === 'string' && version ? version : undefined
    for (let attempt = 0; attempt < MAX_PREPARE_ATTEMPTS; attempt += 1) {
      if (requested !== undefined) {
        const retained = await withBookLock(id, async () => {
          const found = await findRetainedVersion(id, requested)
          if (!found) return null
          return { found, release: hold ? acquire(id, found.root) : undefined }
        })
        if (retained) return attach(retained.found, retained.release)
      }
      const source = await readEpubSnapshot(filePath, MAX_PREPARE_ATTEMPTS, snapshotIo)
      const key = `${id}\u0000${source.identity}`
      let task = pending.get(key)
      if (!task) {
        task = prepareVersion(id, filePath, source)
        pending.set(key, task)
        const clear = () => {
          if (pending.get(key) === task) pending.delete(key)
        }
        void task.then(clear, clear)
      }
      const prepared = await task
      const root = versionRoot(id, source)
      if (await sourceChanged(filePath, source, snapshotIo)) {
        // 源文件在构建期间变化：已发布版本仍是完整快照，但限制重试留下的版本数量。
        await withBookLock(id, () => pruneVersions(id, root))
        continue
      }
      if (beforeAcquire) await beforeAcquire({ bookId: id, root })
      const lease = await withBookLock(id, async () => {
        if (!(await metaStore.read(root))) return null
        const release = hold ? acquire(id, root) : undefined
        try {
          await pruneVersions(id, root)
        } catch (error) {
          release?.()
          throw error
        }
        return { release }
      })
      if (!lease) continue
      const fallback = requested !== undefined && !matchesVersion(source, requested)
      return attach({ ...prepared, root }, lease.release, fallback)
    }
    throw new Error('EPUB 源文件在准备期间持续变化')
  }

  async function prepareVersion(id: string, filePath: string, source: SourceSnapshot): Promise<EpubPrepared> {
    const root = versionRoot(id, source)
    const cached = await metaStore.read(root)
    if (cached && sameSource(cached, source.sourceKey, source.mtimeMs, source.size)) return { ...cached, root }

    const base = bookBase(id)
    await mkdir(base, { recursive: true })
    await cleanupBuildDirs(base)
    const staging = await mkdtemp(join(base, '.build-'))
    ACTIVE_STAGING.add(staging)
    try {
      const record = await extract(filePath, source, staging)
      const published = await withBookLock(id, () => publish(id, staging, root, record))
      metaStore.delete(root)
      return { ...published, root }
    } catch (error) {
      await rm(staging, { recursive: true, force: true }).catch(() => {})
      throw error
    } finally {
      ACTIVE_STAGING.delete(staging)
    }
  }

  async function extract(filePath: string, source: SourceSnapshot, root: string): Promise<EpubRecord> {
    await mkdir(join(root, ASSET_ROOT), { recursive: true })
    const zip = await openZip(filePath, source.bytes)
    const container = zip.file(CONTAINER_PATH)
    if (!container) throw new Error('EPUB 缺少 META-INF/container.xml')
    const containerDoc: any = parseXml(await container.async('string'))
    const rootfile = findFirst(containerDoc.documentElement, 'rootfile')
    const opfPath = normalizeZipPath(rootfile?.getAttribute('full-path'))
    const opfEntry = zip.file(opfPath)
    if (!opfEntry) throw new Error(`EPUB 找不到 OPF：${opfPath}`)
    const packageDoc: any = parseXml(await opfEntry.async('string'))
    const packageElement = packageDoc.documentElement
    const metadata = readMetadata(packageElement)
    const manifest = readManifest(packageElement, opfPath)
    const spine = readSpine(packageElement, manifest)
    const opfDir = posix.dirname(opfPath)

    for (const entry of Object.values(zip.files)) {
      if (entry.dir) continue
      const path = normalizeZipPath(entry.name)
      const target = join(root, ASSET_ROOT, path)
      await mkdir(dirname(target), { recursive: true })
      await writeFile(target, await entry.async('nodebuffer'))
    }

    const record: EpubRecord = {
      metaVersion: EPUB_META_VERSION,
      sourceKey: source.sourceKey,
      sourceMtimeMs: source.mtimeMs,
      sourceSize: source.size,
      title: metadata.title,
      author: metadata.author,
      opfPath,
      opfDir,
      coverPath: findCoverPath(packageElement, manifest, opfPath),
      spine: spine.map(item => ({
        id: item.id,
        href: posix.relative(opfDir, item.path),
      })),
    }
    await writeFile(join(root, 'meta.json'), `${JSON.stringify(record)}\n`, 'utf8')
    return record
  }

  async function publish(id: string, staging: string, root: string, record: EpubRecord): Promise<EpubRecord> {
    try {
      await rename(staging, root)
      return record
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? ''
      if (!['EEXIST', 'ENOTEMPTY', 'EPERM', 'EACCES'].includes(code)) throw error
    }
    const existing = await metaStore.read(root)
    const held = isHeld(id, root)
    if (existing && (sameSource(existing, record.sourceKey, record.sourceMtimeMs, record.sourceSize) || (held && existing.sourceKey === record.sourceKey))) {
      await rm(staging, { recursive: true, force: true })
      return existing
    }
    if (held) throw new ReaderError('epub-version-busy', 'EPUB 版本正在读取，请稍后重试', true)
    metaStore.delete(root)
    await rm(root, { recursive: true, force: true })
    await rename(staging, root)
    return record
  }

  return { root: rootDir, prepare, acquire }
}

export { elementChildren, localName } from './xml.ts'
export { findCoverPath } from './types.ts'
