import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rename, rm, stat, symlink, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createReaderApi } from '../src/host/app.ts'
import { contentKeyFor } from '../src/host/modules/library/book.ts'
import {
  emptyLibraryIndex,
  loadLibraryIndex,
  reconcileBooks,
  saveLibraryIndex,
  type LibraryRecord,
} from '../src/host/modules/library/index-store.ts'
import { createLibraryScan } from '../src/host/modules/library/scan.ts'
import type { Settings } from '../src/shared/contracts/library.ts'
import { duplicateLibrary, duplicateServiceWithNoteFiles, fakeContext } from './support/api-helpers.ts'

const CONTENT = 'same content for library record identity'

function settingsFor(libraryDir: string | null): () => Promise<Settings> {
  return async () => ({ libraryDir, workspaceId: null, workspaceLanguage: 'zh' })
}

async function libraryFixture(t: any) {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-record-identity-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const library = join(root, 'books')
  const dataDir = join(root, 'data')
  await mkdir(library, { recursive: true })
  return { root, library, dataDir }
}

function record(id: string, contentKey: string, path: string, mtimeMs: number, duplicateOf?: string): LibraryRecord {
  return {
    bookId: id,
    contentKey,
    path,
    title: id,
    format: 'txt',
    size: CONTENT.length,
    mtimeMs,
    ...(duplicateOf ? { duplicateOf } : {}),
  }
}

function book(id: string, contentKey: string, path: string, mtimeMs: number) {
  return {
    id,
    title: id,
    path,
    format: 'txt' as const,
    supported: true,
    size: CONTENT.length,
    mtimeMs,
    contentKey,
  }
}

test('revived_copy_keeps_original_primary_role', () => {
  const index = emptyLibraryIndex()
  const tombstone = record('copy', 'key', '/books/copy.txt', 3)
  tombstone.vanished = true
  tombstone.wasDuplicateOf = 'primary'
  index.records.copy = tombstone
  index.records.primary = record('primary', 'key', '/books/primary.txt', 1)

  const revived = reconcileBooks([book('copy', 'key', '/books/copy.txt', 3)], index)
  assert.equal(revived[0].id, 'copy')
  assert.equal(revived[0].duplicateOf, 'primary', '复活记录继承原副本身份')
  assert.equal(index.records.copy.wasDuplicateOf, undefined, '复活后清除 tombstone 身份')
  assert.equal(index.records.primary.duplicateOf, undefined, '未扫描的原主保持 canonical')
})

test('revived_copy_tombstone_keeps_duplicate_role', async t => {
  const { library, dataDir } = await libraryFixture(t)
  const primaryDir = join(library, 'a', 'b', 'c', 'd')
  await mkdir(primaryDir, { recursive: true })
  const primaryPath = join(primaryDir, 'primary.txt')
  const copyPath = join(library, 'copy.txt')
  await Promise.all([writeFile(primaryPath, CONTENT), writeFile(copyPath, CONTENT)])
  const key = await contentKeyFor(copyPath, Buffer.byteLength(CONTENT), 'txt')
  const index = emptyLibraryIndex()
  index.records.primary = record('primary', key, primaryPath, 2)
  index.records.copy = record('copy', key, copyPath, 1, 'primary')
  await saveLibraryIndex(dataDir, index)
  const scan = createLibraryScan({ dataDir, currentSettings: settingsFor(library) })
  t.after(() => scan.dispose())
  const initial = await scan.books()
  assert.deepEqual(initial.map(item => item.id), ['copy'], '超深目录的主记录本轮不在扫描结果中')
  assert.equal(initial[0].duplicateOf, 'primary')

  await rm(copyPath)
  scan.invalidate()
  assert.deepEqual(await scan.books(), [])
  const vanished = await loadLibraryIndex(dataDir)
  assert.equal(vanished.records.copy.vanished, true)
  assert.equal(vanished.records.copy.wasDuplicateOf, 'primary', 'tombstone 保留原副本身份')

  await writeFile(copyPath, CONTENT)
  scan.invalidate()
  const revived = await scan.books()
  assert.deepEqual(revived.map(item => item.id), ['copy'])
  assert.equal(revived[0].duplicateOf, 'primary', '主记录未进入本轮扫描时复活记录仍是副本')
  const saved = await loadLibraryIndex(dataDir)
  assert.equal(saved.records.copy.duplicateOf, 'primary')
  assert.equal(saved.records.primary.duplicateOf, undefined)
})

