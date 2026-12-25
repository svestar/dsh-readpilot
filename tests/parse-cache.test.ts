import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createBookParser } from '../src/host/modules/reading/parse.ts'
import { createReadingService } from '../src/host/modules/reading/service.ts'
import { cachePath } from '../src/host/lib/data-paths.ts'
import { loadBookCache, saveBookCache } from '../src/host/modules/reading/cache-store.ts'
import { loadProgress, saveProgress } from '../src/host/modules/reading/progress-store.ts'
import { notesPath } from '../src/host/modules/notes/store.ts'
import { writeJson } from '../src/host/lib/fs-json.ts'

test('parse_cache_reparses_when_parser_version_changes', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-cache-'))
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
  await saveBookCache(dataDir, book.id, {
    parserVersion: 13,
    source: { path: file, mtimeMs: info.mtimeMs, size: info.size, contentKey: 'key-a' },
    title: 'book',
    author: '',
    chars: 7,
    chapters: [
      { id: 'c001', title: '第一章', blocks: [{ type: 'p', text: '旧正文' }], chars: 3 },
      { id: 'c002', title: '假标题', blocks: [{ type: 'p', text: '# 假标题' }], chars: 5 },
      { id: 'c003', title: '第二章', blocks: [], chars: 0 },
    ],
  } as any)

  const parser = createBookParser({ dataDir })
  const record = await parser.ensureParsed(book)
  assert.equal(record.parserVersion, 15)
  assert.deepEqual(record.chapters.map(chapter => chapter.title), ['第一章', '第二章'])
  const saved = JSON.parse(await readFile(cachePath(dataDir, book.id), 'utf8'))
  assert.equal(saved.parserVersion, record.parserVersion)
  assert.deepEqual(saved.chapters.map((chapter: { title: string }) => chapter.title), ['第一章', '第二章'])
})

test('legacy_cache_without_content_key_same_content_migrates_references', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-cache-legacy-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const dataDir = join(root, 'data')
  const file = join(root, 'book.md')
  await writeFile(file, ['# 第一章', '', '第一章正文内容。', '', '# 第二章', '', '第二章正文内容。'].join('\n'), 'utf8')
  const info = await stat(file)
  const legacyBook: any = {
    id: 'legacy-book',
    title: 'book',
    path: file,
    format: 'md',
    supported: true,
    size: info.size,
    mtimeMs: info.mtimeMs,
  }
  const seeded = await createBookParser({ dataDir }).ensureParsed(legacyBook)
  const cache = (await loadBookCache(dataDir, legacyBook.id))!
  delete cache.source.contentKey
  cache.parserVersion = seeded.parserVersion - 1
  await saveBookCache(dataDir, legacyBook.id, cache)
  const notePath = notesPath(dataDir, legacyBook.id)
  await saveProgress(dataDir, {
    [legacyBook.id]: { chapterId: 'c002', chapterTitle: '第二章', chapterFraction: 0.5, percent: 60, updatedAt: 1 },
  } as any)
  await writeJson(notePath, [
    {
      id: 'n-legacy',
      bookId: legacyBook.id,
      kind: 'annotation',
      color: 'yellow',
      chapterId: 'c002',
      blockIndex: 0,
      offset: 0,
      quote: '第二章正文内容',
      note: '',
      annotation: '',
      createdAt: 1,
      updatedAt: 1,
    },
    {
      id: 'b-legacy',
      bookId: legacyBook.id,
      kind: 'bookmark',
      color: 'yellow',
      chapterId: 'c002',
      blockIndex: 0,
      offset: 0,
      quote: '第二章正文内容',
      note: '',
      annotation: '',
      createdAt: 2,
      updatedAt: 2,
    },
  ])

  const bookWithKey: any = { ...legacyBook, contentKey: 'key-legacy' }
  const service = createReadingService({
    dataDir,
    resolveBook: async () => bookWithKey,
    currentSettings: async () => ({ libraryDir: root, workspaceId: null, workspaceLanguage: 'zh' }),
  })
  const opened = await service.open({ bookId: legacyBook.id })
  assert.equal(opened.progress?.chapterId, 'c002')
  assert.equal(opened.progress?.chapterUnresolved, undefined)
  assert.equal(opened.progress?.chapterFraction, 0.5)

  const progress = (await loadProgress(dataDir))[legacyBook.id] as any
  assert.equal(progress?.chapterUnresolved, undefined)
  assert.equal(progress?.chapterMigrationVersion, seeded.parserVersion)
  const notes = JSON.parse(await readFile(notePath, 'utf8'))
  for (const note of notes) {
    assert.equal(note.chapterId, 'c002')
    assert.equal(note.chapterUnresolved, undefined)
    assert.equal(note.chapterMigrationVersion, seeded.parserVersion)
  }
  const cached = (await loadBookCache(dataDir, legacyBook.id))!
  assert.equal(cached.parserVersion, seeded.parserVersion)
  assert.equal(cached.source.contentKey, 'key-legacy')
})

