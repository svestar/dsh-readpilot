import { readFile } from 'node:fs/promises'
import { join, posix, sep } from 'node:path'
import type { EpubAssetResult } from '../../../../../shared/contracts/reading.ts'
import type { EpubArchive } from './archive.ts'
import { rewriteCss } from './css.ts'
import { ASSET_ROOT, CONTENT_TYPES, type EpubReadOutcome, type EpubVersion } from './types.ts'
import { normalizeZipPath } from './xml.ts'

export function createEpubAsset(
  archive: EpubArchive,
  readBytes: (path: string) => Promise<Buffer> = path => readFile(path),
) {
  async function readAsset(request: {
    bookId?: string
    filePath?: string
    path?: string
    version?: EpubVersion
    expectedVersion?: string
  } = {}): Promise<EpubAssetResult & EpubReadOutcome> {
    const { bookId, filePath, path, version, expectedVersion } = request
    const id = String(bookId ?? '')
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new Error('bookId must match [A-Za-z0-9_-]{1,64}')
    const prepared = await archive.prepare({ bookId: id, filePath, version: expectedVersion, hold: true })
    try {
      if (typeof path !== 'string' || !path) throw new Error('path is required')
      const safePath = normalizeZipPath(path)
      const root = join(prepared.root, ASSET_ROOT)
      const target = join(root, safePath)
      const rootPrefix = root.endsWith(sep) ? root : `${root}${sep}`
      if (target !== root && !target.startsWith(rootPrefix)) {
        throw new Error('asset path escapes EPUB root')
      }
      let bytes = await readBytes(target)
      const extension = posix.extname(safePath).toLowerCase()
      let contentType: string = CONTENT_TYPES.get(extension) ?? 'application/octet-stream'
      if (extension === '.css') {
        const outputVersion = version ?? (expectedVersion !== undefined ? prepared.sourceKey : undefined)
        const text = rewriteCss(bytes.toString('utf8'), { currentPath: safePath, bookId: id, version: outputVersion })
        bytes = Buffer.from(text, 'utf8')
        contentType = CONTENT_TYPES.get('.css') ?? 'text/css; charset=utf-8'
      }
      return prepared.fallback ? { bytes, contentType, fallbackVersion: true } : { bytes, contentType }
    } finally {
      prepared.release?.()
    }
  }

  async function cover(request: { bookId?: string; filePath?: string } = {}): Promise<EpubAssetResult | null> {
    const id = String(request.bookId ?? '')
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new Error('bookId must match [A-Za-z0-9_-]{1,64}')
    const meta = await archive.prepare({ bookId: id, filePath: request.filePath, hold: true })
    try {
      if (!meta.coverPath) return null
      const root = join(meta.root, ASSET_ROOT)
      const target = join(root, meta.coverPath)
      const rootPrefix = root.endsWith(sep) ? root : `${root}${sep}`
      if (target !== root && !target.startsWith(rootPrefix)) return null
      const bytes = await readBytes(target).catch(() => null)
      if (!bytes) return null
      const extension = posix.extname(meta.coverPath).toLowerCase()
      return { bytes, contentType: CONTENT_TYPES.get(extension) ?? 'image/jpeg' }
    } finally {
      meta.release?.()
    }
  }

  return { readAsset, cover }
}