test('revived_primary_tombstone_keeps_promoted_copy_as_primary', () => {
  const index = emptyLibraryIndex()
  const tombstone = record('primary', 'key', '/books/primary.txt', 1)
  tombstone.vanished = true
  index.records.primary = tombstone
  index.records.copy = record('copy', 'key', '/books/copy.txt', 2)

  const first = reconcileBooks([book('primary', 'key', '/books/primary.txt', 10)], index)
  assert.equal(first[0].duplicateOf, 'copy', '提升副本未扫描时原主复活仍挂靠它')
  assert.equal(index.records.copy.duplicateOf, undefined)

  const second = reconcileBooks([
    book('primary', 'key', '/books/primary.txt', 10),
    book('copy', 'key', '/books/copy.txt', 2),
  ], index)
  assert.equal(second.find(item => item.id === 'copy')!.duplicateOf, undefined, '下一轮 mtime 更换不翻转')
  assert.equal(second.find(item => item.id === 'primary')!.duplicateOf, 'copy')
})

test('cross_root_tombstone_does_not_attach_to_other_root', () => {
  const index = emptyLibraryIndex()
  index.records.a = record('a', 'key', '/books/a.txt', 2)
  index.records.b = record('b', 'key', '/other/b.txt', 1)

  reconcileBooks([book('b', 'key', '/other/b.txt', 1)], index, undefined, {
    root: '/other',
    missingBookIds: new Set(['a']),
  })
  assert.equal(index.records.a.vanished, true)
  assert.equal(index.records.a.wasDuplicateOf, undefined, '扫描 B 根时 A 的 tombstone 不得挂靠 B')

  const revived = reconcileBooks([book('a', 'key', '/books/a.txt', 3)], index, undefined, { root: '/books' })
  assert.equal(revived[0].id, 'a')
  assert.equal(revived[0].duplicateOf, undefined, 'A 根恢复后不挂靠 B 根记录')
  assert.equal(index.records.b.duplicateOf, undefined)
})

test('vanished_primary_hands_role_to_promoted_copy', async t => {
  const { library, dataDir } = await libraryFixture(t)
  const primaryPath = join(library, 'primary.txt')
  const copyPath = join(library, 'copy.txt')
  await Promise.all([writeFile(primaryPath, CONTENT), writeFile(copyPath, CONTENT)])
  await utimes(copyPath, new Date(1), new Date(1))
  await utimes(primaryPath, new Date(2), new Date(2))
  const scan = createLibraryScan({ dataDir, currentSettings: settingsFor(library) })
  t.after(() => scan.dispose())
  const initial = await scan.books()
  const primary = initial.find(item => !item.duplicateOf)!
  const copy = initial.find(item => item.duplicateOf)!
  assert.equal(copy.duplicateOf, primary.id)

  await rm(primaryPath)
  scan.invalidate()
  assert.deepEqual((await scan.books()).map(item => item.id), [copy.id])
  const afterGone = await loadLibraryIndex(dataDir)
  assert.equal(afterGone.records[primary.id].vanished, true)
  assert.equal(afterGone.records[primary.id].wasDuplicateOf, copy.id, '原主 tombstone 记录接替副本')

  await writeFile(primaryPath, CONTENT)
  await utimes(primaryPath, new Date(9), new Date(9))
  scan.invalidate()
  const revived = await scan.books()
  const restored = revived.find(item => item.path === primaryPath)!
  assert.equal(restored.id, primary.id)
  assert.equal(restored.duplicateOf, copy.id, '复活原主挂靠提升副本')
  assert.equal(revived.find(item => item.id === copy.id)!.duplicateOf, undefined)
})

