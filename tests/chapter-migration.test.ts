import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createBookParser } from '../src/host/modules/reading/parse.ts'
import { loadBookCache, saveBookCache } from '../src/host/modules/reading/cache-store.ts'
import { buildChapterMapping, migrateChapterReferences } from '../src/host/modules/reading/chapter-migration.ts'
import { createReadingService } from '../src/host/modules/reading/service.ts'
import { loadProgress, saveProgress } from '../src/host/modules/reading/progress-store.ts'
import { notesPath } from '../src/host/modules/notes/store.ts'
import { writeJson } from '../src/host/lib/fs-json.ts'

async function versionFixture(t: any) {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-migrate-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const dataDir = join(root, 'data')
  const file = join(root, 'book.md')
  const fixed = new Date('2020-01-01T00:00:00Z')
  const markdown = [
    '# 第一章',
    '',
    '- 列表项：',
    '',
    '    ```ts',
    '# 假标题',
    'const a = 1',
    '    ```',
    '',
    '# 第二章',
  ].join('\n')
  await writeFile(file, markdown, 'utf8')
  await utimes(file, fixed, fixed)
  const info = await stat(file)
  const book = {
    id: 'book3',
    title: 'book',
    path: file,
    format: 'md',
    supported: true,
    size: info.size,
    mtimeMs: info.mtimeMs,
    contentKey: 'key-a',
  } as any
  const oldChapters = [
    { id: 'c001', title: '第一章', blocks: [{ type: 'p', text: '第一章正文' }], chars: 5 },
    { id: 'c002', title: '假标题', blocks: [{ type: 'p', text: '# 假标题' }], chars: 5 },
    { id: 'c003', title: '第二章', blocks: [{ type: 'p', text: '第二章正文' }], chars: 5 },
  ] as any
  await saveBookCache(dataDir, book.id, {
    parserVersion: 13,
    source: { path: file, mtimeMs: info.mtimeMs, size: info.size, contentKey: 'key-a' },
    title: 'book',
    author: '',
    chars: 7,
    chapters: oldChapters,
  } as any)
  return { dataDir, book, oldChapters }
}

/** BUG-354：解析版本升级重解析时按标题与内容锚点迁移进度和批注，避免 c002 错绑与 c003 不可达。 */
test('parser_version_upgrade_migrates_progress_and_notes_chapter_ids', async t => {
  const { dataDir, book, oldChapters } = await versionFixture(t)
  await saveProgress(dataDir, {
    book3: { chapterId: 'c003', chapterTitle: '第二章', chapterFraction: 0.42, percent: 77, updatedAt: 123 },
  } as any)
  const notePath = notesPath(dataDir, 'book3')
  await writeJson(notePath, [
    {
      id: 'n-fake', bookId: 'book3', kind: 'annotation', color: 'yellow',
      chapterId: 'c002', blockIndex: 0, offset: 0, quote: '# 假标题', note: '', annotation: '',
      createdAt: 1, updatedAt: 1,
    },
    {
      id: 'n-second', bookId: 'book3', kind: 'annotation', color: 'yellow',
      chapterId: 'c003', blockIndex: 0, offset: 0, quote: '第二章正文', start: 0, end: 5,
      note: '', annotation: '', createdAt: 2, updatedAt: 2,
    },
  ])

  const parser = createBookParser({ dataDir })
  const record = await parser.ensureParsed(book)
  assert.equal(record.parserVersion, 15)
  assert.deepEqual(record.chapters.map(chapter => chapter.title), ['第一章', '第二章'])

  const progress = await loadProgress(dataDir)
  assert.equal(progress.book3?.chapterId, 'c002', '旧第三章迁移到重解析后的第二章')
  assert.equal(progress.book3?.chapterTitle, '第二章')
  assert.equal(progress.book3?.chapterFraction, 0.42, '保留章内比例')
  assert.equal(progress.book3?.percent, 77)
  assert.equal(progress.book3?.chapterUnresolved, undefined)

  const notes = JSON.parse(await readFile(notePath, 'utf8'))
  const fake = notes.find((note: any) => note.id === 'n-fake')
  assert.equal(fake.chapterId, 'c001', '失效伪章节批注归属合并后的新章而不指向同名新 c002')
  assert.equal(fake.blockIndex, 1, '引文重定位到代码块')
  assert.equal(fake.offset, 0)
  assert.equal(fake.start, 6)
  assert.equal(fake.end, 11)
  const second = notes.find((note: any) => note.id === 'n-second')
  assert.equal(second.chapterId, 'c002')
  assert.equal(fake.chapterMigrationVersion, 15)

  // 幂等：缓存写失败后的重试会再次调用迁移，已迁移记录不得按旧 id 二次改绑。
  await migrateChapterReferences({
    dataDir, bookId: 'book3', oldChapters, newChapters: record.chapters, targetVersion: 15,
  })
  assert.equal((await loadProgress(dataDir)).book3?.chapterId, 'c002', '重试不把 c002 再映射到 c001')
  assert.equal(JSON.parse(await readFile(notePath, 'utf8')).find((note: any) => note.id === 'n-fake').chapterId, 'c001')
})

