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

async function titlePageEpub(): Promise<Buffer> {
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip')
  zip.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
  zip.file('OEBPS/content.opf', '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>标题页合并</dc:title></metadata><manifest><item id="title" href="title.xhtml" media-type="application/xhtml+xml"/><item id="body" href="body.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="title"/><itemref idref="body"/></spine></package>')
  zip.file('OEBPS/title.xhtml', '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><body><h1>封面标题</h1></body></html>')
  zip.file('OEBPS/body.xhtml', `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><body><p>正文内容。</p><p>${'长'.repeat(500)}</p></body></html>`)
  return zip.generateAsync({ type: 'nodebuffer' })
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