test('windows_case_only_rename_keeps_book_id', { skip: process.platform !== 'win32' }, async t => {
  const { library, dataDir } = await libraryFixture(t)
  const lowerPath = join(library, 'book.txt')
  const upperPath = join(library, 'Book.txt')
  await writeFile(lowerPath, CONTENT)
  const api = createReaderApi({ ctx: fakeContext() as any, dataDir })
  t.after(() => api.dispose())
  const bookId = (await api.configureLibrary({ path: library })).books[0].id
  await api.setBookTags({ bookId, tags: ['大小写'] })

  await rename(lowerPath, upperPath)
  await writeFile(upperPath, 'content changed after case rename')
  const state = await api.rescan()
  assert.deepEqual(state.books.map(item => [item.id, item.path]), [[bookId, upperPath]], '仅大小写改名只有一条记录且 id 不变')
  assert.deepEqual(state.tags[bookId], ['大小写'], '原 id 的标签保持')
})

test('cross_root_content_does_not_reuse_book_id', async t => {
  const { root, library, dataDir } = await libraryFixture(t)
  const otherDir = join(root, 'other-books')
  await mkdir(otherDir, { recursive: true })
  const aPath = join(library, 'a.txt')
  const bPath = join(otherDir, 'b.txt')
  await Promise.all([writeFile(aPath, CONTENT), writeFile(bPath, CONTENT)])
  let currentDir = library
  const scan = createLibraryScan({
    dataDir,
    currentSettings: async () => ({ libraryDir: currentDir, workspaceId: null, workspaceLanguage: 'zh' }),
  })
  t.after(() => scan.dispose())
  const aId = (await scan.books())[0].id

  currentDir = otherDir
  scan.invalidate()
  const atB = await scan.books()
  assert.deepEqual(atB.map(item => item.path), [bPath], '切到根 B 只返回 B 的书')
  const bId = atB[0].id
  assert.notEqual(bId, aId, '同内容跨根不复用另一书库的 id')
  const afterB = await loadLibraryIndex(dataDir)
  assert.equal(afterB.records[aId].path, aPath, 'A 的记录未被改写到 B')
  assert.equal(afterB.records[aId].vanished, undefined)
  assert.equal(afterB.records[bId].path, bPath)

  await rm(aPath)
  scan.invalidate()
  assert.deepEqual((await scan.books()).map(item => item.id), [bId])
  assert.equal((await loadLibraryIndex(dataDir)).records[aId].vanished, true, '离开 A 后确认消失的记录转 tombstone')

  await writeFile(aPath, CONTENT)
  await rm(bPath)
  currentDir = library
  scan.invalidate()
  const backAtA = await scan.books()
  assert.deepEqual(backAtA.map(item => [item.id, item.path]), [[aId, aPath]], '切回 A 恢复原 id')
  const final = await loadLibraryIndex(dataDir)
  assert.equal(final.records[bId].vanished, true, 'B 的记录转 tombstone')
  assert.equal(final.records[aId].vanished, undefined)
})

test('duplicate_delete_refuses_when_sibling_file_is_gone', async t => {
  const { library, dataDir } = await libraryFixture(t)
  const primaryPath = join(library, 'primary.txt')
  const copyPath = join(library, 'copy.txt')
  await Promise.all([writeFile(primaryPath, CONTENT), writeFile(copyPath, CONTENT)])
  await utimes(copyPath, new Date(1), new Date(1))
  await utimes(primaryPath, new Date(2), new Date(2))
  const api = createReaderApi({ ctx: fakeContext() as any, dataDir })
  t.after(() => api.dispose())
  const seeded = await api.configureLibrary({ path: library })
  const primary = seeded.books.find(item => !item.duplicateOf)!
  const copy = seeded.books.find(item => item.duplicateOf)!
  assert.equal(copy.duplicateOf, primary.id)

  // 副本文件被外部删除，但 30 秒扫描缓存仍把两条记录算作同内容组。
  await rm(copyPath)
  await assert.rejects(
    () => api.deleteDuplicate({ bookId: primary.id }),
    (error: any) => error.code === 'not-duplicate',
  )
  assert.ok((await stat(primaryPath)).isFile(), '拒绝删除时保留仅存的物理副本')
  const index = await loadLibraryIndex(dataDir)
  assert.deepEqual(Object.keys(index.records).sort(), [copy.id, primary.id].sort(), '拒绝删除时索引记录不变')
})