/** BUG-354：标题与内容无法消歧时保留原记录；批注仅在引文唯一归属一个新章时迁移。 */
test('ambiguous_chapter_mapping_keeps_records_and_relocates_only_unique_quotes', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'dsh-readpilot-migrate-'))
  t.after(() => rm(dataDir, { recursive: true, force: true }))
  const oldChapters = [
    { id: 'c001', title: '重复', blocks: [{ type: 'p', text: '旧一' }], chars: 2 },
    { id: 'c002', title: '重复', blocks: [{ type: 'p', text: '旧二' }], chars: 2 },
  ] as any
  const newChapters = [
    { id: 'c001', title: '重复', blocks: [{ type: 'p', text: '内容A' }], chars: 3 },
    { id: 'c002', title: '重复', blocks: [{ type: 'p', text: '内容B' }], chars: 3 },
  ] as any
  assert.equal(buildChapterMapping(oldChapters, newChapters).size, 0, '重名且内容不同不猜测映射')
  await saveProgress(dataDir, {
    book3: { chapterId: 'c002', chapterTitle: '重复', chapterFraction: 0.5, updatedAt: 1 },
  } as any)
  const notePath = notesPath(dataDir, 'book3')
  await writeJson(notePath, [
    {
      id: 'n-unique', bookId: 'book3', kind: 'annotation', color: 'yellow',
      chapterId: 'c001', blockIndex: 0, offset: 0, quote: '内容B', note: '', annotation: '',
      createdAt: 1, updatedAt: 1,
    },
    {
      id: 'n-ambiguous', bookId: 'book3', kind: 'annotation', color: 'yellow',
      chapterId: 'c001', blockIndex: 0, offset: 0, quote: '内容', note: '', annotation: '',
      createdAt: 2, updatedAt: 2,
    },
  ])

  await migrateChapterReferences({ dataDir, bookId: 'book3', oldChapters, newChapters, targetVersion: 15 })
  const progress = await loadProgress(dataDir)
  assert.equal(progress.book3?.chapterId, 'c002', '无法消歧的进度保留原记录')
  assert.equal(progress.book3?.chapterUnresolved, true, '无法消歧的进度显式标记')
  const notes = JSON.parse(await readFile(notePath, 'utf8'))
  const unique = notes.find((note: any) => note.id === 'n-unique')
  assert.equal(unique.chapterId, 'c002', '引文唯一归属时迁移')
  assert.equal(unique.quote, '内容B')
  assert.equal(unique.chapterUnresolved, undefined)
  const ambiguous = notes.find((note: any) => note.id === 'n-ambiguous')
  assert.equal(ambiguous.chapterId, 'c001', '引文出现在多章时保留原记录')
  assert.equal(ambiguous.chapterUnresolved, true, '无法消歧的批注显式标记')
})

/** BUG-357：旧 id 被同位置新章复用但内容不符时，进度与批注都标记未对应而非按 id 恢复。 */
test('unresolved_colliding_chapter_id_marks_progress_and_notes', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-migrate-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const dataDir = join(root, 'data')
  const file = join(root, 'book.md')
  await writeFile(file, '# 新标题\n\n新正文内容', 'utf8')
  const info = await stat(file)
  const book = {
    id: 'book4', title: 'book', path: file, format: 'md', supported: true,
    size: info.size, mtimeMs: info.mtimeMs, contentKey: 'key-b',
  } as any
  await saveBookCache(dataDir, book.id, {
    parserVersion: 13,
    source: { path: file, mtimeMs: info.mtimeMs, size: info.size, contentKey: 'key-b' },
    title: 'book', author: '', chars: 5,
    chapters: [{ id: 'c001', title: '旧标题', blocks: [{ type: 'p', text: '旧正文内容' }], chars: 5 }],
  } as any)
  await saveProgress(dataDir, {
    book4: { chapterId: 'c001', chapterTitle: '旧标题', chapterFraction: 0.6, updatedAt: 1 },
  } as any)
  const notePath = notesPath(dataDir, 'book4')
  await writeJson(notePath, [
    {
      id: 'n-old', bookId: 'book4', kind: 'annotation', color: 'yellow',
      chapterId: 'c001', blockIndex: 0, offset: 0, quote: '旧正文内容', note: '', annotation: '',
      createdAt: 1, updatedAt: 1,
    },
  ])

  const service = createReadingService({
    dataDir,
    resolveBook: async () => book,
    currentSettings: async () => ({ libraryDir: root, workspaceId: null, workspaceLanguage: 'zh' }),
  })
  const opened = await service.open({ bookId: 'book4' })
  assert.equal(opened.progress?.chapterId, 'c001')
  assert.equal(opened.progress?.chapterUnresolved, true, '同 id 新章不视为已消歧')
  const note = JSON.parse(await readFile(notePath, 'utf8'))[0]
  assert.equal(note.chapterId, 'c001')
  assert.equal(note.chapterUnresolved, true, '批注保留但标记未对应')
})