test('legacy_cache_without_content_key_parser_upgrade_migrates_changed_parse_output', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-cache-upgrade-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const dataDir = join(root, 'data')
  const file = join(root, 'book.md')
  const fence = '```'
  await writeFile(file, [
    '# 第一章',
    '',
    `${fence}js title`,
    '# 不是标题',
    fence,
    '',
    '~~~js title',
    '# 也不是标题',
    '~~~',
    '',
    '# 第二章',
    '',
    '正文。',
  ].join('\n'), 'utf8')
  const info = await stat(file)
  const book: any = {
    id: 'legacy-upgrade',
    title: 'book',
    path: file,
    format: 'md',
    supported: true,
    size: info.size,
    mtimeMs: info.mtimeMs,
    contentKey: 'key-current',
  }
  const oldChapter = (id: string, title: string, blocks: any[]) => ({
    id,
    title,
    blocks,
    chars: blocks.map(block => block.text).join('\n\n').length,
  })
  await saveBookCache(dataDir, book.id, {
    parserVersion: 12,
    source: { path: file, mtimeMs: info.mtimeMs, size: info.size },
    title: 'book',
    author: '',
    chars: 0,
    chapters: [
      oldChapter('c001', '第一章', [
        { type: 'p', text: `${fence}js title` },
        { type: 'h', level: 1, text: '不是标题' },
        { type: 'code', text: '\n~~~js title', lang: '' },
      ]),
      oldChapter('c002', '也不是标题', [{ type: 'code', text: '', lang: '' }]),
      oldChapter('c003', '第二章', [{ type: 'p', text: '正文。' }]),
    ],
  } as any)
  await saveProgress(dataDir, {
    [book.id]: { chapterId: 'c003', chapterTitle: '第二章', chapterFraction: 0.5, percent: 62, updatedAt: 1 },
  } as any)
  const notePath = notesPath(dataDir, book.id)
  await writeJson(notePath, [{
    id: 'n-upgrade',
    bookId: book.id,
    kind: 'annotation',
    color: 'yellow',
    chapterId: 'c003',
    blockIndex: 0,
    offset: 0,
    quote: '正文。',
    note: '',
    annotation: '',
    createdAt: 1,
    updatedAt: 1,
  }])

  const service = createReadingService({
    dataDir,
    resolveBook: async () => book,
    currentSettings: async () => ({ libraryDir: root, workspaceId: null, workspaceLanguage: 'zh' }),
  })
  const opened = await service.open({ bookId: book.id })
  assert.equal(opened.progress?.chapterId, 'c002')
  assert.equal(opened.progress?.chapterTitle, '第二章')
  assert.equal(opened.progress?.chapterUnresolved, undefined)
  assert.equal(opened.progress?.chapterFraction, 0.5)
  const progress = (await loadProgress(dataDir))[book.id] as any
  assert.equal(progress?.chapterUnresolved, undefined)
  assert.equal(progress?.chapterMigrationVersion, 15)
  const note = JSON.parse(await readFile(notePath, 'utf8'))[0]
  assert.equal(note.chapterId, 'c002')
  assert.equal(note.chapterUnresolved, undefined)
  assert.equal(note.chapterMigrationVersion, 15)
  const cached = (await loadBookCache(dataDir, book.id))!
  assert.equal(cached.parserVersion, 15)
  assert.equal(cached.source.contentKey, 'key-current')
})