interface ExtraBookData {
  name: string
  write(dataDir: string, bookId: string): Promise<void>
  clear(dataDir: string, bookId: string): Promise<void>
}

const EXTRA_BOOK_DATA: ExtraBookData[] = [
  {
    name: '记忆卡',
    write: async (dataDir, bookId) => {
      await mkdir(join(dataDir, 'memory'), { recursive: true })
      await writeFile(join(dataDir, 'memory', `${bookId}.md`), '记忆卡内容', 'utf8')
    },
    clear: (dataDir, bookId) => rm(join(dataDir, 'memory', `${bookId}.md`), { force: true }),
  },
  {
    name: '角色卡',
    write: async (dataDir, bookId) => {
      await mkdir(join(dataDir, 'roles'), { recursive: true })
      await writeFile(join(dataDir, 'roles', `${bookId}.md`), '角色卡内容', 'utf8')
    },
    clear: (dataDir, bookId) => rm(join(dataDir, 'roles', `${bookId}.md`), { force: true }),
  },
  {
    name: '笔记草稿',
    write: async (dataDir, bookId) => {
      const dir = join(dataDir, 'drafts', bookId)
      await mkdir(dir, { recursive: true })
      const draft = { id: 'draft-1', bookId, action: 'create', title: '草稿', body: '内容\n', createdAt: 1 }
      await writeFile(join(dir, 'draft-1.json'), `${JSON.stringify(draft)}\n`, 'utf8')
    },
    clear: (dataDir, bookId) => rm(join(dataDir, 'drafts', bookId), { recursive: true, force: true }),
  },
  {
    name: '伴读设置',
    write: async (dataDir, bookId) => {
      await writeFile(join(dataDir, 'companion.json'), `${JSON.stringify({ notes: { [bookId]: true } })}\n`, 'utf8')
    },
    clear: dataDir => rm(join(dataDir, 'companion.json'), { force: true }),
  },
]

test('duplicate_with_per_book_data_cannot_delete', async t => {
  const { library, dataDir } = await libraryFixture(t)
  const primaryPath = join(library, 'primary.txt')
  const copyPath = join(library, 'copy.txt')
  await Promise.all([writeFile(primaryPath, CONTENT), writeFile(copyPath, CONTENT)])
  await utimes(copyPath, new Date(1), new Date(1))
  await utimes(primaryPath, new Date(2), new Date(2))
  const api = createReaderApi({ ctx: fakeContext() as any, dataDir })
  t.after(() => api.dispose())
  const seeded = await api.configureLibrary({ path: library })
  const primary = seeded.books.find(item => !item.duplicateOf)!
  const copy = seeded.books.find(item => item.duplicateOf)!

  for (const data of EXTRA_BOOK_DATA) {
    await data.write(dataDir, copy.id)
    await assert.rejects(
      () => api.deleteDuplicate({ bookId: copy.id }),
      (error: any) => error.code === 'duplicate-has-data',
      `${data.name}存在时不得删除副本`,
    )
    assert.ok((await stat(copyPath)).isFile(), `${data.name}存在时副本文件保留`)
    await data.clear(dataDir, copy.id)
  }

  const deleted = await api.deleteDuplicate({ bookId: copy.id })
  assert.deepEqual(deleted.books.map(item => item.id), [primary.id], '没有额外按书数据时副本仍可删除')
})

