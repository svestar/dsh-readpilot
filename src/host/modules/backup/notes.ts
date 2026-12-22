import type JSZip from 'jszip'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import type { BackupRestoreFailure } from '../../../shared/contracts/backup.ts'
import { writeJson } from '../../lib/fs-json.ts'
import { enqueueWrite } from '../../lib/write-queue.ts'
import { notesPath } from '../notes/store.ts'
import { BACKUP_PREFIX, MAX_BACKUP_TEXT, isObject, parseBackupText } from './manifest.ts'

/** 恢复写入在入队后回调，测试据此在队列里建立确定性 barrier。 */
export type RestoreQueueHook = (key: string) => void

const NOTE_FIELDS = ['blockIndex', 'offset'] as const
const NOTE_ANCHOR_TEXTS = ['quotePrefix', 'quoteSuffix', 'textHash', 'blockHash'] as const
const NOTE_ANCHOR_OFFSETS = ['start', 'end'] as const
const NOTE_KINDS = new Set(['annotation', 'bookmark'])
const NOTE_COLORS = new Set(['yellow', 'green', 'blue', 'pink', 'purple'])

/**
 * 恢复写入的批注记录必须符合 `NoteRecord` 契约：存储读取按契约消费这些字段，
 * 类型不符的记录会在批注搜索（`quote.toLowerCase`）与工具路径（`quote.slice`）抛错。
 */
function isValidNoteRecord(value: unknown): boolean {
  if (!isObject(value)) return false
  if (typeof value.id !== 'string' || !value.id) return false
  if (typeof value.chapterId !== 'string' || !value.chapterId.trim()) return false
  if (typeof value.note !== 'string' || typeof value.quote !== 'string') return false
  if (!NOTE_KINDS.has(value.kind as string) || !NOTE_COLORS.has(value.color as string)) return false
  if (typeof value.annotation !== 'string') return false
  if (!Number.isFinite(value.createdAt) || !Number.isFinite(value.updatedAt)) return false
  if (!NOTE_FIELDS.every(name => Number.isInteger(value[name]) && (value[name] as number) >= 0)) return false
  const optionalText = NOTE_ANCHOR_TEXTS.every(name => value[name] === undefined || typeof value[name] === 'string')
  const optionalOffset = NOTE_ANCHOR_OFFSETS.every(
    name => value[name] === undefined || (Number.isInteger(value[name]) && (value[name] as number) >= 0),
  )
  return optionalText && optionalOffset
}

export async function remapNotes(
  zip: JSZip,
  dataDir: string,
  mapping: Map<string, string>,
  onEnqueue?: RestoreQueueHook,
  failures: BackupRestoreFailure[] = [],
): Promise<number> {
  const root = join(dataDir, 'notes')
  await mkdir(root, { recursive: true })
  let count = 0
  for (const [oldId, targetId] of mapping) {
    const targetPath = notesPath(dataDir, targetId)
    const entryName = `${BACKUP_PREFIX}/notes/${oldId}.json`
    const entry = zip.file(entryName)
    let parsed: any[] | null = null
    if (entry) {
      const raw = await entry.async('string')
      if (raw.length > MAX_BACKUP_TEXT) throw new Error('备份批注过大，无法恢复')
      const value = parseBackupText(raw, entryName, 'notes', failures)
      if (value === undefined) continue
      // 合法 JSON 但不是数组、或含无效记录时都算结构损坏：只报告并跳过，绝不删除目标批注。
      if (!Array.isArray(value) || !value.every(isValidNoteRecord)) {
        failures.push({ entry: entryName, scope: 'notes', code: 'data-corrupt' })
        continue
      }
      parsed = value
    }
    // 与批注存储共用队列键，恢复写入排在并发编辑之后，不会互相覆盖。
    const pending = enqueueWrite(targetPath, async () => {
      await rm(targetPath, { force: true })
      if (!parsed) return
      for (const note of parsed) {
        if (isObject(note)) note.bookId = targetId
      }
      await writeJson(targetPath, parsed)
      count += parsed.length
    })
    onEnqueue?.(targetPath)
    await pending
  }
  return count
}

