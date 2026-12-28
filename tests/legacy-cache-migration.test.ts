import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createReadingService } from '../src/host/modules/reading/service.ts'
import { loadBookCache, saveBookCache } from '../src/host/modules/reading/cache-store.ts'
import { loadProgress, saveProgress } from '../src/host/modules/reading/progress-store.ts'
import { notesPath } from '../src/host/modules/notes/store.ts'
import { writeJson } from '../src/host/lib/fs-json.ts'

async function seedLegacyCache(
  t: any,
  markdown: string,
  id: string,
  chapters: Array<{ id: string; title: string; blocks: Array<{ type: string; text: string }> }>,
  quote: string,
) {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-legacy-chapter-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const dataDir = join(root, 'data')
  const file = join(root, 'book.md')
  const fixed = new Date('2020-01-01T00:00:00Z')
  await writeFile(file, markdown, 'utf8')
  await utimes(file, fixed, fixed)
  const info = await stat(file)
  const book: any = {
    id,
    title: 'book',
    path: file,
    format: 'md',
    supported: true,
    size: info.size,
    mtimeMs: info.mtimeMs,
    contentKey: `key-${id}`,
  }
  await saveBookCache(dataDir, id, {
    parserVersion: 14,
    source: { path: file, mtimeMs: info.mtimeMs, size: info.size },
    title: 'book',
    author: '',
    chars: 0,
    chapters: chapters.map(chapter => ({
      ...chapter,
      chars: chapter.blocks.map(block => block.text).join('\n\n').length,
    })),
  } as any)
  await saveProgress(dataDir, {
    [id]: { chapterId: chapters[0].id, chapterTitle: chapters[0].title, chapterFraction: 0.5, updatedAt: 1 },
  } as any)
  const notePath = notesPath(dataDir, id)
  await writeJson(notePath, [{
    id: `note-${id}`,
    bookId: id,
    kind: 'annotation',
    color: 'yellow',
    chapterId: chapters[0].id,
    blockIndex: 0,
    offset: 0,
    quote,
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
  return { dataDir, book, service, notePath }
}

test('legacy_cache_without_content_key_parser_upgrade_adds_text_and_migrates', async t => {
  const { dataDir, book, service, notePath } = await seedLegacyCache(
    t,
    '# 第一章\n\n第一段。\n\n第二段。\n',
    'legacy-adds-text',
    [{ id: 'c001', title: '第一章', blocks: [{ type: 'p', text: '第一段。' }] }],
    '第一段。',
  )
  const opened = await service.open({ bookId: book.id })
  assert.equal(opened.progress?.chapterId, 'c001')
  assert.equal(opened.progress?.chapterUnresolved, undefined)
  assert.equal(opened.progress?.chapterFraction, 0.25, '补出的段落改变章节权重后按旧正文位置重算比例')
  assert.equal((await loadProgress(dataDir) as any)[book.id]?.chapterMigrationVersion, 15)
  const note = JSON.parse(await readFile(notePath, 'utf8'))[0]
  assert.equal(note.chapterUnresolved, undefined)
  assert.equal(note.chapterMigrationVersion, 15)
  const cached = (await loadBookCache(dataDir, book.id))!
  assert.equal(cached.parserVersion, 15)
  assert.equal(cached.source.contentKey, book.contentKey)
})

test('legacy_cache_without_content_key_fence_leading_block_change_stays_unresolved', async t => {
  const { book, service, notePath } = await seedLegacyCache(
    t,
    '# 第一章\n\n普通旧文段。\n\n另一种新文字。\n',
    'legacy-fence-block',
    [{
      id: 'c001',
      title: '第一章',
      blocks: [
        { type: 'p', text: '普通旧文段。' },
        { type: 'p', text: '```真实旧正文。' },
      ],
    }],
    '```真实旧正文。',
  )
  const opened = await service.open({ bookId: book.id })
  assert.equal(opened.progress?.chapterUnresolved, true)
  assert.equal(JSON.parse(await readFile(notePath, 'utf8'))[0].chapterUnresolved, true)
})

test('legacy_cache_without_content_key_swapped_chapter_bodies_stay_unresolved', async t => {
  const { book, service, notePath } = await seedLegacyCache(
    t,
    '# 甲章\n\n甲章新的正文。\n\n# 乙章\n\n乙章新的正文。\n',
    'legacy-swapped-bodies',
    [
      { id: 'c001', title: '甲章', blocks: [{ type: 'p', text: '乙章新的正文。' }] },
      { id: 'c002', title: '乙章', blocks: [{ type: 'p', text: '甲章新的正文。' }] },
    ],
    '乙章新的正文。',
  )
  const opened = await service.open({ bookId: book.id })
  assert.equal(opened.progress?.chapterUnresolved, true)
  assert.equal(JSON.parse(await readFile(notePath, 'utf8'))[0].chapterUnresolved, true)
})
