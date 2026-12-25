import type JSZip from 'jszip'
import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { BackupRestoreFailure } from '../../../shared/contracts/backup.ts'
import type { Book } from '../library/book.ts'
import { NOTES_DIR_NAME } from '../../lib/notes-paths.ts'
import { readJson, writeJson } from '../../lib/fs-json.ts'
import { enqueueWrite } from '../../lib/write-queue.ts'
import {
  BOOK_ID_PATTERN, NoteFileError, assertContainedRealPath, assertNotesRootContained, ensureNotesRootOwnership,
} from '../notes/files/paths.ts'
import { NOTES_PREFIX, isObject, parseBackupText } from './manifest.ts'
import type { RestoreQueueHook } from './notes.ts'

/** 与长笔记存储共用同一 bookId 格式：格式非法的归属既不能匹配书，也不能当成普通未匹配条目跳过。 */
function bookIdOf(value: unknown): string | undefined {
  if (!isObject(value) || typeof value.bookId !== 'string' || !BOOK_ID_PATTERN.test(value.bookId)) return undefined
  return value.bookId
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
    const bookId = bookIdOf(await readJson<unknown>(join(dir, '.book.json'), {}))
    if (bookId && bookIds.has(bookId)) dirs.push(dir)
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
): Promise<{ groups: LongNoteGroup[]; corrupt: number }> {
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
  let corrupt = 0
  for (const [dirName, names] of dirs) {
    const entryName = `${NOTES_PREFIX}/${dirName}/.book.json`
    const metaEntry = zip.file(entryName)
    // 缺归属文件时无法判断该组属于哪本书：按损坏处理并计入损坏组，恢复整项跳过，绝不进入目标清理。
    if (!metaEntry) {
      failures.push({ entry: entryName, scope: 'longNotes', code: 'data-corrupt' })
      corrupt += 1
      continue
    }
    const value = parseBackupText(await metaEntry.async('string'), entryName, 'longNotes', failures)
    if (value === undefined) {
      corrupt += 1
      continue
    }
    const bookId = bookIdOf(value)
    // 合法 JSON 但缺 bookId 或格式非法时无法归属，同样算结构损坏：报告并保守处理，避免误删目标笔记。
    if (!bookId) {
      failures.push({ entry: entryName, scope: 'longNotes', code: 'data-corrupt' })
      corrupt += 1
      continue
    }
    const targetId = mapping.get(bookId)
    if (!targetId) continue
    groups.push({ dirName, names, targetId })
  }
  return { groups, corrupt }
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
  await assertNotesRootContained(libraryDir, root)
  const { groups, corrupt } = await longNoteGroups(zip, mapping, failures)
  // 有无法归属或结构损坏的组时无法完整替换：整项跳过长笔记恢复，既不删目标现有目录也不写入幸存组，
  // 否则同一本书会留下两个 bookId 相同的目录，笔记只可见其中一部分。失败项已记入 failures。
  if (corrupt > 0) return 0
  let count = 0
  for (const targetId of new Set(mapping.values())) {
    const key = `${root}::${targetId}`
    // 与长笔记存储共用按书队列键：恢复的删除与写入排在并发编辑之后。
    const pending = enqueueWrite(key, async () => {
      await assertNotesRootContained(libraryDir, root)
      for (const dir of await targetNoteDirs(libraryDir, new Set([targetId]))) {
        await assertNotesRootContained(libraryDir, root)
        await assertContainedRealPath(root, dir)
        await rm(dir, { recursive: true, force: true })
      }
      const target = targetById.get(targetId)
      for (const group of groups.filter(item => item.targetId === targetId)) {
        await assertNotesRootContained(libraryDir, root)
        const outDir = await freeNoteDir(root, group.dirName)
        await mkdir(outDir, { recursive: true })
        await assertContainedRealPath(root, outDir)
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