function memoryEntries(zip: JSZip, mapping: Map<string, string>): Map<string, string> {
  const result = new Map<string, string>()
  for (const name of Object.keys(zip.files)) {
    if (!name.startsWith(`${BACKUP_PREFIX}/memory/`) || zip.files[name].dir) continue
    const rel = name.slice(`${BACKUP_PREFIX}/memory/`.length)
    if (rel === 'reader.md' || rel.startsWith('.history/reader/')) {
      result.set(`memory/${rel}`, name)
      continue
    }
    const direct = /^([^/]+)\.md$/.exec(rel)
    if (direct && mapping.has(direct[1])) {
      result.set(`memory/${mapping.get(direct[1])}.md`, name)
      continue
    }
    const history = /^\.history\/([^/]+)\/(.+)$/.exec(rel)
    if (history && mapping.has(history[1])) {
      result.set(`memory/.history/${mapping.get(history[1])}/${history[2]}`, name)
    }
  }
  return result
}

function roleEntries(zip: JSZip, mapping: Map<string, string>): Map<string, string> {
  const result = new Map<string, string>()
  for (const name of Object.keys(zip.files)) {
    if (!name.startsWith(`${BACKUP_PREFIX}/roles/`) || zip.files[name].dir) continue
    const rel = name.slice(`${BACKUP_PREFIX}/roles/`.length)
    if (rel === 'global.md' || rel.startsWith('.history/global/')) {
      result.set(`roles/${rel}`, name)
      continue
    }
    const direct = /^([^/]+)\.md$/.exec(rel)
    if (direct && mapping.has(direct[1])) {
      result.set(`roles/${mapping.get(direct[1])}.md`, name)
      continue
    }
    const history = /^\.history\/([^/]+)\/(.+)$/.exec(rel)
    if (history && mapping.has(history[1])) {
      result.set(`roles/.history/${mapping.get(history[1])}/${history[2]}`, name)
    }
  }
  return result
}

function cardNameOf(rel: string, dirName: string): string | null {
  const rest = rel.slice(dirName.length + 1)
  const direct = /^([^/]+)\.md$/.exec(rest)
  if (direct) return direct[1]
  const history = /^\.history\/([^/]+)\//.exec(rest)
  return history ? history[1] : null
}

/** 记忆与角色卡都按 `card:<root>:<name>` 队列键写，与卡片存储并发编辑串行。 */
async function remapCards(
  zip: JSZip,
  dataDir: string,
  dirName: string,
  globalName: string,
  mapping: Map<string, string>,
  entries: Map<string, string>,
  onEnqueue?: RestoreQueueHook,
): Promise<void> {
  const root = join(dataDir, dirName)
  const byName = new Map<string, [string, string][]>()
  for (const [rel, source] of entries) {
    const name = cardNameOf(rel, dirName)
    if (!name) continue
    const list = byName.get(name) ?? []
    list.push([rel, source])
    byName.set(name, list)
  }
  for (const name of new Set([globalName, ...mapping.values()])) {
    const key = `card:${resolve(root)}:${name}`
    const pending = enqueueWrite(key, async () => {
      await rm(join(root, `${name}.md`), { force: true })
      await rm(join(root, '.history', name), { recursive: true, force: true })
      for (const [rel, source] of byName.get(name) ?? []) {
        const entry = zip.file(source)
        if (!entry) continue
        const path = join(dataDir, rel)
        await mkdir(dirname(path), { recursive: true })
        await writeFile(path, await entry.async('nodebuffer'))
      }
    })
    onEnqueue?.(key)
    await pending
  }
}

export async function remapMemory(
  zip: JSZip,
  dataDir: string,
  mapping: Map<string, string>,
  onEnqueue?: RestoreQueueHook,
): Promise<void> {
  await remapCards(zip, dataDir, 'memory', 'reader', mapping, memoryEntries(zip, mapping), onEnqueue)
}

export async function remapRoles(
  zip: JSZip,
  dataDir: string,
  mapping: Map<string, string>,
  onEnqueue?: RestoreQueueHook,
): Promise<void> {
  await remapCards(zip, dataDir, 'roles', 'global', mapping, roleEntries(zip, mapping), onEnqueue)
}
