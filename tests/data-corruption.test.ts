import test from 'node:test'
import assert from 'node:assert/strict'
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import JSZip from 'jszip'
import { createReaderApi } from '../src/host/app.ts'
import { fakeContext } from './support/api-helpers.ts'
import { loadSessions } from '../src/host/modules/companion/session-store.ts'
import { createNotesStore } from '../src/host/modules/notes/store.ts'
import { BOOK_META_FILE } from '../src/host/modules/notes/files/paths.ts'
import { findBookDir } from '../src/host/modules/notes/files/dirs.ts'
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
  const badDir = join(root, '坏书-book-2')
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
  const badBook = { id: 'book-2', title: '坏书' }
  await assert.rejects(
    () => store.list(badBook),
    (error: any) => error?.code === 'data-corrupt',
    '归属文件损坏时按该书的目录报错，而不是当成没有笔记',
  )
  await assert.rejects(
    () => store.create(badBook, { kind: 'book', title: '整书笔记', body: '正文' }),
    (error: any) => error?.code === 'data-corrupt',
    '归属不明时不得新建第二个目录',
  )
  const entries = await readdir(root)
  assert.deepEqual(entries.filter(name => name !== NOTES_MARKER).sort(), ['good-book', '坏书-book-2'], '同一本书只保留一个笔记目录')
  assert.deepEqual(await findBookDir(root, 'book-1'), { dir: goodDir, uncertain: false, damaged: true }, '无法归属的损坏目录让完整性降级')
  assert.deepEqual(await findBookDir(root, 'book-2'), { dir: null, uncertain: true, damaged: false }, '目录名符合命名约定时按可能属于该书处理')
  assert.equal(await readFile(join(badDir, BOOK_META_FILE), 'utf8'), broken, '损坏的归属文件不得被覆盖')
})

test('note_files_book_meta_without_book_id_is_corrupt_and_keeps_single_dir', async t => {
  const dataDir = await makeDataDir(t)
  const root = join(dataDir, 'notes')
  const store = createNoteFileStore(root)
  const book = { id: 'abcdef1234567890', title: '三体' }
  const bookDir = join(root, `三体-${book.id.slice(0, 8)}`)
  await mkdir(bookDir, { recursive: true })

  for (const broken of ['{}', '{"bookId":123}', 'null', '[]']) {
    await writeFile(join(bookDir, BOOK_META_FILE), broken, 'utf8')
    for (const operation of [
      () => store.list(book),
      () => store.create(book, { kind: 'book', title: '整书笔记', body: '正文' }),
    ]) {
      await assert.rejects(
        operation,
        (error: any) => error?.code === 'data-corrupt',
        `归属文件结构损坏（${broken}）时不得当成没有笔记`,
      )
    }
    assert.equal(await readFile(join(bookDir, BOOK_META_FILE), 'utf8'), broken, '结构损坏的归属文件不得被覆盖')
  }
  assert.deepEqual(
    (await readdir(root)).filter(name => name !== NOTES_MARKER),
    [`三体-${book.id.slice(0, 8)}`],
    '结构损坏时不得新建第二个笔记目录',
  )
})

