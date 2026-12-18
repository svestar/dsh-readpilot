import { mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join, posix } from 'node:path'
import type JSZip from 'jszip'
import type { EpubPrepared, EpubRecord } from './types.ts'
import { contentKeyFor } from '../../../library/book.ts'
import {
  ASSET_ROOT,
  CONTAINER_PATH,
  findCoverPath,
  loadZip,
  readManifest,
  readMetadata,
  readSpine,
  sameSource,
} from './types.ts'
import { assertBookId, findFirst, normalizeZipPath, parseXml } from './xml.ts'

const MAX_PREPARE_ATTEMPTS = 5
const MAX_VERSIONS_PER_BOOK = 2
const ACTIVE_STAGING = new Set<string>()

interface SourceSnapshot {
  mtimeMs: number
  size: number
  sourceKey: string
  identity: string
}

export interface EpubArchive {
  root: string
  bookRoot(bookId: string): string
  prepare(request?: { bookId?: string; filePath?: string; version?: string }): Promise<EpubPrepared>
  acquire(bookId: string, root: string): () => void
}

export function createEpubArchive({
  dataDir,
  openZip = loadZip,
}: {
  dataDir: string
  openZip?: (filePath: string) => Promise<JSZip>
}): EpubArchive {
  const rootDir = dataDir
  const pending = new Map<string, Promise<EpubPrepared>>()
  const activeRoots = new Map<string, string>()
  const holds = new Map<string, number>()

  function bookBase(bookId: string): string {
    return join(rootDir, 'assets', assertBookId(bookId))
  }

  function bookRoot(bookId: string): string {
    const id = assertBookId(bookId)
    return activeRoots.get(id) ?? bookBase(id)
  }

  function versionRoot(bookId: string, source: SourceSnapshot): string {
    return join(bookBase(bookId), `${source.sourceKey.slice(0, 32)}-${Math.trunc(source.mtimeMs).toString(36)}`)
  }

  function holdKey(bookId: string, root: string): string {
    return `${bookId}\u0000${root}`
  }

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

  async function sourceSnapshot(filePath: string): Promise<SourceSnapshot> {
    const info = await stat(filePath)
    const sourceKey = await contentKeyFor(filePath, info.size, 'epub')
    return {
      mtimeMs: info.mtimeMs,
      size: info.size,
      sourceKey,
      identity: `${sourceKey}:${info.mtimeMs}:${info.size}`,
    }
  }

  async function readCompleteMeta(root: string): Promise<EpubRecord | null> {
    try {
      const meta: any = JSON.parse(await readFile(join(root, 'meta.json'), 'utf8'))
      if (
        !meta || typeof meta.opfPath !== 'string' || typeof meta.opfDir !== 'string'
        || typeof meta.sourceKey !== 'string' || typeof meta.sourceMtimeMs !== 'number'
        || typeof meta.sourceSize !== 'number' || !Array.isArray(meta.spine) || !('coverPath' in meta)
      ) return null
      const assetRoot = join(root, ASSET_ROOT)
      const isFile = (path: string) => stat(path).then(info => info.isFile(), () => false)
      if (!(await isFile(join(assetRoot, meta.opfPath)))) return null
      for (const item of meta.spine) {
        if (!item || typeof item.href !== 'string') return null
        const path = normalizeZipPath(posix.join(meta.opfDir, item.href))
        if (!(await isFile(join(assetRoot, path)))) return null
      }
      return meta as EpubRecord
    } catch {
      // 缺失、损坏或路径非法的版本目录视为未发布完整。
      return null
    }
  }

  async function findRetainedVersion(id: string, version: string): Promise<EpubPrepared | null> {
    const entries = await readdir(bookBase(id), { withFileTypes: true }).catch(() => null)
    if (!entries) return null
    const isContentKey = /^[0-9a-f]{64}$/i.test(version)
    const stamp = isContentKey ? null : Number(version)
    if (!isContentKey && !Number.isFinite(stamp)) return null
    const matches: Array<{ prepared: EpubPrepared; mtimeMs: number }> = []
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.build-')) continue
      const root = join(bookBase(id), entry.name)
      const meta = await readCompleteMeta(root)
      if (!meta) continue
      const matched = isContentKey ? meta.sourceKey === version : Math.trunc(meta.sourceMtimeMs) === stamp
      if (!matched) continue
      const info = await stat(root).catch(() => null)
      if (info) matches.push({ prepared: { ...meta, root }, mtimeMs: info.mtimeMs })
    }
    matches.sort((left, right) => right.mtimeMs - left.mtimeMs)
    return matches[0]?.prepared ?? null
  }

  async function cleanupBuildDirs(dir: string): Promise<void> {
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => null)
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
    const entries = await readdir(assetsDir, { withFileTypes: true }).catch(() => null)
    if (!entries) return
    for (const entry of entries) {
      if (entry.isDirectory()) await cleanupBuildDirs(join(assetsDir, entry.name))
    }
  }

  async function pruneVersions(id: string, keepRoot: string): Promise<void> {
    const base = bookBase(id)
    const entries = await readdir(base, { withFileTypes: true }).catch(() => null)
    if (!entries) return
    const candidates: Array<{ path: string; mtimeMs: number }> = []
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.build-')) continue
      const path = join(base, entry.name)
      if (path === keepRoot || isHeld(id, path)) continue
      const info = await stat(path).catch(() => null)
      if (info) candidates.push({ path, mtimeMs: info.mtimeMs })
    }
    candidates.sort((left, right) => right.mtimeMs - left.mtimeMs)
    for (const item of candidates.slice(MAX_VERSIONS_PER_BOOK - 1)) {
      await rm(item.path, { recursive: true, force: true }).catch(() => {})
    }
  }

  const initialCleanup = cleanupAllBuilds()

  async function prepare(request: { bookId?: string; filePath?: string; version?: string } = {}): Promise<EpubPrepared> {
    const { bookId, filePath, version } = request
    const id = assertBookId(bookId)
    if (typeof filePath !== 'string' || !filePath) throw new Error('filePath is required')
    await initialCleanup
    for (let attempt = 0; attempt < MAX_PREPARE_ATTEMPTS; attempt += 1) {
      if (typeof version === 'string' && version) {
        const retained = await findRetainedVersion(id, version)
        if (retained) return retained
      }
      const source = await sourceSnapshot(filePath)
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
      if ((await sourceSnapshot(filePath)).identity === source.identity) {
        const root = versionRoot(id, source)
        activeRoots.set(id, root)
        await pruneVersions(id, root)
        return { ...prepared, root }
      }
    }
    throw new Error('EPUB 源文件在准备期间持续变化')
  }

  async function prepareVersion(id: string, filePath: string, source: SourceSnapshot): Promise<EpubPrepared> {
    const root = versionRoot(id, source)
    const cached = await readCompleteMeta(root)
    if (cached && sameSource(cached, source.sourceKey, source.mtimeMs, source.size)) return { ...cached, root }

    const base = bookBase(id)
    await mkdir(base, { recursive: true })
    await cleanupBuildDirs(base)
    const staging = await mkdtemp(join(base, '.build-'))
    ACTIVE_STAGING.add(staging)
    try {
      const record = await extract(filePath, staging, source)
      const published = await publish(staging, root, record)
      return { ...published, root }
    } catch (error) {
      await rm(staging, { recursive: true, force: true }).catch(() => {})
      throw error
    } finally {
      ACTIVE_STAGING.delete(staging)
    }
  }

  async function extract(filePath: string, root: string, source: SourceSnapshot): Promise<EpubRecord> {
    await mkdir(join(root, ASSET_ROOT), { recursive: true })
    const zip = await openZip(filePath)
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

  async function publish(staging: string, root: string, record: EpubRecord): Promise<EpubRecord> {
    try {
      await rename(staging, root)
      return record
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? ''
      if (!['EEXIST', 'ENOTEMPTY', 'EPERM', 'EACCES'].includes(code)) throw error
    }
    const existing = await readCompleteMeta(root)
    if (existing && sameSource(existing, record.sourceKey, record.sourceMtimeMs, record.sourceSize)) {
      await rm(staging, { recursive: true, force: true })
      return existing
    }
    await rm(root, { recursive: true, force: true })
    await rename(staging, root)
    return record
  }

  return { root: rootDir, bookRoot, prepare, acquire }
}

export { elementChildren, localName } from './xml.ts'
export { findCoverPath } from './types.ts'
