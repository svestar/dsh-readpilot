import type JSZip from 'jszip'
import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import type { BackupRestoreFailure } from '../../../shared/contracts/backup.ts'
import type { Book } from '../library/book.ts'
import { NOTES_DIR_NAME } from '../../lib/notes-paths.ts'
import { readJson, writeJson } from '../../lib/fs-json.ts'
import { enqueueWrite } from '../../lib/write-queue.ts'
import { NoteFileError, ensureNotesRootOwnership } from '../notes/files/paths.ts'
import { notesPath } from '../notes/store.ts'
import { BACKUP_PREFIX, MAX_BACKUP_TEXT, NOTES_PREFIX, isObject, parseBackupText } from './manifest.ts'

/** 恢复写入在入队后回调，测试据此在队列里建立确定性 barrier。 */
export type RestoreQueueHook = (key: string) => void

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
      if (Array.isArray(value)) parsed = value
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

function noteMetaOf(value: unknown): { bookId?: string } {
  return isObject(value) && typeof value.bookId === 'string' ? { bookId: value.bookId } : {}
}

async function targetNoteDirs(libraryDir: string, bookIds: Set<string>): Promise<string[]> {
  const root = join(libraryDir, NOTES_DIR_NAME)
  let entries
  try {
    entries = await readdir(root, { withFileTypes: true })
  } catch (error) {
    if ((error as NodeJS.ErrnoException | null)?.code === 'ENOENT') return []
    throw error
  }
  const dirs: string[] = []
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name === '.history') continue
    const dir = join(root, entry.name)
    const meta = noteMetaOf(await readJson<unknown>(join(dir, '.book.json'), {}))
    if (meta.bookId && bookIds.has(meta.bookId)) dirs.push(dir)
  }
  return dirs
}

function exists(path: string): Promise<boolean> {
  return stat(path).then(() => true, () => false)
}

interface LongNoteGroup {
  dirName: string
  names: string[]
  targetId: string
}

async function longNoteGroups(
  zip: JSZip,
  mapping: Map<string, string>,
  failures: BackupRestoreFailure[],
): Promise<LongNoteGroup[]> {
  const dirs = new Map<string, string[]>()
  for (const name of Object.keys(zip.files)) {
    if (!name.startsWith(`${NOTES_PREFIX}/`)) continue
    const rest = name.slice(NOTES_PREFIX.length + 1)
    const [dir, ...tail] = rest.split('/')
    if (!dir || tail.length === 0 || zip.files[name].dir) continue
    const list = dirs.get(dir) ?? []
    list.push(rest)
    dirs.set(dir, list)
  }
  const groups: LongNoteGroup[] = []
  for (const [dirName, names] of dirs) {
    const entryName = `${NOTES_PREFIX}/${dirName}/.book.json`
    const metaEntry = zip.file(entryName)
    if (!metaEntry) continue
    const value = parseBackupText(await metaEntry.async('string'), entryName, 'longNotes', failures)
    if (value === undefined) continue
    const meta = noteMetaOf(value)
    if (!meta.bookId) continue
    const targetId = mapping.get(meta.bookId)
    if (!targetId) continue
    groups.push({ dirName, names, targetId })
  }
  return groups
}

async function freeNoteDir(root: string, dirName: string): Promise<string> {
  let outDir = join(root, dirName)
  let suffix = 2
  while (await exists(outDir)) {
    outDir = join(root, `${dirName}-${suffix}`)
    suffix += 1
  }
  return outDir
}

export async function remapLongNotes(
  zip: JSZip,
  libraryDir: string,
  mapping: Map<string, string>,
  targetById: Map<string, Book>,
  onEnqueue?: RestoreQueueHook,
  failures: BackupRestoreFailure[] = [],
): Promise<number> {
  const root = join(libraryDir, NOTES_DIR_NAME)
  // 与笔记存储共用同一所有权判定：空的或只含插件条目的 notes/ 可以接管并补写标记；
  // 含用户内容的无标记目录保持原样并跳过恢复，否则写标记会让用户的书从书库消失。
  try {
    await ensureNotesRootOwnership(root)
  } catch (error) {
    if (error instanceof NoteFileError && error.code === 'notes-dir-conflict') return 0
    throw error
  }
  const groups = await longNoteGroups(zip, mapping, failures)
  let count = 0
  for (const targetId of new Set(mapping.values())) {
    const key = `${root}::${targetId}`
    // 与长笔记存储共用按书队列键：恢复的删除与写入排在并发编辑之后。
    const pending = enqueueWrite(key, async () => {
      for (const dir of await targetNoteDirs(libraryDir, new Set([targetId]))) {
        await rm(dir, { recursive: true, force: true })
      }
      const target = targetById.get(targetId)
      for (const group of groups.filter(item => item.targetId === targetId)) {
        const outDir = await freeNoteDir(root, group.dirName)
        await mkdir(outDir, { recursive: true })
        for (const name of group.names) {
          const entry = zip.file(`${NOTES_PREFIX}/${name}`)
          if (!entry || entry.dir) continue
          const relativeName = name.slice(group.dirName.length + 1)
          const targetPath = join(outDir, relativeName)
          await mkdir(dirname(targetPath), { recursive: true })
          if (relativeName === '.book.json') {
            const value = JSON.parse(await entry.async('string'))
            await writeJson(targetPath, {
              ...value,
              bookId: targetId,
              ...(target ? { sourcePath: target.path } : {}),
            })
          } else if (relativeName.endsWith('.md')) {
            const text = await entry.async('string')
            await writeFile(targetPath, text.replace(/^bookId:.*$/m, `bookId: ${targetId}`), 'utf8')
          } else {
            await writeFile(targetPath, await entry.async('nodebuffer'))
          }
        }
        count += 1
      }
    })
    onEnqueue?.(key)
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
