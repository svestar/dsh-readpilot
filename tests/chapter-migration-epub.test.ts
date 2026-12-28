import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import JSZip from 'jszip'
import { createBookParser } from '../src/host/modules/reading/parse.ts'
import { loadBookCache, saveBookCache } from '../src/host/modules/reading/cache-store.ts'
import { createReadingService } from '../src/host/modules/reading/service.ts'
import { loadProgress, saveProgress } from '../src/host/modules/reading/progress-store.ts'
import { notesPath } from '../src/host/modules/notes/store.ts'
import { readJson, writeJson } from '../src/host/lib/fs-json.ts'

async function epubBook(pages: Array<{ href: string; body: string }>): Promise<Buffer> {
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip')
  zip.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
  const manifest = pages.map((page, index) => `<item id="p${index}" href="${page.href}" media-type="application/xhtml+xml"/>`).join('')
  const spine = pages.map((_, index) => `<itemref idref="p${index}"/>`).join('')
  zip.file('OEBPS/content.opf', `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>标题页合并</dc:title></metadata><manifest>${manifest}</manifest><spine>${spine}</spine></package>`)
  for (const page of pages) {
    zip.file(`OEBPS/${page.href}`, `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><body>${page.body}</body></html>`)
  }
  return zip.generateAsync({ type: 'nodebuffer' })
}

function titlePageEpub(): Promise<Buffer> {
  return epubBook([
    { href: 'title.xhtml', body: '<h1>封面标题</h1>' },
    { href: 'body.xhtml', body: `<p>正文内容。</p><p>${'长'.repeat(500)}</p>` },
  ])
}

async function legacyEpub(
  t: any,
  id: string,
  pages: Array<{ href: string; body: string }>,
  oldChapters: (cached: any) => any[],
  progress: any,
  notes: any[] = [],
) {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-merge-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const file = join(root, 'book.epub')
  const dataDir = join(root, 'data')
  await writeFile(file, await epubBook(pages))
  const info = await stat(file)
  const book: any = {
    id, title: 'book', path: file, format: 'epub', supported: true,
    size: info.size, mtimeMs: info.mtimeMs, contentKey: `key-${id}`,
  }
  const parser = createBookParser({ dataDir })
  const parsed = await parser.ensureParsed(book)
  const cached = (await loadBookCache(dataDir, id))!
  await saveBookCache(dataDir, id, { ...cached, parserVersion: 14, chapters: oldChapters(cached) } as any)
  await saveProgress(dataDir, { [id]: progress } as any)
  await writeJson(notesPath(dataDir, id), notes)
  const service = createReadingService({
    dataDir,
    resolveBook: async () => book,
    currentSettings: async () => ({ libraryDir: root, workspaceId: null, workspaceLanguage: 'zh' }),
  })
  return { dataDir, book, parsed, service }
}

/** BUG-395: EPUB title-page merge moves the title's old progress into the beginning of the content chapter. */
test('epub_title_page_merge_recomputes_progress_fraction', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-merge-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const file = join(root, 'book.epub')
  const dataDir = join(root, 'data')
  await writeFile(file, await titlePageEpub())
  const info = await stat(file)
  const book: any = { id: 'epub-merge', title: 'book', path: file, format: 'epub', supported: true, size: info.size, mtimeMs: info.mtimeMs, contentKey: 'epub-key' }
  const parser = createBookParser({ dataDir })
  const parsed = await parser.ensureParsed(book)
  assert.equal(parsed.chapters.length, 2)
  assert.equal(parsed.chapters[0].skip, true, '真实解析器已合并标题页')
  const cached = (await loadBookCache(dataDir, book.id))!
  await saveBookCache(dataDir, book.id, {
    ...cached,
    parserVersion: 14,
    chapters: [
      { ...cached.chapters[0], id: 'c001', title: '封面标题', skip: undefined, blocks: [{ type: 'h', text: '封面标题' }], chars: 4 },
      { ...cached.chapters[1], id: 'c002', title: '正文', blocks: [{ type: 'p', text: '正文内容。' }, { type: 'p', text: '长'.repeat(500) }] },
    ],
  } as any)
  await saveProgress(dataDir, { [book.id]: { chapterId: 'c001', chapterTitle: '封面标题', chapterFraction: 1, updatedAt: 1 } } as any)
  const service = createReadingService({ dataDir, resolveBook: async () => book, currentSettings: async () => ({ libraryDir: root, workspaceId: null, workspaceLanguage: 'zh' }) })
  const opened = await service.open({ bookId: book.id })
  assert.equal(opened.progress?.chapterId, 'c002', '合并后的标题页引用指向内容章')
  assert.equal(opened.progress?.chapterUnresolved, undefined)
  const fraction = opened.progress!.chapterFraction!
  const percent = opened.progress!.percent!
  assert.ok(fraction > 0.0001 && fraction < 0.02, '保留标题页在实际正文开头位置')
  assert.ok(Math.abs(fraction - 5 / (5 + 5 + 500)) < 0.002, '换算依据标题页字符在合并章中的权重')
  assert.ok(Math.abs(percent - fraction * 100) < 1, '全书百分比按新章节权重重算')
  assert.equal((await loadProgress(dataDir))[book.id]?.chapterFraction, opened.progress?.chapterFraction)
  const reopened = await service.open({ bookId: book.id })
  assert.deepEqual(reopened.progress, opened.progress, '重开不重复换算进度')
})

