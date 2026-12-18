import { readFile } from 'node:fs/promises'
import JSZip from 'jszip'
import type { EpubAssetResult, EpubDocumentResult } from '../../../../../shared/contracts/reading.ts'
import { collapse, findAll, findFirst, resolveZipPath } from './xml.ts'

export type EpubVersion = string | number | undefined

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
  }): Promise<EpubDocumentResult>
  readAsset(request?: {
    bookId?: string
    filePath?: string
    path?: string
    version?: EpubVersion
    expectedVersion?: string
  }): Promise<EpubAssetResult>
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

export interface EpubRecord {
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

export async function loadZip(filePath: string): Promise<JSZip> {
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
    manifest.set(id, {
      id,
      path,
      mediaType: (item.getAttribute('media-type') ?? '').toLowerCase(),
      properties: (item.getAttribute('properties') ?? '').split(/\s+/).filter(Boolean),
    })
  }
  return manifest
}

export function readSpine(packageElement: any, manifest: Map<string, EpubManifestItem>): EpubManifestItem[] {
  const items: EpubManifestItem[] = []
  for (const ref of findAll(packageElement, 'itemref')) {
    const item = manifest.get(ref.getAttribute('idref'))
    if (item) items.push(item)
  }
  return items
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
  const title = metadata ? collapse(findFirst(metadata, 'title')?.textContent) : ''
  const author = metadata ? collapse(findFirst(metadata, 'creator')?.textContent) : ''
  return { title, author }
}
