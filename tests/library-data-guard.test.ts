import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDuplicateService } from '../src/host/modules/library/duplicate.ts'
import { scanLibrary } from '../src/host/modules/library/book.ts'
import { createNoteFileStore } from '../src/host/modules/notes/files/index.ts'
import { NOTES_MARKER } from '../src/host/lib/notes-paths.ts'
import { loadProgress } from '../src/host/modules/reading/progress-store.ts'
import { loadSessions } from '../src/host/modules/companion/session-store.ts'
import type { ReaderState } from '../src/shared/contracts/library.ts'
import { duplicateLibrary } from './support/api-helpers.ts'

async function tempRoot(t: any): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-data-guard-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  return root
}

test('marked_notes_dir_with_user_books_is_scanned', async t => {
  const root = await tempRoot(t)
  const library = join(root, 'books')
  const notes = join(library, 'notes')
  const owned = join(notes, '三体-abcdef12')
  await mkdir(owned, { recursive: true })
  await writeFile(join(library, 'kept.txt'), 'library book content', 'utf8')
  await writeFile(join(notes, 'user-book.md'), '# 用户的书\n\n用户正文。\n', 'utf8')
  await writeFile(join(notes, NOTES_MARKER), 'dsh-readpilot notes\n', 'utf8')
  await writeFile(
    join(owned, '.book.json'),
    `${JSON.stringify({ version: 1, bookId: 'abcdef1234567890', title: '三体' })}\n`,
    'utf8',
  )
  await writeFile(
    join(owned, 'book.md'),
    '---\nid: book\nkind: book\ntitle: "整书笔记"\nbookId: abcdef1234567890\ncreated: 1\nupdated: 1\n---\n\n插件笔记\n',
    'utf8',
  )

  const books = await scanLibrary(library)
  assert.deepEqual(
    books.map(book => book.title).sort(),
    ['kept', 'user-book'],
    '误写标记的用户笔记目录按普通目录扫描顶层书籍文件，插件自有子目录仍跳过',
  )
})

test('duplicate_delete_refused_when_note_meta_corrupt', async t => {
  const { library, api, copyPath, copy } = await duplicateLibrary(t)
  const notesRoot = join(library, 'notes')
  const bookDir = join(notesRoot, `三体-${copy.id.slice(0, 8)}`)
  const metaPath = join(bookDir, '.book.json')
  await mkdir(bookDir, { recursive: true })

  for (const broken of ['{"version":1,"bookId":', '{}', '{"bookId":123}']) {
    await writeFile(metaPath, broken, 'utf8')
    await assert.rejects(
      () => api.deleteDuplicate({ bookId: copy.id }),
      (error: any) => error.code === 'duplicate-has-data',
      `笔记归属文件损坏（${broken}）时不得删除副本`,
    )
    assert.ok((await stat(copyPath)).isFile(), '拒绝删除时保留副本文件')
    assert.equal(await readFile(metaPath, 'utf8'), broken, '损坏的归属文件不得被覆盖')
  }

  // 无法归属到该书的损坏目录同样按“有数据”处理，不允许为它放弃删除保护。
  await rm(bookDir, { recursive: true, force: true })
  const foreignDir = join(notesRoot, '别书-ffffffff')
  await mkdir(foreignDir, { recursive: true })
  await writeFile(join(foreignDir, '.book.json'), '{"version":1}', 'utf8')
  await assert.rejects(
    () => api.deleteDuplicate({ bookId: copy.id }),
    (error: any) => error.code === 'duplicate-has-data',
    '无法归属的损坏笔记目录仍按“有数据”处理',
  )
  assert.ok((await stat(copyPath)).isFile(), '拒绝删除时保留副本文件')
  assert.equal(await readFile(join(foreignDir, '.book.json'), 'utf8'), '{"version":1}', '损坏的归属文件不得被覆盖')
})

test('duplicate_delete_refused_when_note_file_unreadable', async t => {
  const { library, data, copyPath, copy } = await duplicateLibrary(t)
  const notesRoot = join(library, 'notes')
  const book = { id: copy.id, title: copy.title, path: copy.path }
  await createNoteFileStore(notesRoot).create(book, { title: '坏笔记', body: '# 内容' })
  const store = createNoteFileStore(notesRoot, {
    readText: async path => {
      if (path.endsWith('坏笔记.md')) throw Object.assign(new Error('busy'), { code: 'EBUSY' })
      return readFile(path, 'utf8')
    },
  })
  const remove = createDuplicateService({
    dataDir: data,
    books: () => scanLibrary(library),
    currentSettings: async () => ({ libraryDir: library, workspaceId: null, workspaceLanguage: 'zh' }),
    notes: async () => [],
    noteFiles: target => store.listProbe(target),
    progress: () => loadProgress(data),
    sessions: () => loadSessions(data),
    meta: async () => ({ tags: {}, status: {}, rating: {} }),
    invalidate: () => {},
    state: async () => ({}) as ReaderState,
  })

  await assert.rejects(
    () => remove({ bookId: copy.id }),
    (error: any) => error.code === 'duplicate-has-data',
    '单条笔记不可读时按“有数据”处理',
  )
  assert.ok((await stat(copyPath)).isFile(), '拒绝删除时保留副本文件')
})

test('rewritten_deleted_side_blocks_delete', async t => {
  const { api, copyPath, copy } = await duplicateLibrary(t)
  await writeFile(copyPath, 'rewritten deleted side', 'utf8')

  await assert.rejects(
    () => api.deleteDuplicate({ bookId: copy.id }),
    (error: any) => error.code === 'not-duplicate',
    '被删侧内容被外部改写时拒绝删除',
  )
  assert.ok((await stat(copyPath)).isFile(), '拒绝删除时保留被删侧文件')
  assert.equal(await readFile(copyPath, 'utf8'), 'rewritten deleted side')
})

test('corrupt_sessions_blocks_duplicate_delete', async t => {
  const { data, api, copyPath, copy } = await duplicateLibrary(t)
  await writeFile(join(data, 'sessions.json'), '{"book-1":{"sessionId":', 'utf8')

  await assert.rejects(
    () => api.deleteDuplicate({ bookId: copy.id }),
    (error: any) => error.code === 'duplicate-has-data',
    '会话映射损坏时按“有数据”处理',
  )
  assert.ok((await stat(copyPath)).isFile(), '拒绝删除时保留副本文件')
})

test('corrupt_companion_settings_blocks_duplicate_delete', async t => {
  const { data, api, copyPath, copy } = await duplicateLibrary(t)
  await writeFile(join(data, 'companion.json'), '{"notes":', 'utf8')

  await assert.rejects(
    () => api.deleteDuplicate({ bookId: copy.id }),
    (error: any) => error.code === 'duplicate-has-data',
    '伴读设置损坏时按“有数据”处理',
  )
  assert.ok((await stat(copyPath)).isFile(), '拒绝删除时保留副本文件')
})
