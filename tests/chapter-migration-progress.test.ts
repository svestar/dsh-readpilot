import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadBookCache, saveBookCache } from '../src/host/modules/reading/cache-store.ts'
import { loadProgress, saveProgress } from '../src/host/modules/reading/progress-store.ts'
import { createReadingService } from '../src/host/modules/reading/service.ts'
import { notesPath } from '../src/host/modules/notes/store.ts'
import { readJson, writeJson } from '../src/host/lib/fs-json.ts'

async function setup(t: any, id: string, markdown: string, chapters: any[], progress: any, notes: any[] = []) {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-migration-progress-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const dataDir = join(root, 'data')
  const file = join(root, 'book.md')
  const fixed = new Date('2020-01-01T00:00:00Z')
  await writeFile(file, markdown, 'utf8')
  await utimes(file, fixed, fixed)
  const info = await stat(file)
  const book: any = {
    id, title: 'book', path: file, format: 'md', supported: true,
    size: info.size, mtimeMs: info.mtimeMs, contentKey: keyOf(id),
  }
  await saveBookCache(dataDir, id, {
    parserVersion: 14,
    source: { path: file, mtimeMs: info.mtimeMs, size: info.size, contentKey: keyOf(id) },
    title: 'book', author: '', chars: chapters.reduce((sum, chapter) => sum + chapter.chars, 0), chapters,
  } as any)
  await saveProgress(dataDir, { [id]: progress } as any)
  await writeJson(notesPath(dataDir, id), notes)
  const service = createReadingService({
    dataDir,
    resolveBook: async () => book,
    currentSettings: async () => ({ libraryDir: root, workspaceId: null, workspaceLanguage: 'zh' }),
  })
  return { dataDir, book, service }
}

function keyOf(id: string): string { return `key-${id}` }
function chapter(id: string, title: string, texts: string[]) {
  return { id, title, blocks: texts.map(text => ({ type: 'p', text })), chars: texts.join('\n\n').length }
}

/** BUG-396: 解析版本升级但两个重复章节的 id、标题和正文完全相同时，应保持原引用。 */
test('parser_upgrade_identical_duplicate_chapters_stay_resolved', async t => {
  const markdown = '# 重复\n\n同样正文。\n\n# 重复\n\n同样正文。\n'
  const { dataDir, service } = await setup(t, 'duplicate-chapters', markdown, [
    chapter('c001', '重复', ['同样正文。']),
    chapter('c002', '重复', ['同样正文。']),
  ], {
    chapterId: 'c002', chapterTitle: '重复', chapterFraction: 0.4, updatedAt: 1,
  }, [
    { id: 'same-c002', bookId: 'duplicate-chapters', kind: 'annotation', chapterId: 'c002', blockIndex: 0, offset: 0, quote: '同样正文。', note: '', annotation: '', color: 'yellow', createdAt: 1, updatedAt: 1 },
  ])
  const opened = await service.open({ bookId: 'duplicate-chapters' })
  assert.equal(opened.toc.map(item => item.title).join('|'), '重复|重复')
  assert.equal(opened.progress?.chapterId, 'c002', '同一章引用不丢')
  assert.equal(opened.progress?.chapterFraction, 0.4)
  assert.equal(opened.progress?.chapterUnresolved, undefined)
  const saved = await readJson<any>(notesPath(dataDir, 'duplicate-chapters'), [])
  assert.equal(saved[0]?.chapterId, 'c002')
  assert.equal(saved[0]?.chapterUnresolved, undefined)
  assert.equal((await loadProgress(dataDir) as any)['duplicate-chapters']?.chapterMigrationVersion, 15)
})

/** BUG-396 failure guard: 同标题但正文不同仍须走映射/标记，重复章节不能误放到任意一章。 */
test('parser_upgrade_duplicate_titles_with_different_bodies_remain_conservative', async t => {
  const markdown = '# 重复\n\n标题段落。\n\n# 重复\n\n正文段落。\n'
  const { dataDir, service } = await setup(t, 'different-duplicate-chapters', markdown, [
    chapter('c001', '重复', ['旧正文。']),
    chapter('c002', '重复', ['旧的另一段。']),
  ], {
    bookId: 'different-duplicate-chapters', chapterId: 'c002', chapterTitle: '重复', chapterFraction: 0.4, updatedAt: 1,
  })
  const opened = await service.open({ bookId: 'different-duplicate-chapters' })
  assert.equal(opened.progress?.chapterUnresolved, true, '正文不匹配不猜测章节')
  assert.equal((await loadBookCache(dataDir, 'different-duplicate-chapters'))?.parserVersion, 15)
})

/** BUG-396: 前方章节增删让重复章的 id 位移时，同 id 优先会把两份相同重复章错配。 */
test('parser_upgrade_shifted_identical_duplicate_chapters_pair_in_order', async t => {
  const markdown = [
    '# 第一章',
    '',
    '开头。',
    '',
    '# 重复',
    '',
    '同样正文。',
    '',
    '# 重复',
    '',
    '同样正文。',
    '',
    '# 第二章',
    '',
    '结尾。',
    '',
  ].join('\n')
  const { dataDir, service } = await setup(t, 'shifted-duplicate-chapters', markdown, [
    chapter('c001', '第一章', ['开头。']),
    chapter('c002', '假标题', ['假标题']),
    chapter('c003', '重复', ['同样正文。']),
    chapter('c004', '重复', ['同样正文。']),
    chapter('c005', '第二章', ['结尾。']),
  ], {
    chapterId: 'c003', chapterTitle: '重复', chapterFraction: 0.4, updatedAt: 1,
  }, [
    { id: 'first-duplicate', bookId: 'shifted-duplicate-chapters', kind: 'annotation', chapterId: 'c003', blockIndex: 0, offset: 0, quote: '同样正文。', note: '第一份', annotation: '', color: 'yellow', createdAt: 1, updatedAt: 1 },
    { id: 'second-duplicate', bookId: 'shifted-duplicate-chapters', kind: 'annotation', chapterId: 'c004', blockIndex: 0, offset: 0, quote: '同样正文。', note: '第二份', annotation: '', color: 'yellow', createdAt: 2, updatedAt: 2 },
  ])
  const opened = await service.open({ bookId: 'shifted-duplicate-chapters' })
  assert.equal(opened.toc.map(item => item.id).join('|'), 'c001|c002|c003|c004')
  assert.equal(opened.progress?.chapterId, 'c002', '第一份旧重复章对应新第一份重复章')
  assert.equal(opened.progress?.chapterUnresolved, undefined)
  assert.equal(opened.progress?.chapterFraction, 0.4)
  const notes = await readJson<any[]>(notesPath(dataDir, 'shifted-duplicate-chapters'), [])
  assert.equal(notes.find(note => note.id === 'first-duplicate')?.chapterId, 'c002')
  assert.equal(notes.find(note => note.id === 'second-duplicate')?.chapterId, 'c003')
  for (const note of notes) assert.equal(note.chapterUnresolved, undefined)
  assert.equal((await loadProgress(dataDir) as any)['shifted-duplicate-chapters']?.chapterMigrationVersion, 15)
})
