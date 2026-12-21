import type JSZip from 'jszip'
import { join } from 'node:path'
import type { BackupBook, BackupManifest, BackupRestoreFailure } from '../../../shared/contracts/backup.ts'
import { errorCode } from '../../lib/errors.ts'
import { parseJsonStrict } from '../../lib/fs-json.ts'

export const BACKUP_VERSION = 1
export const MAX_BACKUP_ENTRIES = 20_000
export const MAX_BACKUP_TEXT = 2 * 1024 * 1024
export const MAX_BACKUP_ENTRY_BYTES = 50 * 1024 * 1024
export const MAX_BACKUP_TOTAL_BYTES = 200 * 1024 * 1024
export const BACKUP_PREFIX = 'data'
export const NOTES_PREFIX = 'library-notes'

export function stamp(): string {
  return new Date().toISOString().replace(/[:.]/g, '-')
}

export function backupDir(dataDir: string): string {
  return join(dataDir, 'backups')
}

export function safeName(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, '-')
}

export function isObject(value: unknown): value is Record<string, any> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

export function normalizeManifest(value: unknown): BackupManifest | null {
  if (!isObject(value) || value.version !== BACKUP_VERSION || !Array.isArray(value.books)) return null
  const books: BackupBook[] = []
  for (const item of value.books) {
    if (!isObject(item)) continue
    if (typeof item.bookId !== 'string' || typeof item.contentKey !== 'string') continue
    if (typeof item.title !== 'string' || typeof item.format !== 'string') continue
    books.push({ bookId: item.bookId, contentKey: item.contentKey, title: item.title, format: item.format })
  }
  return {
    version: BACKUP_VERSION,
    createdAt: typeof value.createdAt === 'number' ? value.createdAt : 0,
    appVersion: typeof value.appVersion === 'string' ? value.appVersion : '',
    books,
  }
}

const DRIVE_PREFIX = /^[A-Za-z]:/

/**
 * Reject zip names that escape the extraction root. Segments are compared as
 * whole names, so a legal file such as `Chapter-1..2-x.md` still passes.
 */
function assertSafeEntryName(name: string): void {
  const trimmed = name.endsWith('/') ? name.slice(0, -1) : name
  if (!trimmed || name.startsWith('/') || name.includes('\\') || DRIVE_PREFIX.test(name)) {
    throw new Error(`备份包含非法路径：${name}`)
  }
  for (const segment of trimmed.split('/')) {
    if (!segment || segment === '..') throw new Error(`备份包含非法路径：${name}`)
  }
}

export function assertArchiveLimits(zip: JSZip): void {
  const entries = Object.values(zip.files)
  if (entries.length > MAX_BACKUP_ENTRIES) {
    throw new Error('备份条目过多，无法恢复')
  }
  let total = 0
  for (const entry of entries) {
    assertSafeEntryName(entry.name)
    const size = Number((entry as any)._data?.uncompressedSize ?? 0)
    if (size > MAX_BACKUP_ENTRY_BYTES) {
      throw new Error(`备份单条解压后超过 50 MB：${entry.name}`)
    }
    total += size
    if (total > MAX_BACKUP_TOTAL_BYTES) {
      throw new Error('备份解压后总大小超过 200 MB')
    }
  }
}

export async function readZipJson<T>(zip: JSZip, name: string, fallback: T): Promise<T> {
  const entry = zip.file(name)
  if (!entry) return fallback
  const value = JSON.parse(await entry.async('string'))
  return value as T
}

/** 备份条目损坏时只记录并跳过：其余书继续恢复，失败项回报给调用方。 */
export function parseBackupText(
  text: string,
  entry: string,
  scope: BackupRestoreFailure['scope'],
  failures: BackupRestoreFailure[],
): unknown {
  try {
    return parseJsonStrict<unknown>(text, entry)
  } catch (error) {
    failures.push({ entry, scope, code: errorCode(error, 'data-corrupt') })
    return undefined
  }
}
