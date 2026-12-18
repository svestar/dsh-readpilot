import { createHash } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { dirname, join, posix } from 'node:path'
import JSZip from 'jszip'
import type { EpubAssetResult, EpubDocumentResult } from '../../../../../shared/contracts/reading.ts'
import { collapse, findAll, findFirst, normalizeZipPath, resolveZipPath } from './xml.ts'

export type EpubVersion = string | number | undefined

/** 媒体路由按读取结果覆盖缓存头：请求版本已回收而回退当前版本时为 `no-store`。 */
export interface EpubReadOutcome {
  fallbackVersion?: boolean
}

export interface EpubVisual {
  prepare(request?: { bookId?: string; filePath?: string }): Promise<EpubPrepared>
  readDocument(request?: {
    bookId?: string
    filePath?: string
    href?: string
    assetBase?: string
    docBase?: string
    version?: EpubVersion
    expectedVersion?: string
  }): Promise<EpubDocumentResult & EpubReadOutcome>
  readAsset(request?: {
    bookId?: string
    filePath?: string
    path?: string
    version?: EpubVersion
    expectedVersion?: string
  }): Promise<EpubAssetResult & EpubReadOutcome>
  cover(request?: { bookId?: string; filePath?: string }): Promise<EpubAssetResult | null>
}

/** 生成追加在资源路由查询串末尾的版本参数；未提供版本时保持原 URL 形态。 */
export function versionQuery(version: EpubVersion): string {
  if (version === undefined || version === null || version === '') return ''
  return `&v=${encodeURIComponent(String(version))}`
}

export interface EpubManifestItem {
  id: string
  path: string
  mediaType: string
  properties: string[]
}

export const EPUB_META_VERSION = 2

export interface EpubRecord {
  metaVersion: typeof EPUB_META_VERSION
  sourceKey: string
  sourceMtimeMs: number
  sourceSize: number
  title: string
  author: string
  opfPath: string
  opfDir: string
  coverPath: string | null
  spine: Array<{ id: string; href: string }>
}

export interface EpubPrepared extends EpubRecord {
  root: string
  /** `prepare` 要求持有租约时返回，调用方读取结束后必须调用。 */
  release?: () => void
  /** 请求版本已被回收，本次返回的是回退到当前版本的内容。 */
  fallback?: boolean
}

