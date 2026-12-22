import JSZip from 'jszip'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { CompanionSettings } from '../../../shared/contracts/companion.ts'
import type { BackupRestoreFailure, BackupRestoreResult } from '../../../shared/contracts/backup.ts'
import { isSupportedFormat } from '../../../shared/book-format.ts'
import { legacyContentKeyFor, usesFullContentHash, type Book } from '../library/book.ts'
import { ReaderError, errorCode, errorRetryable } from '../../lib/errors.ts'
import { DataCorruptionError, readJsonStrict, writeJson } from '../../lib/fs-json.ts'
import { enqueueWrite } from '../../lib/write-queue.ts'
import { assertCompanionSettingsShape, companionSettingsPath, memoryModeOf, roleBookSourceOf, updateCompanionSettings } from '../companion/settings-store.ts'
import { presetsPath } from '../prompts/store.ts'
import { exportBackup } from './export.ts'
import { assertArchiveLimits, BACKUP_PREFIX, isObject, normalizeManifest, readZipJson } from './manifest.ts'
import { remapMemory, remapNotes, remapRoles } from './notes.ts'
import { remapLongNotes } from './long-notes.ts'

export type CompanionSettingsUpdater = (mutate: (current: CompanionSettings) => CompanionSettings) => Promise<CompanionSettings>

/** 测试专用同步钩子；生产调用不传，用于在设置写入排队后提供确定性 barrier。 */
export interface RestoreTestHooks {
  afterMetaEnqueue?(): void
  /** 进度或预设写入排队后调用，参数为复用的写入队列键。 */
  afterDataEnqueue?(key: string): void
  /** 批注、长笔记、记忆或角色卡写入排队后调用，参数为复用的写入队列键。 */
  afterNotesEnqueue?(key: string): void
}

interface RestoreMapping {
  old: { bookId: string }
  target: Book
}

/** 严格读取并要求根是对象：存储对非对象根按 {} 或默认设置降级，恢复写入会覆盖用户数据。 */
async function readObjectStrict(path: string): Promise<Record<string, unknown>> {
  const value = await readJsonStrict<unknown>(path, {})
  if (!isObject(value)) throw new DataCorruptionError(path)
  return value
}

/** 记录映射字段（标签/进度/伴读开关）出现非对象值时同样按损坏中止，否则恢复会把它们重置为空。 */
function assertObjectField(path: string, value: Record<string, unknown>, key: string): void {
  if (value[key] !== undefined && !isObject(value[key])) throw new DataCorruptionError(path)
}

