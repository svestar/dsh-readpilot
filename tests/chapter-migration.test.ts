import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createBookParser } from '../src/host/modules/reading/parse.ts'
import { saveBookCache } from '../src/host/modules/reading/cache-store.ts'
import { buildChapterMapping, migrateChapterReferences } from '../src/host/modules/reading/chapter-migration.ts'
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
  await saveBookCache(dataDir, book.id, {
    parserVersion: 13,
    source: { path: file, mtimeMs: info.mtimeMs, size: info.size, contentKey: 'key-a' },
    title: 'book',
    author: '',
    chars: 7,
    chapters: [
      { id: 'c001', title: '第一章', blocks: [{ type: 'p', text: '第一章正文' }], chars: 5 },
      { id: 'c002', title: '假标题', blocks: [{ type: 'p', text: '# 假标题' }], chars: 5 },
      { id: 'c003', title: '第二章', blocks: [{ type: 'p', text: '第二章正文' }], chars: 5 },
    ],
  } as any)
  return { dataDir, book }
}

/** BUG-354：解析版本升级重解析时按标题与内容锚点迁移进度和批注，避免 c002 错绑与 c003 不可达。 */
test('parser_version_upgrade_migrates_progress_and_notes_chapter_ids', async t => {
  const { dataDir, book } = await versionFixture(t)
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
  assert.equal(record.parserVersion, 14)
  assert.deepEqual(record.chapters.map(chapter => chapter.title), ['第一章', '第二章'])

  const progress = await loadProgress(dataDir)
  assert.equal(progress.book3?.chapterId, 'c002', '旧第三章迁移到重解析后的第二章')
  assert.equal(progress.book3?.chapterTitle, '第二章')
  assert.equal(progress.book3?.chapterFraction, 0.42, '保留章内比例')
  assert.equal(progress.book3?.percent, 77)

  const notes = JSON.parse(await readFile(notePath, 'utf8'))
  const fake = notes.find((note: any) => note.id === 'n-fake')
  assert.equal(fake.chapterId, 'c001', '失效伪章节批注归属合并后的新章而不指向同名新 c002')
  assert.equal(fake.blockIndex, 1, '引文重定位到代码块')
  assert.equal(fake.offset, 0)
  assert.equal(fake.start, 6)
  assert.equal(fake.end, 11)
  const second = notes.find((note: any) => note.id === 'n-second')
  assert.equal(second.chapterId, 'c002')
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

  await migrateChapterReferences({ dataDir, bookId: 'book3', oldChapters, newChapters })
  const progress = await loadProgress(dataDir)
  assert.equal(progress.book3?.chapterId, 'c002', '无法消歧的进度保留原记录')
  const notes = JSON.parse(await readFile(notePath, 'utf8'))
  const unique = notes.find((note: any) => note.id === 'n-unique')
  assert.equal(unique.chapterId, 'c002', '引文唯一归属时迁移')
  assert.equal(unique.quote, '内容B')
  const ambiguous = notes.find((note: any) => note.id === 'n-ambiguous')
  assert.equal(ambiguous.chapterId, 'c001', '引文出现在多章时保留原记录')
})
