import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join, posix } from 'node:path'
import JSZip from 'jszip'
import type { EpubManifestItem, EpubRecord } from './types.ts'
import { contentKeyFor } from '../../../library/book.ts'
import {
  ASSET_ROOT,
  CONTAINER_PATH,
  MAX_ENTRIES,
  MAX_ENTRY_BYTES,
  MAX_TOTAL_BYTES,
} from './types.ts'
import {
  assertBookId,
  collapse,
  elementChildren,
  findAll,
  findFirst,
  localName,
  normalizeZipPath,
  parseXml,
  resolveZipPath,
} from './xml.ts'

const MAX_PREPARE_ATTEMPTS = 5

function collapseWhitespace(text: unknown): string {
  return collapse(text)
}

export function readManifest(packageElement: any, opfPath: string): Map<string, EpubManifestItem> {
  const manifest = new Map<string, EpubManifestItem>()
  for (const item of findAll(packageElement, 'item')) {
    const id = item.getAttribute('id')
    const href = item.getAttribute('href')
    if (!id || !href) continue
    const path = resolveZipPath(opfPath, href)
    if (!path) continue
    manifest.set(id, {
      id,
      path,
      mediaType: (item.getAttribute('media-type') ?? '').toLowerCase(),
      properties: (item.getAttribute('properties') ?? '').split(/\s+/).filter(Boolean),
    })
  }
  return manifest
}

function readSpine(packageElement: any, manifest: Map<string, EpubManifestItem>): EpubManifestItem[] {
  const items: EpubManifestItem[] = []
  for (const ref of findAll(packageElement, 'itemref')) {
    const item = manifest.get(ref.getAttribute('idref'))
    if (item) items.push(item)
  }
  return items
}

function findCoverPath(packageElement: any, manifest: Map<string, EpubManifestItem>, opfPath: string): string | null {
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

function readMetadata(packageElement: any): { title: string; author: string } {
  const metadata = findFirst(packageElement, 'metadata')
  const title = metadata ? collapseWhitespace(findFirst(metadata, 'title')?.textContent) : ''
  const author = metadata ? collapseWhitespace(findFirst(metadata, 'creator')?.textContent) : ''
  return { title, author }
}

async function loadZip(filePath: string): Promise<JSZip> {
  const zip = await JSZip.loadAsync(await readFile(filePath))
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

interface SourceSnapshot {
  mtimeMs: number
  size: number
  sourceKey: string
  identity: string
}

export interface EpubArchive {
  root: string
  bookRoot(bookId: string): string
  prepare(request?: { bookId?: string; filePath?: string }): Promise<EpubRecord>
}

export function createEpubArchive({
  dataDir,
  openZip = loadZip,
}: {
  dataDir: string
  openZip?: (filePath: string) => Promise<JSZip>
}): EpubArchive {
  const rootDir = dataDir
  const pending = new Map<string, Promise<EpubRecord>>()
  const activeRoots = new Map<string, string>()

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

  async function sourceSnapshot(filePath: string): Promise<SourceSnapshot> {
    const info = await stat(filePath)
    const sourceKey = await contentKeyFor(filePath, info.size)
    return {
      mtimeMs: info.mtimeMs,
      size: info.size,
      sourceKey,
      identity: `${sourceKey}:${info.mtimeMs}:${info.size}`,
    }
  }

  async function prepare(request: { bookId?: string; filePath?: string } = {}): Promise<EpubRecord> {
    const { bookId, filePath } = request
    const id = assertBookId(bookId)
    if (typeof filePath !== 'string' || !filePath) throw new Error('filePath is required')
    for (let attempt = 0; attempt < MAX_PREPARE_ATTEMPTS; attempt += 1) {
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
      const record = await task
      if ((await sourceSnapshot(filePath)).identity === source.identity) {
        activeRoots.set(id, versionRoot(id, source))
        return record
      }
    }
    throw new Error('EPUB 源文件在准备期间持续变化')
  }

  async function prepareVersion(id: string, filePath: string, source: SourceSnapshot): Promise<EpubRecord> {
    const root = versionRoot(id, source)
    const metaPath = join(root, 'meta.json')
    try {
      const cached: any = JSON.parse(await readFile(metaPath, 'utf8'))
      if (cached.sourceMtimeMs === source.mtimeMs && cached.sourceSize === source.size && 'coverPath' in cached) {
        await stat(join(root, ASSET_ROOT, cached.opfPath))
        return cached
      }
    } catch {
      // Rebuild missing or stale assets.
    }

    const base = bookBase(id)
    await mkdir(base, { recursive: true })
    const staging = await mkdtemp(join(base, '.build-'))
    try {
      const record = await extract(filePath, staging, source)
      await publish(staging, root)
      return record
    } catch (error) {
      await rm(staging, { recursive: true, force: true }).catch(() => {})
      throw error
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

  async function publish(staging: string, root: string): Promise<void> {
    try {
      await rename(staging, root)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? ''
      const published = await stat(join(root, 'meta.json')).then(() => true, () => false)
      if (!published || !['EEXIST', 'ENOTEMPTY', 'EPERM', 'EACCES'].includes(code)) throw error
      await rm(staging, { recursive: true, force: true })
    }
  }

  return { root: rootDir, bookRoot, prepare }
}

export { elementChildren, localName }
