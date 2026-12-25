import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import JSZip from 'jszip'
import { parseEpub } from '../src/host/modules/reading/formats/epub/index.ts'
import { createReadingService } from '../src/host/modules/reading/service.ts'
import { loadBookCache, saveBookCache } from '../src/host/modules/reading/cache-store.ts'

const CONTAINER_XML = `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`

async function buildEpub(chapterBodies: string[]): Promise<Buffer> {
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  zip.file('META-INF/container.xml', CONTAINER_XML)
  const manifest = chapterBodies.map((_, index) =>
    `<item id="ch${index + 1}" href="text/ch${index + 1}.xhtml" media-type="application/xhtml+xml"/>`).join('')
  const spine = chapterBodies.map((_, index) => `<itemref idref="ch${index + 1}"/>`).join('')
  zip.file('OEBPS/content.opf', `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>直接文本</dc:title></metadata>
  <manifest>${manifest}</manifest>
  <spine>${spine}</spine>
</package>`)
  chapterBodies.forEach((body, index) => {
    zip.file(`OEBPS/text/ch${index + 1}.xhtml`, `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>第 ${index + 1} 章</title></head><body>${body}</body></html>`)
  })
  return zip.generateAsync({ type: 'nodebuffer' })
}

test('parse_epub_collects_direct_text_nodes_in_unknown_containers', async () => {
  const divText = `直接文本-${'甲'.repeat(70)}`
  const figcaptionText = `图注直接文本-${'乙'.repeat(70)}`
  const term = `术语-${'丙'.repeat(40)}`
  const definition = `解释-${'丁'.repeat(40)}`
  const sectionText = `节内直接文本-${'戊'.repeat(70)}`
  const bodyText = `正文直接文本-${'己'.repeat(70)}`
  const before = `前文-${'庚'.repeat(40)}`
  const middle = `段中-${'辛'.repeat(40)}`
  const after = `后文-${'壬'.repeat(40)}`
  const book = await parseEpub(await buildEpub([
    `<div>${divText}</div>`,
    `<figcaption>${figcaptionText}</figcaption>`,
    `<dl><dt>${term}</dt><dd>${definition}</dd></dl>`,
    `<section>${sectionText}</section>`,
    bodyText,
    `<div>${before}<p>${middle}</p>${after}</div>`,
  ]), 'direct-text.epub')

  assert.equal(book.chapters.length, 6)
  assert.deepEqual(book.chapters[0].blocks, [{ type: 'p', text: divText }])
  assert.deepEqual(book.chapters[1].blocks, [{ type: 'p', text: figcaptionText }])
  assert.deepEqual(book.chapters[2].blocks.map(block => block.text), [term, definition])
  assert.deepEqual(book.chapters[3].blocks, [{ type: 'p', text: sectionText }])
  assert.deepEqual(book.chapters[4].blocks, [{ type: 'p', text: bodyText }])
  assert.deepEqual(book.chapters[5].blocks.map(block => block.text), [before, middle, after])
  for (const chapter of book.chapters) {
    assert.equal(chapter.chars, chapter.blocks.map(block => block.text).join('\n\n').length)
  }
  assert.equal(book.chars, book.chapters.reduce((sum, chapter) => sum + chapter.chars, 0))
})

test('epub_direct_text_old_cache_rebuilds_and_opens', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-epub-direct-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const dataDir = join(root, 'data')
  const file = join(root, 'direct.epub')
  const directText = `旧缓存漏掉的直接文本-${'癸'.repeat(60)}`
  await writeFile(file, await buildEpub([`<div>${directText}</div>`]))
  const info = await stat(file)
  const book: any = {
    id: 'epub-direct',
    title: 'direct',
    path: file,
    format: 'epub',
    supported: true,
    size: info.size,
    mtimeMs: info.mtimeMs,
    contentKey: 'epub-key',
  }
  await saveBookCache(dataDir, book.id, {
    parserVersion: 14,
    source: { path: file, mtimeMs: info.mtimeMs, size: info.size, contentKey: book.contentKey },
    title: 'direct',
    author: '',
    chars: 0,
    chapters: [],
  } as any)

  const service = createReadingService({
    dataDir,
    resolveBook: async () => book,
    currentSettings: async () => ({ libraryDir: root, workspaceId: null, workspaceLanguage: 'zh' }),
  })
  const opened = await service.open({ bookId: book.id })
  assert.equal(opened.toc.length, 1)
  const record = await loadBookCache(dataDir, book.id)
  assert.ok(record && record.parserVersion > 14)
  assert.match(record.chapters[0].blocks.map(block => block.text).join(''), /旧缓存漏掉的直接文本/)
  const chapter = await service.chapter({ bookId: book.id, chapterId: opened.toc[0].id })
  assert.match(chapter.blocks.map(block => block.text).join(''), /旧缓存漏掉的直接文本/)
})