test('corrupt_foreign_book_meta_does_not_block_other_books', async t => {
  const dataDir = await makeDataDir(t)
  const root = join(dataDir, 'notes')
  const foreignDir = join(root, '别书-ffffffff')
  const foreignMeta = join(foreignDir, BOOK_META_FILE)
  await mkdir(foreignDir, { recursive: true })
  const book = { id: 'abcdef1234567890', title: '三体' }
  const bookDir = join(root, `三体-${book.id.slice(0, 8)}`)

  for (const broken of ['{"version":1,"bookId":', '{}']) {
    await writeFile(foreignMeta, broken, 'utf8')
    const store = createNoteFileStore(root)
    assert.deepEqual(await store.list(book), [], '无法归属的损坏目录不得让无关书列表失败')
    assert.deepEqual(await store.listProbe(book), { records: [], certain: false }, '无法归属的损坏目录仍让完整性降级')
    assert.deepEqual(await findBookDir(root, book.id), { dir: null, uncertain: false, damaged: true })
    const created = await store.create(book, { title: '无关书笔记', body: '正文' })
    assert.equal(created.note.title, '无关书笔记')
    assert.ok((await readdir(root)).includes(`三体-${book.id.slice(0, 8)}`), '无关书仍能新建自己的笔记目录')
    assert.equal(await readFile(foreignMeta, 'utf8'), broken, '无法归属的损坏归属文件不得被覆盖')
    await rm(bookDir, { recursive: true, force: true })
  }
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

async function makeBackupRoot(t: any) {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-backup-corrupt-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const [sourceLibrary, sourceData, targetLibrary, targetData] = ['source-books', 'source-data', 'target-books', 'target-data'].map(name => join(root, name))
  await Promise.all([mkdir(sourceLibrary, { recursive: true }), mkdir(targetLibrary, { recursive: true })])
  await writeFile(join(sourceLibrary, 'demo.txt'), '第一章 开始\n\n迁移测试内容。', 'utf8')
  await writeFile(join(sourceLibrary, 'extra.txt'), '第一章 另一本\n\n另一本书的内容。', 'utf8')
  return { root, sourceLibrary, sourceData, targetLibrary, targetData }
}

/** 把备份里第一条匹配的条目替换成给定文本，返回被改动的条目名。 */
async function replaceEntry(archive: string, output: string, match: (name: string, text: string) => boolean, text: string): Promise<string> {
  const zip = await JSZip.loadAsync(await readFile(archive))
  let hit = ''
  for (const name of Object.keys(zip.files)) {
    const entry = zip.files[name]
    if (entry.dir) continue
    if (match(name, await entry.async('string'))) { hit = name; break }
  }
  if (!hit) throw new Error('测试没有找到要替换的条目')
  zip.file(hit, text)
  await writeFile(output, await zip.generateAsync({ type: 'nodebuffer' }))
  return hit
}

/** 把备份里第一条匹配的条目改成损坏 JSON，返回被损坏的条目名。 */
function corruptEntry(archive: string, output: string, match: (name: string, text: string) => boolean): Promise<string> {
  return replaceEntry(archive, output, match, '{"broken":')
}

async function prepareBackup(t: any) {
  const dirs = await makeBackupRoot(t)
  const source = createReaderApi({ ctx: fakeContext() as any, dataDir: dirs.sourceData })
  const books = (await source.configureLibrary({ path: dirs.sourceLibrary })).books
  const demo = books.find(book => book.title === 'demo')!
  for (const file of ['demo.txt', 'extra.txt']) {
    await copyFile(join(dirs.sourceLibrary, file), join(dirs.targetLibrary, file))
  }
  return { ...dirs, source, books, demo }
}

test('backup_restore_skips_corrupt_short_notes_and_reports_failure', async t => {
  const { root, source, books, demo, targetLibrary, targetData } = await prepareBackup(t)
  for (const book of books) {
    await source.handleRpc('notes', {
      action: 'add',
      bookId: book.id,
      chapterId: 'c001',
      blockIndex: 0,
      offset: 0,
      quote: '第一章',
      note: `${book.title} 的批注`,
    })
  }
  const backup = await source.backupExport()
  const entry = await corruptEntry(backup.path, join(root, 'corrupt-notes.zip'), name => name === `data/notes/${demo.id}.json`)
  const target = createReaderApi({ ctx: fakeContext() as any, dataDir: targetData })
  const restored = await target.backupRestore({ archivePath: join(root, 'corrupt-notes.zip'), libraryPath: targetLibrary })

  assert.equal(restored.matched, 2)
  assert.equal(restored.notes, 1, '损坏的批注条目被跳过，其他书的批注照常恢复')
  assert.deepEqual(restored.failed, [{ entry, scope: 'notes', code: 'data-corrupt' }])
  const state = await target.state()
  const notesOf = async (title: string) => (await target.handleRpc('notes', {
    action: 'list',
    bookId: state.books.find(book => book.title === title)!.id,
  })).value.notes
  assert.equal((await notesOf('demo')).length, 0, '损坏条目对应书的本地批注不被改写')
  assert.equal((await notesOf('extra')).length, 1)
})

test('backup_restore_skips_corrupt_long_note_meta_and_reports_failure', async t => {
  const { root, source, books, demo, targetLibrary, targetData } = await prepareBackup(t)
  for (const book of books) {
    await source.handleRpc('noteFiles', {
      action: 'create',
      bookId: book.id,
      kind: 'book',
      title: `${book.title} 长笔记`,
      body: '备份正文',
    })
  }
  const backup = await source.backupExport()
  const archive = join(root, 'corrupt-long-notes.zip')
  const entry = await corruptEntry(backup.path, archive, (name, text) =>
    name.startsWith('library-notes/') && name.endsWith('/.book.json') && text.includes(demo.id))
  const target = createReaderApi({ ctx: fakeContext() as any, dataDir: targetData })
  const restored = await target.backupRestore({ archivePath: archive, libraryPath: targetLibrary })

  assert.equal(restored.matched, 2)
  assert.equal(restored.longNotes, 0, '存在无法归属的损坏组时整项跳过长笔记恢复')
  assert.deepEqual(restored.failed, [{ entry, scope: 'longNotes', code: 'data-corrupt' }])
  assert.equal((await readdir(join(targetLibrary, 'notes'))).filter(name => name !== NOTES_MARKER).length, 0)
  const state = await target.state()
  const filesOf = async (title: string) => (await target.handleRpc('noteFiles', {
    action: 'list',
    bookId: state.books.find(book => book.title === title)!.id,
  })).value.notes.map((note: any) => note.title)
  assert.deepEqual(await filesOf('extra'), [], '幸存组也不写入，避免留下重复目录')
  assert.deepEqual(await filesOf('demo'), [])
})

test('backup_restore_keeps_notes_on_bad_schema', async t => {
  const { root, source, books, demo, targetLibrary, targetData } = await prepareBackup(t)
  for (const book of books) {
    await source.handleRpc('notes', {
      action: 'add',
      bookId: book.id,
      chapterId: 'c001',
      blockIndex: 0,
      offset: 0,
      quote: '第一章',
      note: `${book.title} 的批注`,
    })
  }
  const backup = await source.backupExport()
  const archive = join(root, 'schema-notes.zip')
  const entry = await replaceEntry(backup.path, archive, name => name === `data/notes/${demo.id}.json`, '{}')
  const target = createReaderApi({ ctx: fakeContext() as any, dataDir: targetData })
  const targetBooks = (await target.configureLibrary({ path: targetLibrary })).books
  const demoId = targetBooks.find(book => book.title === 'demo')!.id
  await target.handleRpc('notes', {
    action: 'add',
    bookId: demoId,
    chapterId: 'c001',
    blockIndex: 0,
    offset: 0,
    quote: '第一章',
    note: '目标原有批注',
  })
  const restored = await target.backupRestore({ archivePath: archive, libraryPath: targetLibrary })

  assert.equal(restored.matched, 2)
  assert.equal(restored.notes, 1, '结构错误的条目被跳过，其他书的批注照常恢复')
  assert.deepEqual(restored.failed, [{ entry, scope: 'notes', code: 'data-corrupt' }])
  const state = await target.state()
  const notesOf = async (title: string) => (await target.handleRpc('notes', {
    action: 'list',
    bookId: state.books.find(book => book.title === title)!.id,
  })).value.notes.map((note: any) => note.note)
  assert.deepEqual(await notesOf('demo'), ['目标原有批注'], '合法 JSON 非数组不得删除目标批注')
  assert.equal((await notesOf('extra')).length, 1)
})

test('backup_restore_keeps_long_notes_on_bad_meta', async t => {
  const { root, source, books, demo, targetLibrary, targetData } = await prepareBackup(t)
  for (const book of books) {
    await source.handleRpc('noteFiles', {
      action: 'create',
      bookId: book.id,
      kind: 'book',
      title: `${book.title} 长笔记`,
      body: '备份正文',
    })
  }
  const backup = await source.backupExport()
  const archive = join(root, 'schema-long-notes.zip')
  const entry = await replaceEntry(backup.path, archive, (name, text) =>
    name.startsWith('library-notes/') && name.endsWith('/.book.json') && text.includes(demo.id), '{"version":1}')
  const target = createReaderApi({ ctx: fakeContext() as any, dataDir: targetData })
  const targetBooks = (await target.configureLibrary({ path: targetLibrary })).books
  const demoId = targetBooks.find(book => book.title === 'demo')!.id
  await target.handleRpc('noteFiles', {
    action: 'create',
    bookId: demoId,
    kind: 'book',
    title: '目标原有长笔记',
    body: '目标正文',
  })
  const restored = await target.backupRestore({ archivePath: archive, libraryPath: targetLibrary })

  assert.equal(restored.matched, 2)
  assert.equal(restored.longNotes, 0, '结构错误的长笔记组让整项恢复中止')
  assert.deepEqual(restored.failed, [{ entry, scope: 'longNotes', code: 'data-corrupt' }])
  assert.equal(
    (await readdir(join(targetLibrary, 'notes'))).filter(name => name !== NOTES_MARKER).length,
    1,
    '不新增第二个目录，也不删除原目录',
  )
  const state = await target.state()
  const filesOf = async (title: string) => (await target.handleRpc('noteFiles', {
    action: 'list',
    bookId: state.books.find(book => book.title === title)!.id,
  })).value.notes.map((note: any) => note.title)
  assert.deepEqual(await filesOf('demo'), ['目标原有长笔记'], '存在结构错误的长笔记组时不得删除目标原有目录')
  assert.deepEqual(await filesOf('extra'), [], '幸存组也不写入，避免留下重复目录')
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