/** BUG-395: 旧进度在被并入标题页后的同 id 内容章里，也必须按合并后的偏移重算。 */
test('epub_same_id_content_chapter_expansion_recomputes_progress', async t => {
  const body = '长'.repeat(500)
  const { dataDir, service } = await legacyEpub(t, 'epub-expand', [
    { href: 'title.xhtml', body: '<h1>封面标题</h1>' },
    { href: 'body.xhtml', body: `<p>正文内容。</p><p>${body}</p>` },
  ], cached => [
    { ...cached.chapters[0], id: 'c001', title: '封面标题', skip: undefined, blocks: [{ type: 'h', text: '封面标题' }], chars: 4 },
    { ...cached.chapters[1], id: 'c002', skip: undefined, blocks: [{ type: 'p', text: '正文内容。' }, { type: 'p', text: body }] },
  ], {
    chapterId: 'c002', chapterTitle: '正文', chapterFraction: 0.5, percent: 90, updatedAt: 1,
  })
  const opened = await service.open({ bookId: 'epub-expand' })
  assert.equal(opened.progress?.chapterId, 'c002')
  assert.equal(opened.progress?.chapterUnresolved, undefined)
  const fraction = opened.progress!.chapterFraction!
  // 旧 0.5 是 100 字正文的一半；新章前有 4 字标题，权重应为 (4 + 0.5 * (5 + 500)) / (4 + 5 + 500)。
  assert.ok(Math.abs(fraction - (4 + 0.5 * 505) / 509) < 0.003, `同 id 扩张后重算比例，实际 ${fraction}`)
  assert.ok(Math.abs(opened.progress!.percent! - fraction * 100) < 1, '同 id 扩张后重算百分比')
  assert.equal((await loadProgress(dataDir) as any)['epub-expand']?.chapterMigrationVersion, 15)
  const reopened = await service.open({ bookId: 'epub-expand' })
  assert.deepEqual(reopened.progress, opened.progress, '重开不重复换算')
})

/** BUG-395: v15 直文入块会在旧章块之间插入新块，进度仍须按旧块序列到新章的位置重算。 */
test('epub_middle_inserted_block_recomputes_progress_fraction', async t => {
  const { dataDir, service } = await legacyEpub(t, 'epub-middle-insert', [
    { href: 'body.xhtml', body: '<p>第一段。</p>中间直文。<p>第二段。</p>' },
  ], cached => [
    {
      ...cached.chapters[0],
      id: 'c001',
      skip: undefined,
      blocks: [{ type: 'p', text: '第一段。' }, { type: 'p', text: '第二段。' }],
    },
  ], {
    chapterId: 'c001', chapterTitle: '第 1 章', chapterFraction: 0.5, percent: 50, updatedAt: 1,
  })
  const opened = await service.open({ bookId: 'epub-middle-insert' })
  assert.equal(opened.progress?.chapterId, 'c001')
  assert.equal(opened.progress?.chapterUnresolved, undefined)
  const fraction = opened.progress!.chapterFraction!
  // 旧 0.5 落在第二段起点；新章中间多了 5 字直文块，位置应为 (4 + 5) / (4 + 5 + 4)。
  assert.ok(Math.abs(fraction - 9 / 13) < 0.002, `插入新块后按旧块边界重算，实际 ${fraction}`)
  assert.ok(Math.abs(opened.progress!.percent! - (9 / 13) * 100) < 0.2, '百分比同步重算')
  assert.equal((await loadProgress(dataDir) as any)['epub-middle-insert']?.chapterMigrationVersion, 15)
  const reopened = await service.open({ bookId: 'epub-middle-insert' })
  assert.deepEqual(reopened.progress, opened.progress, '重开不重复换算')
})