test('legacy_cache_without_content_key_parser_upgrade_with_changed_source_stays_unresolved', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-cache-changed-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const dataDir = join(root, 'data')
  const file = join(root, 'book.md')
  await writeFile(file, '# 第一章\n\n旧正文内容。\n', 'utf8')
  const info = await stat(file)
  const oldBook: any = {
    id: 'legacy-changed',
    title: 'book',
    path: file,
    format: 'md',
    supported: true,
    size: info.size,
    mtimeMs: info.mtimeMs,
  }
  await createBookParser({ dataDir }).ensureParsed(oldBook)
  const cached = (await loadBookCache(dataDir, oldBook.id))!
  delete cached.source.contentKey
  cached.parserVersion = 14
  await saveBookCache(dataDir, oldBook.id, cached)
  await saveProgress(dataDir, {
    [oldBook.id]: { chapterId: 'c001', chapterTitle: '第一章', chapterFraction: 0.5, updatedAt: 1 },
  } as any)
  const notePath = notesPath(dataDir, oldBook.id)
  await writeJson(notePath, [{
    id: 'n-changed',
    bookId: oldBook.id,
    kind: 'annotation',
    color: 'yellow',
    chapterId: 'c001',
    blockIndex: 0,
    offset: 0,
    quote: '旧正文内容。',
    note: '',
    annotation: '',
    createdAt: 1,
    updatedAt: 1,
  }])

  // 保留旧正文但增加内容，同时源信息变化：不能把这种改文件误判为解析器升级。
  await writeFile(file, '# 第一章\n\n旧正文内容。\n\n新增正文。\n', 'utf8')
  const changed = await stat(file)
  const book: any = {
    ...oldBook,
    size: changed.size,
    mtimeMs: changed.mtimeMs,
    contentKey: 'key-edited',
  }
  const service = createReadingService({
    dataDir,
    resolveBook: async () => book,
    currentSettings: async () => ({ libraryDir: root, workspaceId: null, workspaceLanguage: 'zh' }),
  })
  const opened = await service.open({ bookId: book.id })
  assert.equal(opened.progress?.chapterUnresolved, true)
  assert.equal(JSON.parse(await readFile(notePath, 'utf8'))[0].chapterUnresolved, true)
})

test('legacy_cache_without_content_key_same_stat_partial_overlap_stays_unresolved', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-cache-partial-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const dataDir = join(root, 'data')
  const file = join(root, 'book.md')
  const fixed = new Date('2020-01-01T00:00:00Z')
  await writeFile(file, '# Ch\n\nKEEP THIS SENTENCE\n\nREPLACE OLD BLOCK\n', 'utf8')
  await utimes(file, fixed, fixed)
  const oldInfo = await stat(file)
  const oldBook: any = {
    id: 'legacy-partial',
    title: 'book',
    path: file,
    format: 'md',
    supported: true,
    size: oldInfo.size,
    mtimeMs: oldInfo.mtimeMs,
  }
  await createBookParser({ dataDir }).ensureParsed(oldBook)
  const cached = (await loadBookCache(dataDir, oldBook.id))!
  delete cached.source.contentKey
  cached.parserVersion = 14
  await saveBookCache(dataDir, oldBook.id, cached)
  await saveProgress(dataDir, {
    [oldBook.id]: { chapterId: 'c001', chapterTitle: 'Ch', chapterFraction: 0.5, updatedAt: 1 },
  } as any)
  const notePath = notesPath(dataDir, oldBook.id)
  await writeJson(notePath, [{
    id: 'n-partial',
    bookId: oldBook.id,
    kind: 'annotation',
    color: 'yellow',
    chapterId: 'c001',
    blockIndex: 0,
    offset: 0,
    quote: 'REPLACE OLD BLOCK',
    note: '',
    annotation: '',
    createdAt: 1,
    updatedAt: 1,
  }])

  // 字节数与 mtime 不变，只保留一个旧段落，其余正文已替换：不能当作解析器升级。
  await writeFile(file, '# Ch\n\nKEEP THIS SENTENCE\n\nBRAND NEW BLOCK!!\n', 'utf8')
  await utimes(file, fixed, fixed)
  const newInfo = await stat(file)
  assert.equal(newInfo.size, oldInfo.size)
  assert.equal(newInfo.mtimeMs, oldInfo.mtimeMs)
  const book: any = { ...oldBook, contentKey: 'key-replaced' }
  const service = createReadingService({
    dataDir,
    resolveBook: async () => book,
    currentSettings: async () => ({ libraryDir: root, workspaceId: null, workspaceLanguage: 'zh' }),
  })
  const opened = await service.open({ bookId: book.id })
  assert.equal(opened.progress?.chapterUnresolved, true)
  assert.equal(JSON.parse(await readFile(notePath, 'utf8'))[0].chapterUnresolved, true)
})