test('card_history_blocks_delete', async t => {
  const { data, api, copyPath, copy } = await duplicateLibrary(t)
  for (const kind of ['memory', 'roles']) {
    await mkdir(join(data, kind, '.history', copy.id), { recursive: true })
    await writeFile(join(data, kind, '.history', copy.id, '1-aabbcc.md'), '历史快照', 'utf8')
    await assert.rejects(() => api.deleteDuplicate({ bookId: copy.id }), (error: any) => error.code === 'duplicate-has-data')
    await rm(join(data, kind), { recursive: true, force: true })
  }
  assert.ok((await stat(copyPath)).isFile(), '只有卡片历史时副本文件保留')
})

test('long_note_failure_blocks_delete', async t => {
  const { library, data, copyPath, copy } = await duplicateLibrary(t)
  const remove = duplicateServiceWithNoteFiles(data, library, async () => { throw new Error('note store broken') })
  await assert.rejects(() => remove({ bookId: copy.id }), (error: any) => error.code === 'duplicate-has-data')
  assert.ok((await stat(copyPath)).isFile(), '长笔记读取失败时不得删除副本')
})

test('rewritten_copy_blocks_delete', async t => {
  const { api, copyPath, primaryPath, primaryId } = await duplicateLibrary(t)
  await writeFile(copyPath, 'rewritten behind the scan cache')
  await assert.rejects(() => api.deleteDuplicate({ bookId: primaryId }), (error: any) => error.code === 'not-duplicate')
  assert.ok((await stat(primaryPath)).isFile(), '扫描缓存内副本被外部改写时拒绝删除主记录')
})

test('symlink_copy_blocks_delete', async t => {
  const { api, copyPath, primaryPath, primaryId } = await duplicateLibrary(t)
  await rm(copyPath)
  try {
    await symlink(primaryPath, copyPath, 'file')
  } catch {
    t.skip('当前环境无法创建符号链接')
    return
  }
  await assert.rejects(() => api.deleteDuplicate({ bookId: primaryId }), (error: any) => error.code === 'not-duplicate')
  assert.ok((await stat(primaryPath)).isFile(), '符号链接不得让唯一物理副本被删除')
})

test('rescan_keeps_semantic_index_of_unscanned_active_book', async t => {
  const { library, dataDir } = await libraryFixture(t)
  const shallowPath = join(library, 'shallow.txt')
  const deepDir = join(library, 'a', 'b', 'c', 'd')
  const deepPath = join(deepDir, 'deep.txt')
  const deepContent = 'deep book content outside the scan depth'
  await mkdir(deepDir, { recursive: true })
  await Promise.all([writeFile(shallowPath, CONTENT), writeFile(deepPath, deepContent)])
  const deepKey = await contentKeyFor(deepPath, Buffer.byteLength(deepContent), 'txt')
  const index = emptyLibraryIndex()
  index.records.deep = record('deep', deepKey, deepPath, 1)
  await saveLibraryIndex(dataDir, index)
  const embeddings = join(dataDir, 'embeddings')
  await mkdir(embeddings, { recursive: true })
  const deepIndex = join(embeddings, 'deep.json')
  const staleIndex = join(embeddings, 'gone.json')
  await Promise.all([writeFile(deepIndex, '{}'), writeFile(staleIndex, '{}')])

  const api = createReaderApi({ ctx: fakeContext() as any, dataDir })
  t.after(() => api.dispose())
  const state = await api.configureLibrary({ path: library })
  assert.deepEqual(state.books.map(item => item.path), [shallowPath], '深度限制使本轮扫描只返回浅层书')
  assert.equal(state.books[0].id !== 'deep', true, '未扫到的深层记录不被同名书复用')
  assert.equal(existsSync(deepIndex), true, '扫描未覆盖的活跃记录语义索引保留')
  assert.equal(existsSync(staleIndex), false, '不在索引中的语义索引仍然被清理')

  await api.rescan()
  assert.equal(existsSync(deepIndex), true, 'rescan 后未扫到的活跃记录语义索引仍保留')
  assert.equal((await loadLibraryIndex(dataDir)).records.deep.vanished, undefined)
})