async function applyRestore(
  archivePath: string,
  dataDir: string,
  libraryDir: string,
  targetBooks: readonly Book[],
  settingsUpdater?: CompanionSettingsUpdater,
  hooks?: RestoreTestHooks,
): Promise<BackupRestoreResult> {
  const zip = await JSZip.loadAsync(await readFile(archivePath))
  assertArchiveLimits(zip)
  const manifestEntry = zip.file('manifest.json')
  if (!manifestEntry) throw new Error('备份缺少 manifest.json')
  const manifest = normalizeManifest(JSON.parse(await manifestEntry.async('string')))
  if (!manifest) throw new Error('备份版本不兼容或 manifest 损坏')

  const targetById = new Map(targetBooks.map(book => [book.id, book]))
  const targetByContent = new Map<string, Book>()
  for (const book of targetBooks) {
    if (book.duplicateOf) continue
    if (!targetByContent.has(book.contentKey)) targetByContent.set(book.contentKey, book)
  }
  const legacyKeys = new Map<string, string | null>()
  async function legacyKeyOf(book: Book): Promise<string | null> {
    if (!legacyKeys.has(book.id)) {
      // 旧备份的 EPUB/TXT/MD 指纹来自首尾采样，只读固定首尾块，不受扫描期大小上限限制；读取失败只表示无法兼容匹配。
      legacyKeys.set(book.id, await legacyContentKeyFor(book.path, book.size).catch(() => null))
    }
    return legacyKeys.get(book.id) ?? null
  }
  const mappings: RestoreMapping[] = []
  const ambiguous: string[] = []
  const failed: BackupRestoreFailure[] = []
  const seen = new Set<string>()
  for (const old of manifest.books) {
    let target = targetByContent.get(old.contentKey)
    if (!target && isSupportedFormat(old.format) && usesFullContentHash(old.format)) {
      // 与扫描迁移一致：候选只限全文哈希格式并跳过副本，允许 TXT/MD/EPUB 跨格式改名；旧备份 manifest 无大小可过滤。
      const matches: Book[] = []
      for (const candidate of targetBooks) {
        if (candidate.duplicateOf || !usesFullContentHash(candidate.format)) continue
        if (await legacyKeyOf(candidate) === old.contentKey) matches.push(candidate)
      }
      if (matches.length === 1) target = matches[0]
      else if (matches.length > 1) ambiguous.push(old.bookId)
    }
    if (!target || seen.has(target.id)) continue
    seen.add(target.id)
    mappings.push({ old, target })
  }
  const mapping = new Map(mappings.map(item => [item.old.bookId, item.target.id]))
  const progressPath = join(dataDir, 'progress.json')
  const metaPath = join(dataDir, 'library-meta.json')
  const companionPath = companionSettingsPath(dataDir)
  // 目标进度/元信息/伴读设置损坏时，宽松读取会当成 {} 或默认设置写回，未匹配书的数据与可修复字节一起丢失；
  // 因此在写入任何文件之前严格校验 JSON 与根结构，损坏即抛 data-corrupt 中止，由恢复前快照兜底。
  await readObjectStrict(progressPath)
  const meta = await readObjectStrict(metaPath)
  for (const key of ['tags', 'status', 'rating']) assertObjectField(metaPath, meta, key)
  const companion = await readObjectStrict(companionPath)
  // 嵌套 map 也要预检：设置归一化会把非法条目丢掉后写回，未匹配书的伴读/记忆设置会一起消失。
  assertCompanionSettingsShape(companionPath, companion)
  const notes = await remapNotes(zip, dataDir, mapping, hooks?.afterNotesEnqueue, failed)

  const backupProgress = await readZipJson<Record<string, unknown>>(zip, `${BACKUP_PREFIX}/progress.json`, {})
  // 与 saveReadingProgress 共用队列键，避免并发保存与恢复互相覆盖。
  const progressPending = enqueueWrite(`progress:${dataDir}`, async () => {
    const progress = await readJsonStrict<Record<string, unknown>>(progressPath, {})
    for (const [oldId, targetId] of mapping) {
      delete progress[targetId]
      if (backupProgress[oldId] !== undefined) progress[targetId] = backupProgress[oldId]
    }
    await writeJson(progressPath, progress)
  })
  hooks?.afterDataEnqueue?.(`progress:${dataDir}`)
  await progressPending

  const backupMeta = await readZipJson<Record<string, any>>(zip, `${BACKUP_PREFIX}/library-meta.json`, {})
  const metaPending = enqueueWrite(metaPath, async () => {
    const meta = await readJsonStrict<Record<string, any>>(metaPath, {})
    for (const [oldId, targetId] of mapping) {
      for (const key of ['tags', 'status', 'rating']) {
        if (!isObject(meta[key])) meta[key] = {}
        if (backupMeta[key]?.[oldId] !== undefined) meta[key][targetId] = backupMeta[key][oldId]
        else delete meta[key][targetId]
      }
    }
    await writeJson(metaPath, meta)
  })
  hooks?.afterMetaEnqueue?.()
  await metaPending

  const backupCompanion = await readZipJson<Record<string, any>>(zip, `${BACKUP_PREFIX}/companion.json`, {})
  const updateSettings: CompanionSettingsUpdater = settingsUpdater ?? (mutate => updateCompanionSettings(dataDir, mutate))
  await updateSettings(current => {
    const notes = { ...current.notes }
    const books = { ...current.memory.books }
    const bookReaders = { ...(current.memory.bookReaders ?? {}) }
    const roleBooks = { ...current.roles.books }
    const playPrompts = { ...current.roles.playPrompts }
    for (const [oldId, targetId] of mapping) {
      const noteValue = backupCompanion.notes?.[oldId]
      if (typeof noteValue === 'boolean') notes[targetId] = noteValue
      else delete notes[targetId]
      const memoryValue = backupCompanion.memory?.books?.[oldId]
      if (memoryValue === 'inherit' || memoryValue === 'on' || memoryValue === 'off') books[targetId] = memoryValue
      else delete books[targetId]
      const roleValue = roleBookSourceOf(backupCompanion.roles?.books?.[oldId])
      if (roleValue) roleBooks[targetId] = roleValue
      else delete roleBooks[targetId]
      const playPrompt = backupCompanion.roles?.playPrompts?.[oldId]
      if (typeof playPrompt === 'boolean') playPrompts[targetId] = playPrompt
      else delete playPrompts[targetId]
      // 本书是否使用全局记忆的覆盖也要跟着换 id，否则恢复后会退回跟随全局。
      const readerState = backupCompanion.memory?.bookReaders?.[oldId]
      if (readerState === 'inherit' || readerState === 'on' || readerState === 'off') bookReaders[targetId] = readerState
      else delete bookReaders[targetId]
    }
    const rawMode = backupCompanion.memory?.mode
    const mode = rawMode === undefined ? current.memory.mode : (memoryModeOf(rawMode) ?? current.memory.mode)
    return {
      notes,
      notesGlobal: typeof backupCompanion.notesGlobal === 'boolean' ? backupCompanion.notesGlobal : current.notesGlobal,
      memory: {
        mode,
        books,
        ...(Object.keys(bookReaders).length > 0 ? { bookReaders } : {}),
      },
      roles: {
        enabled: typeof backupCompanion.roles?.enabled === 'boolean' ? backupCompanion.roles.enabled : current.roles.enabled,
        books: roleBooks,
        playPrompt: typeof backupCompanion.roles?.playPrompt === 'boolean' ? backupCompanion.roles.playPrompt : current.roles.playPrompt,
        playPrompts,
      },
      autoApplyNotes: typeof backupCompanion.autoApplyNotes === 'boolean' ? backupCompanion.autoApplyNotes : current.autoApplyNotes,
    }
  })

  const presets = zip.file(`${BACKUP_PREFIX}/presets.json`)
  if (presets) {
    // 复用提示词存储的队列键，避免与并发保存预设互相覆盖。
    const output = presetsPath(dataDir)
    const bytes = await presets.async('nodebuffer')
    const pending = enqueueWrite(output, () => writeFile(output, bytes))
    hooks?.afterDataEnqueue?.(output)
    await pending
  }

  await remapMemory(zip, dataDir, mapping, hooks?.afterNotesEnqueue)
  await remapRoles(zip, dataDir, mapping, hooks?.afterNotesEnqueue)
  const longNotes = await remapLongNotes(zip, libraryDir, mapping, targetById, hooks?.afterNotesEnqueue, failed)
  return {
    matched: mappings.length,
    skipped: manifest.books.length - mappings.length,
    ambiguous,
    ...(failed.length > 0 ? { failed } : {}),
    notes,
    longNotes,
    snapshotPath: '',
  }
}

export async function restoreBackup(
  archivePath: string,
  dataDir: string,
  libraryDir: string,
  targetBooks: readonly Book[],
  appVersion: string,
  settingsUpdater?: CompanionSettingsUpdater,
  hooks?: RestoreTestHooks,
): Promise<BackupRestoreResult> {
  const snapshot = await exportBackup(dataDir, libraryDir, targetBooks, appVersion, 'pre-restore')
  try {
    const result = await applyRestore(archivePath, dataDir, libraryDir, targetBooks, settingsUpdater, hooks)
    return { ...result, snapshotPath: snapshot.path }
  } catch (error) {
    try {
      await applyRestore(snapshot.path, dataDir, libraryDir, targetBooks, settingsUpdater)
    } catch {
      // Keep the original error; the snapshot path remains available to the user.
    }
    const message = error instanceof Error ? error.message : String(error)
    // 保留原始错误码（如 data-corrupt），客户端才能区分数据损坏与普通失败。
    throw new ReaderError(errorCode(error, 'reader-error'), `${message}（已保留恢复前快照：${snapshot.path}）`, errorRetryable(error))
  }
}
