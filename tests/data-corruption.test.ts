import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadSessions } from '../src/host/modules/companion/session-store.ts'
import { createNotesStore } from '../src/host/modules/notes/store.ts'
import { BOOK_META_FILE, findBookDir } from '../src/host/modules/notes/files/paths.ts'
import { NOTES_MARKER, createNoteFileStore } from '../src/host/modules/notes/files/index.ts'
import { createPromptPresetStore } from '../src/host/modules/prompts/store.ts'
import { scanLibrary } from '../src/host/modules/library/book.ts'
import { createReadingProgress } from '../src/host/modules/reading/progress.ts'

async function makeDataDir(t: any) {
  const dataDir = await mkdtemp(join(tmpdir(), 'dsh-readpilot-corrupt-'))
  t.after(() => rm(dataDir, { recursive: true, force: true }))
  return dataDir
}

test('notes_corrupt_file_fails_add_and_leaves_bytes_untouched', async t => {
  const dataDir = await makeDataDir(t)
  await mkdir(join(dataDir, 'notes'), { recursive: true })
  const path = join(dataDir, 'notes', 'book-1.json')
  const broken = '[{"id":"note-1","bookId":"book-1"}'
  await writeFile(path, broken, 'utf8')

  const store = createNotesStore(dataDir)
  await assert.rejects(store.add('book-1', {
    chapterId: 'c001',
    blockIndex: 0,
    offset: 0,
    quote: '引用',
    note: '批注',
  }), /JSON 文件损坏/)
  assert.equal(await readFile(path, 'utf8'), broken, '损坏的批注文件不得被覆盖')
})

test('prompts_corrupt_presets_file_fails_without_resetting', async t => {
  const dataDir = await makeDataDir(t)
  const path = join(dataDir, 'presets.json')
  const broken = '{"version":5,"overrides":'
  await writeFile(path, broken, 'utf8')

  const store = createPromptPresetStore(dataDir)
  await assert.rejects(store.list('zh'), /JSON 文件损坏/)
  await assert.rejects(store.save({ title: '新预设', template: '模板' }), /JSON 文件损坏/)
  assert.equal(await readFile(path, 'utf8'), broken, '损坏的预设文件不得被覆盖')
})

test('companion_corrupt_sessions_file_fails_without_resetting', async t => {
  const dataDir = await makeDataDir(t)
  const path = join(dataDir, 'sessions.json')
  const broken = '{"book-1":{"sessionId":'
  await writeFile(path, broken, 'utf8')

  await assert.rejects(loadSessions(dataDir), /JSON 文件损坏/)
  assert.equal(await readFile(path, 'utf8'), broken, '损坏的会话文件不得被覆盖')
})

test('note_files_corrupt_book_meta_is_isolated_and_kept', async t => {
  const dataDir = await makeDataDir(t)
  const root = join(dataDir, 'notes')
  const goodDir = join(root, 'good-book')
  const badDir = join(root, 'bad-book')
  await mkdir(goodDir, { recursive: true })
  await mkdir(badDir, { recursive: true })
  await writeFile(join(goodDir, BOOK_META_FILE), JSON.stringify({ version: 1, bookId: 'book-1', title: '好书' }), 'utf8')
  await writeFile(
    join(goodDir, 'book.md'),
    '---\nid: book\nkind: book\ntitle: "整书笔记"\nbookId: book-1\ncreated: 1\nupdated: 1\n---\n\n正文\n',
    'utf8',
  )
  const broken = '{"version":1,"bookId":'
  await writeFile(join(badDir, BOOK_META_FILE), broken, 'utf8')

  const store = createNoteFileStore(root)
  assert.deepEqual((await store.list({ id: 'book-1', title: '好书' })).map(note => note.id), ['book'])
  assert.deepEqual(await store.list({ id: 'book-2', title: '坏书' }), [], '损坏目录只影响自己，其他书不受阻塞')
  assert.equal(await findBookDir(root, 'book-1'), goodDir)
  assert.equal(await findBookDir(root, 'book-2'), null)
  assert.equal(await readFile(join(badDir, BOOK_META_FILE), 'utf8'), broken, '损坏的归属文件不得被覆盖')
})

test('notes_dir_with_user_files_is_not_taken_over', async t => {
  const root = await makeDataDir(t)
  const notesRoot = join(root, 'notes')
  await mkdir(notesRoot, { recursive: true })
  await writeFile(join(notesRoot, 'user-book.md'), '# 用户的书\n\n用户正文。\n', 'utf8')

  const store = createNoteFileStore(notesRoot)
  await assert.rejects(
    () => store.create({ id: 'book-1', title: '书' }, { kind: 'book', title: '整书笔记', body: '正文' }),
    (error: any) => error?.code === 'notes-dir-conflict',
  )
  await assert.rejects(stat(join(notesRoot, NOTES_MARKER)), (error: any) => error?.code === 'ENOENT')
  const books = await scanLibrary(root)
  assert.ok(books.some(book => book.title === 'user-book'), '用户目录里的书仍在扫描结果中')
})

test('progress_corrupt_file_rejects_save_and_keeps_bytes', async t => {
  const dataDir = await makeDataDir(t)
  const path = join(dataDir, 'progress.json')
  const broken = '{"book-1":{"chapterId":'
  await writeFile(path, broken, 'utf8')
  const save = createReadingProgress({ dataDir, resolveBook: async bookId => ({ id: String(bookId) } as any) })

  await assert.rejects(save({ bookId: 'book-1', chapterId: 'c001', percent: 10 }), /JSON 文件损坏/)
  assert.equal(await readFile(path, 'utf8'), broken, '损坏的进度文件不得被覆盖')
})