/** BUG-398: 并入的标题页块与旧章首块同名时，不能抢走正文块的锚点。 */
test('epub_duplicate_prefix_block_does_not_steal_old_anchor', async t => {
  const { dataDir, service } = await legacyEpub(t, 'epub-duplicate-prefix', [
    { href: 'title.xhtml', body: '<h1>序言</h1>' },
    { href: 'body.xhtml', body: `<p>序言</p><p>${'正'.repeat(20)}</p>` },
  ], cached => [
    {
      ...cached.chapters[0],
      id: 'c001',
      title: '序言',
      skip: undefined,
      blocks: [{ type: 'h', text: '序言' }],
      chars: 2,
    },
    {
      ...cached.chapters[1],
      id: 'c002',
      skip: undefined,
      blocks: [{ type: 'p', text: '序言' }, { type: 'p', text: '正'.repeat(20) }],
    },
  ], {
    chapterId: 'c002', chapterTitle: '第 2 章', chapterFraction: 0.05, percent: 5, updatedAt: 1,
  })
  const opened = await service.open({ bookId: 'epub-duplicate-prefix' })
  assert.equal(opened.progress?.chapterId, 'c002')
  assert.equal(opened.progress?.chapterUnresolved, undefined)
  const fraction = opened.progress!.chapterFraction!
  // 旧章正文从新章第二块“序言”开始；旧 0.05 位置约为 (2 + 0.55 * 2) / (2 + 2 + 20) = 0.129。
  assert.ok(Math.abs(fraction - (2 + 0.55 * 2) / 24) < 0.006, `前置同名块不能抢锚点，实际 ${fraction}`)
  assert.ok(opened.progress!.percent! > 10, '百分比随正确位置重算')
  assert.equal((await loadProgress(dataDir) as any)['epub-duplicate-prefix']?.chapterMigrationVersion, 15)
  const reopened = await service.open({ bookId: 'epub-duplicate-prefix' })
  assert.deepEqual(reopened.progress, opened.progress, '重开不重复换算')
})

/** BUG-398: 同名前置块与中间插入块同时出现时，块序列对齐仍须选择正文里的那份首块。 */
test('epub_duplicate_prefix_with_inserted_block_does_not_steal_anchor', async t => {
  const { dataDir, service } = await legacyEpub(t, 'epub-duplicate-prefix-insert', [
    { href: 'title.xhtml', body: '<h1>序言</h1>' },
    { href: 'body.xhtml', body: `<p>序言</p>中间直文。<p>${'正'.repeat(20)}</p>` },
  ], cached => [
    {
      ...cached.chapters[0],
      id: 'c001',
      title: '序言',
      skip: undefined,
      blocks: [{ type: 'h', text: '序言' }],
      chars: 2,
    },
    {
      ...cached.chapters[1],
      id: 'c002',
      skip: undefined,
      blocks: [{ type: 'p', text: '序言' }, { type: 'p', text: '正'.repeat(20) }],
    },
  ], {
    chapterId: 'c002', chapterTitle: '第 2 章', chapterFraction: 0.05, percent: 5, updatedAt: 1,
  })
  const opened = await service.open({ bookId: 'epub-duplicate-prefix-insert' })
  assert.equal(opened.progress?.chapterId, 'c002')
  assert.equal(opened.progress?.chapterUnresolved, undefined)
  const fraction = opened.progress!.chapterFraction!
  // 旧章首块应对应新章第 1 号块（正文“序言”），整体位置为 (2 + 0.55 * 2) / (2 + 2 + 5 + 20)。
  assert.ok(Math.abs(fraction - (2 + 0.55 * 2) / 29) < 0.006, `组合场景不能抢锚点，实际 ${fraction}`)
  assert.ok(opened.progress!.percent! > 10, '百分比随正确位置重算')
  assert.equal((await loadProgress(dataDir) as any)['epub-duplicate-prefix-insert']?.chapterMigrationVersion, 15)
  const reopened = await service.open({ bookId: 'epub-duplicate-prefix-insert' })
  assert.deepEqual(reopened.progress, opened.progress, '重开不重复换算')
})