/** BUG-356：open 在迁移完成后再读进度，首次打开就返回迁移后的章节。 */
test('open_reads_progress_after_migration', async t => {
  const { dataDir, book } = await versionFixture(t)
  await saveProgress(dataDir, {
    book3: { chapterId: 'c003', chapterTitle: '第二章', chapterFraction: 0.42, updatedAt: 123 },
  } as any)
  const service = createReadingService({
    dataDir,
    resolveBook: async () => book,
    currentSettings: async () => ({ libraryDir: '/books', workspaceId: null, workspaceLanguage: 'zh' }),
  })
  const opened = await service.open({ bookId: 'book3' })
  assert.equal(opened.progress?.chapterId, 'c002', '首次 open 返回迁移后的进度而不是旧 c003')
  assert.equal(opened.progress?.chapterFraction, 0.42)
})

/** BUG-358/364：迁移失败不阻止打开也不推进缓存版本；恢复后重试成功且已迁移进度不重复改绑。 */
test('migration_failure_keeps_reading_available_and_retries', async t => {
  const { dataDir, book } = await versionFixture(t)
  await saveProgress(dataDir, {
    book3: { chapterId: 'c003', chapterTitle: '第二章', chapterFraction: 0.42, updatedAt: 123 },
  } as any)
  const notePath = notesPath(dataDir, 'book3')
  await mkdir(notePath, { recursive: true })

  const parser = createBookParser({ dataDir })
  const first = await parser.ensureParsed(book)
  assert.deepEqual(first.chapters.map(chapter => chapter.title), ['第一章', '第二章'], '迁移失败仍返回本次解析结果')
  const cached = await loadBookCache(dataDir, 'book3')
  assert.equal(cached?.parserVersion, 13, '迁移失败时缓存仍保留旧版本供重试')
  assert.equal((await loadProgress(dataDir)).book3?.chapterId, 'c002', '已完成的进度迁移带幂等标记')

  await rm(notePath, { recursive: true, force: true })
  const record = await parser.ensureParsed(book)
  assert.equal(record.parserVersion, 15)
  assert.equal((await loadBookCache(dataDir, 'book3'))?.parserVersion, 15)
  assert.equal((await loadProgress(dataDir)).book3?.chapterId, 'c002', '重试不重复改绑进度')
})

/** BUG-378：同路径内容替换后，旧进度和批注必须标记未对应，不能继续指向同 id 的新章节。 */
test('same_path_content_change_marks_progress_and_notes_unresolved', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-migrate-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const dataDir = join(root, 'data')
  const file = join(root, 'book.md')
  await writeFile(file, '# 旧标题\n\n旧正文内容', 'utf8')
  const oldInfo = await stat(file)
  const oldBook: any = {
    id: 'book5', title: 'book', path: file, format: 'md', supported: true,
    size: oldInfo.size, mtimeMs: oldInfo.mtimeMs, contentKey: 'key-old',
  }
  const parser = createBookParser({ dataDir })
  const oldRecord = await parser.ensureParsed(oldBook)
  assert.equal(oldRecord.chapters[0].id, 'c001')
  await saveProgress(dataDir, {
    book5: { chapterId: 'c001', chapterTitle: '旧标题', chapterFraction: 0.6, percent: 60, updatedAt: 1 },
  } as any)
  const notePath = notesPath(dataDir, 'book5')
  await writeJson(notePath, [{
    id: 'n-old', bookId: 'book5', kind: 'annotation', color: 'yellow',
    chapterId: 'c001', blockIndex: 0, offset: 0, quote: '旧正文内容', note: '',
    annotation: '', createdAt: 1, updatedAt: 1,
  }])

  await writeFile(file, '# 新标题\n\n新正文内容', 'utf8')
  const newInfo = await stat(file)
  const newBook: any = { ...oldBook, size: newInfo.size, mtimeMs: newInfo.mtimeMs, contentKey: 'key-new' }
  const service = createReadingService({
    dataDir,
    resolveBook: async () => newBook,
    currentSettings: async () => ({ libraryDir: root, workspaceId: null, workspaceLanguage: 'zh' }),
  })
  const opened = await service.open({ bookId: 'book5' })
  assert.equal(opened.toc[0]?.id, 'c001')
  assert.equal(opened.toc[0]?.title, '新标题')
  assert.equal(opened.progress?.chapterUnresolved, true)
  assert.equal((await loadProgress(dataDir)).book5?.chapterUnresolved, true)
  const note = JSON.parse(await readFile(notePath, 'utf8'))[0]
  assert.equal(note.chapterUnresolved, true, '同 id 新章不能接管旧批注')

  const reopened = await service.open({ bookId: 'book5' })
  assert.equal(reopened.progress?.chapterUnresolved, true)
})