export const MEGABYTE = 1024 * 1024
export const MAX_ENTRIES = 10000
export const MAX_ENTRY_BYTES = 50 * MEGABYTE
export const MAX_TOTAL_BYTES = 200 * MEGABYTE
export const CONTAINER_PATH = 'META-INF/container.xml'
export const ASSET_ROOT = 'files'
export const CONTENT_TYPES = new Map<string, string>([
  ['.css', 'text/css; charset=utf-8'],
  ['.xhtml', 'application/xhtml+xml'],
  ['.html', 'text/html; charset=utf-8'],
  ['.htm', 'text/html; charset=utf-8'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.gif', 'image/gif'],
  ['.webp', 'image/webp'],
  ['.svg', 'image/svg+xml'],
  ['.woff', 'font/woff'],
  ['.woff2', 'font/woff2'],
  ['.ttf', 'font/ttf'],
  ['.otf', 'font/otf'],
  ['.js', 'text/plain; charset=utf-8'],
])

/** 与 `contentKeyFor(..., 'epub')` 一致的全文 SHA-256，保证哈希与解压来自同一份字节。 */
export function epubContentKey(bytes: Buffer): string {
  return createHash('sha256').update(`size:${bytes.length}\n`).update(bytes).digest('hex')
}

export function parseEpubRecord(text: string): EpubRecord | null {
  let meta: any
  try {
    meta = JSON.parse(text)
  } catch {
    return null
  }
  const complete = meta && meta.metaVersion === EPUB_META_VERSION && typeof meta.opfPath === 'string' && typeof meta.opfDir === 'string'
    && typeof meta.sourceKey === 'string' && typeof meta.sourceMtimeMs === 'number' && typeof meta.sourceSize === 'number'
    && Array.isArray(meta.spine) && 'coverPath' in meta
  return complete ? meta as EpubRecord : null
}

/** 校验 `meta.json` 里 OPF 与 spine 路径合法；非法路径视为不完整。 */
export function epubMetaPaths(meta: EpubRecord): { opfPath: string; spinePaths: string[] } | null {
  try {
    const opfPath = normalizeZipPath(meta.opfPath)
    if (meta.opfDir !== posix.dirname(opfPath)) return null
    const spinePaths = meta.spine.map(item => {
      if (!item || typeof item.href !== 'string') throw new Error('invalid spine item')
      return normalizeZipPath(posix.join(meta.opfDir, item.href))
    })
    return { opfPath, spinePaths }
  } catch { return null }
}

/** 版本目录完整性签名；目录增删文件或 meta 改写会改变签名，使缓存失效。 */
export async function epubMetaSignature(root: string, meta: EpubRecord): Promise<string> {
  const assetRoot = join(root, ASSET_ROOT)
  const dirs = new Set<string>([assetRoot, join(assetRoot, meta.opfDir)])
  const paths = epubMetaPaths(meta)
  for (const path of paths?.spinePaths ?? []) dirs.add(dirname(join(assetRoot, path)))
  const parts: string[] = []
  for (const path of [root, join(root, 'meta.json'), ...[...dirs].sort()]) {
    const info = await stat(path)
    parts.push(`${path}=${info.mtimeMs}:${info.ctimeMs}:${info.size}`)
  }
  return parts.join('|')
}

export interface EpubSnapshotIo {
  readFile?: (path: string) => Promise<Buffer>
  stat?: (path: string) => Promise<{ size: number; mtimeMs: number }>
}

export interface SourceSnapshot { mtimeMs: number; size: number; sourceKey: string; identity: string; bytes: Buffer }

/** 读取前后 stat 一致才接受快照，同一份字节计算哈希与身份，解压与 meta 都来自该快照。 */
export async function readEpubSnapshot(filePath: string, attempts: number, io: EpubSnapshotIo = {}): Promise<SourceSnapshot> {
  const read = io.readFile ?? ((path: string) => readFile(path))
  const statFile = io.stat ?? ((path: string) => stat(path))
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const before = await statFile(filePath)
    const bytes = await read(filePath)
    const info = await statFile(filePath)
    if (before.size !== info.size || before.mtimeMs !== info.mtimeMs || info.size !== bytes.length) continue
    const sourceKey = epubContentKey(bytes)
    return { mtimeMs: info.mtimeMs, size: info.size, sourceKey, identity: `${sourceKey}:${info.mtimeMs}:${info.size}`, bytes }
  }
  throw new Error('EPUB 源文件在准备期间持续变化')
}

export function isIncompleteError(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | null)?.code
  return code === 'ENOENT' || code === 'ENOTDIR' || code === 'EISDIR'
}

export function missingAsNull<T>(run: Promise<T>): Promise<T | null> {
  return run.catch(error => {
    if (isIncompleteError(error)) return null
    throw error
  })
}

export interface EpubMetaStore { read(root: string): Promise<EpubRecord | null>; delete(root: string): void }

/** 缓存版本目录完整性；目录或 meta 变化时重新校验，非缺失类 I/O 错误向上抛。 */
export function createEpubMetaStore(): EpubMetaStore {
  const cache = new Map<string, { record: EpubRecord; signature: string }>()
  async function isFile(path: string): Promise<boolean> {
    try {
      return (await stat(path)).isFile()
    } catch (error) {
      if (isIncompleteError(error)) return false
      throw error
    }
  }
  async function verify(root: string, meta: EpubRecord): Promise<string | null> {
    const paths = epubMetaPaths(meta)
    if (!paths) return null
    const assetRoot = join(root, ASSET_ROOT)
    if (!(await isFile(join(assetRoot, paths.opfPath)))) return null
    for (const path of paths.spinePaths) {
      if (!(await isFile(join(assetRoot, path)))) return null
    }
    try {
      return await epubMetaSignature(root, meta)
    } catch (error) {
      if (isIncompleteError(error)) return null
      throw error
    }
  }
  async function read(root: string): Promise<EpubRecord | null> {
    const cached = cache.get(root)
    if (cached) {
      try {
        if (await epubMetaSignature(root, cached.record) === cached.signature) return cached.record
      } catch (error) {
        if (!isIncompleteError(error)) throw error
      }
      cache.delete(root)
    }
    let text: string
    try {
      text = await readFile(join(root, 'meta.json'), 'utf8')
    } catch (error) {
      if (isIncompleteError(error)) return null
      throw error
    }
    const meta = parseEpubRecord(text)
    if (!meta) return null
    const signature = await verify(root, meta)
    if (!signature) return null
    cache.set(root, { record: meta, signature })
    return meta
  }
  return { read, delete: root => { cache.delete(root) } }
}