/** BUG-397: 连续标题页都并入后面的可见章，第二张标题页的旧引用也要迁到该可见章。 */
test('epub_consecutive_title_pages_all_resolve_to_visible_chapter', async t => {
  const { dataDir, service } = await legacyEpub(t, 'epub-consecutive', [
    { href: 'cover.xhtml', body: '<h1>封面页一</h1>' },
    { href: 'title.xhtml', body: '<h1>封面页二</h1>' },
    { href: 'body.xhtml', body: '<p>正文内容。</p>' },
  ], cached => [
    { ...cached.chapters[0], id: 'c001', title: '封面页一', skip: undefined, blocks: [{ type: 'h', text: '封面页一' }], chars: 4 },
    { ...cached.chapters[1], id: 'c002', title: '封面页二', skip: undefined, blocks: [{ type: 'h', text: '封面页二' }], chars: 4 },
    { ...cached.chapters[2], id: 'c003', skip: undefined, blocks: [{ type: 'p', text: '正文内容。' }], chars: 5 },
  ], {
    chapterId: 'c002', chapterTitle: '封面页二', chapterFraction: 0.5, updatedAt: 1,
  }, [
    { id: 'n-title-page', bookId: 'epub-consecutive', kind: 'annotation', chapterId: 'c002', blockIndex: 0, offset: 0, quote: '封面页二', note: '', annotation: '', color: 'yellow', createdAt: 1, updatedAt: 1 },
  ])
  const opened = await service.open({ bookId: 'epub-consecutive' })
  assert.deepEqual(opened.toc.map(item => item.id), ['c003'])
  assert.equal(opened.progress?.chapterId, 'c003', '第二张标题页迁到吸收它们的可见章')
  assert.equal(opened.progress?.chapterUnresolved, undefined)
  assert.ok(Math.abs(opened.progress!.chapterFraction! - 6 / 13) < 0.002, '按合并章内偏移重算比例')
  assert.equal((await loadProgress(dataDir) as any)['epub-consecutive']?.chapterMigrationVersion, 15)
  const notes = await readJson<any[]>(notesPath(dataDir, 'epub-consecutive'), [])
  assert.equal(notes[0]?.chapterId, 'c003')
  assert.equal(notes[0]?.chapterUnresolved, undefined)
})

/** BUG-397 短标题边界: 旧章正文不足 4 字时也不能放弃重定向到可见章。 */
test('epub_short_title_page_redirects_to_visible_chapter', async t => {
  const { service } = await legacyEpub(t, 'epub-short-title', [
    { href: 'cover.xhtml', body: '<h1>封面一</h1>' },
    { href: 'title.xhtml', body: '<h1>封面二</h1>' },
    { href: 'body.xhtml', body: '<p>正文内容。</p>' },
  ], cached => [
    { ...cached.chapters[0], id: 'c001', title: '封面一', skip: undefined, blocks: [{ type: 'h', text: '封面一' }], chars: 3 },
    { ...cached.chapters[1], id: 'c002', title: '封面二', skip: undefined, blocks: [{ type: 'h', text: '封面二' }], chars: 3 },
    { ...cached.chapters[2], id: 'c003', skip: undefined, blocks: [{ type: 'p', text: '正文内容。' }], chars: 5 },
  ], {
    chapterId: 'c002', chapterTitle: '封面二', chapterFraction: 0.5, updatedAt: 1,
  })
  const opened = await service.open({ bookId: 'epub-short-title' })
  assert.equal(opened.progress?.chapterId, 'c003')
  assert.equal(opened.progress?.chapterUnresolved, undefined)
  assert.ok(opened.progress!.chapterFraction! > 0 && opened.progress!.chapterFraction! < 1)
})