/** BUG-378：解析升级的迁移只看内容身份；仅 mtime 变化不能拦截同内容迁移。 */
test('parser_upgrade_migrates_when_content_same_but_mtime_changed', async t => {
  const { dataDir, book } = await versionFixture(t)
  await saveProgress(dataDir, {
    book3: { chapterId: 'c003', chapterTitle: '第二章', chapterFraction: 0.42, percent: 77, updatedAt: 123 },
  } as any)
  await utimes(book.path, new Date('2021-01-01T00:00:00Z'), new Date('2021-01-01T00:00:00Z'))
  const info = await stat(book.path)
  const movedBook = { ...book, mtimeMs: info.mtimeMs }
  const service = createReadingService({
    dataDir,
    resolveBook: async () => movedBook,
    currentSettings: async () => ({ libraryDir: '/books', workspaceId: null, workspaceLanguage: 'zh' }),
  })

  const opened = await service.open({ bookId: 'book3' })
  assert.equal(opened.progress?.chapterId, 'c002')
  assert.equal(opened.progress?.chapterUnresolved, undefined)
  assert.equal((await loadProgress(dataDir) as any).book3?.chapterMigrationVersion, 15)
})

/** BUG-378：旧缓存没有 contentKey 时，同大小同 mtime 的替换也不能沿用旧章节引用。 */
test('legacy_cache_without_content_key_marks_changed_references_unresolved', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-migrate-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const dataDir = join(root, 'data')
  const parser = createBookParser({ dataDir })
  for (const parserVersion of [13, 14]) {
    const bookId = `book-${parserVersion}`
    const file = join(root, `${bookId}.md`)
    await writeFile(file, '# 标题\n\n旧正文内容', 'utf8')
    await utimes(file, new Date('2020-01-01T00:00:00Z'), new Date('2020-01-01T00:00:00Z'))
    const oldInfo = await stat(file)
    const legacyBook: any = {
      id: bookId, title: 'book', path: file, format: 'md', supported: true,
      size: oldInfo.size, mtimeMs: oldInfo.mtimeMs,
    }
    await parser.ensureParsed(legacyBook)
    const cached = (await loadBookCache(dataDir, bookId))!
    cached.parserVersion = parserVersion
    await saveBookCache(dataDir, bookId, cached)
    await saveProgress(dataDir, {
      [bookId]: { chapterId: 'c001', chapterTitle: '标题', chapterFraction: 0.6, percent: 60, updatedAt: 1 },
    } as any)
    const notePath = notesPath(dataDir, bookId)
    await writeJson(notePath, [{
      id: 'n-legacy', bookId, kind: 'annotation', color: 'yellow',
      chapterId: 'c001', blockIndex: 0, offset: 0, quote: '旧正文内容', note: '',
      annotation: '', createdAt: 1, updatedAt: 1,
    }])

    await writeFile(file, '# 标题\n\n新正文内容', 'utf8')
    await utimes(file, oldInfo.atime, oldInfo.mtime)
    const newInfo = await stat(file)
    assert.equal(newInfo.size, oldInfo.size)
    assert.equal(newInfo.mtimeMs, oldInfo.mtimeMs)
    const newBook: any = { ...legacyBook, mtimeMs: newInfo.mtimeMs, contentKey: 'key-new' }
    const service = createReadingService({
      dataDir,
      resolveBook: async () => newBook,
      currentSettings: async () => ({ libraryDir: root, workspaceId: null, workspaceLanguage: 'zh' }),
    })
    const opened = await service.open({ bookId })
    assert.equal(opened.progress?.chapterUnresolved, true, `parser ${parserVersion}`)
    assert.equal(JSON.parse(await readFile(notePath, 'utf8'))[0].chapterUnresolved, true, `parser ${parserVersion}`)
  }
})