export async function loadZip(buffer: Buffer): Promise<JSZip> {
  const zip = await JSZip.loadAsync(buffer)
  const entries = Object.values(zip.files).filter(entry => !entry.dir)
  if (entries.length > MAX_ENTRIES) throw new Error(`EPUB 条目超过 ${MAX_ENTRIES} 个`)
  let total = 0
  for (const entry of entries) {
    const size = (entry as any)._data?.uncompressedSize ?? 0
    if (size > MAX_ENTRY_BYTES) throw new Error(`EPUB 单条解压后超过 50 MB：${entry.name}`)
    total += size
    if (total > MAX_TOTAL_BYTES) throw new Error('EPUB 解压后总大小超过 200 MB')
  }
  return zip
}

export function sameSource(meta: EpubRecord, sourceKey: string, mtimeMs: number, size: number): boolean {
  return meta.sourceKey === sourceKey && meta.sourceMtimeMs === mtimeMs && meta.sourceSize === size
}

export function readManifest(packageElement: any, opfPath: string): Map<string, EpubManifestItem> {
  const manifest = new Map<string, EpubManifestItem>()
  for (const item of findAll(packageElement, 'item')) {
    const id = item.getAttribute('id')
    const href = item.getAttribute('href')
    if (!id || !href) continue
    const path = resolveZipPath(opfPath, href)
    if (!path) continue
    const mediaType = (item.getAttribute('media-type') ?? '').toLowerCase()
    const properties = (item.getAttribute('properties') ?? '').split(/\s+/).filter(Boolean)
    manifest.set(id, { id, path, mediaType, properties })
  }
  return manifest
}

export function readSpine(packageElement: any, manifest: Map<string, EpubManifestItem>): EpubManifestItem[] {
  return findAll(packageElement, 'itemref')
    .map(ref => manifest.get(ref.getAttribute('idref')))
    .filter((item): item is EpubManifestItem => Boolean(item))
}

export function findCoverPath(packageElement: any, manifest: Map<string, EpubManifestItem>, opfPath: string): string | null {
  const metadata = findFirst(packageElement, 'metadata')
  if (metadata) {
    for (const meta of findAll(metadata, 'meta')) {
      if (String(meta.getAttribute('name') ?? '').toLowerCase() !== 'cover') continue
      const item = manifest.get(String(meta.getAttribute('content') ?? ''))
      if (item && item.mediaType.startsWith('image/')) return item.path
    }
  }
  for (const item of manifest.values()) {
    if (item.properties.includes('cover-image') && item.mediaType.startsWith('image/')) return item.path
  }
  const guide = findFirst(packageElement, 'guide')
  if (guide) {
    for (const ref of findAll(guide, 'reference')) {
      if (String(ref.getAttribute('type') ?? '').toLowerCase() !== 'cover') continue
      const target = resolveZipPath(opfPath, ref.getAttribute('href'))
      if (!target) continue
      for (const item of manifest.values()) {
        if (item.path === target && item.mediaType.startsWith('image/')) return item.path
      }
    }
  }
  return null
}

export function readMetadata(packageElement: any): { title: string; author: string } {
  const metadata = findFirst(packageElement, 'metadata')
  const read = (tag: string) => metadata ? collapse(findFirst(metadata, tag)?.textContent) : ''
  return { title: read('title'), author: read('creator') }
}
