import test from 'node:test'
import assert from 'node:assert/strict'
import JSZip from 'jszip'
import { parseEpub } from '../src/host/modules/reading/formats/epub/index.ts'
import { ReaderError } from '../src/host/lib/errors.ts'

const CONTAINER_XML = `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`

const CONTENT_OPF = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>测试书</dc:title>
    <dc:creator>张三</dc:creator>
    <dc:language>zh-CN</dc:language>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="ch1" href="text/ch1.xhtml" media-type="application/xhtml+xml"/>
    <item id="ch2" href="text/ch2.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine>
    <itemref idref="ch1"/>
    <itemref idref="ch2"/>
  </spine>
</package>`

const NAV_XHTML = `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
  <head><title>目录</title></head>
  <body>
    <nav epub:type="toc" id="toc">
      <ol>
        <li><a href="text/ch1.xhtml">第一章 初见</a></li>
        <li><a href="text/ch2.xhtml#top">第二章 再会</a></li>
      </ol>
    </nav>
  </body>
</html>`

const CHAPTER_ONE = `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml">
  <head><title>第一章</title></head>
  <body>
    <h1>初见的正文标题</h1>
    <div><p>你好，<strong>世界</strong>。</p></div>
    <blockquote><p>引用的句子。</p></blockquote>
    <p>第一行<br/>第二行</p>
    <ul><li>条目一</li><li>条目二</li></ul>
    <pre><code>const x = 1
console.log(x)</code></pre>
    <table>
      <thead><tr><th>名称</th><th>值</th></tr></thead>
      <tbody><tr><td>Alpha</td><td>1</td></tr><tr><td>Beta</td><td>2</td></tr></tbody>
    </table>
    <div><img src="../images/pic.png" alt="插图"/></div>
  </body>
</html>`

const CHAPTER_TWO = `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml">
  <head><title>第二章</title></head>
  <body>
    <h1>再会的正文标题</h1>
    <p>第二章的正文。</p>
  </body>
</html>`

async function buildEpub(compression?: 'DEFLATE') {
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  zip.file('META-INF/container.xml', CONTAINER_XML)
  zip.file('OEBPS/content.opf', CONTENT_OPF)
  zip.file('OEBPS/nav.xhtml', NAV_XHTML)
  zip.file('OEBPS/text/ch1.xhtml', CHAPTER_ONE)
  zip.file('OEBPS/text/ch2.xhtml', CHAPTER_TWO)
  return zip.generateAsync({ type: 'nodebuffer', ...(compression ? { compression } : {}) })
}

async function buildEpubWithTitlePageContent(body: string, tocTitle = '封面') {
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  zip.file('META-INF/container.xml', CONTAINER_XML)
  zip.file('OEBPS/content.opf', CONTENT_OPF
    .replace('<item id="ch1"', '<item id="title" href="text/title.xhtml" media-type="application/xhtml+xml"/>\n    <item id="ch1"')
    .replace('<itemref idref="ch1"/>', '<itemref idref="title"/>\n    <itemref idref="ch1"/>'))
  zip.file('OEBPS/nav.xhtml', NAV_XHTML.replace('<li><a href="text/ch1.xhtml">', `<li><a href="text/title.xhtml">${tocTitle}</a></li>\n        <li><a href="text/ch1.xhtml">`))
  zip.file('OEBPS/text/title.xhtml', `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><body>${body}</body></html>`)
  zip.file('OEBPS/text/ch1.xhtml', CHAPTER_ONE)
  zip.file('OEBPS/text/ch2.xhtml', CHAPTER_TWO)
  return zip.generateAsync({ type: 'nodebuffer' })
}

async function buildEpubWithTitlePage() {
  return buildEpubWithTitlePageContent('<h1>封面标题</h1>')
}

test('parse_epub_nav_toc', async () => {
  const book = await parseEpub(await buildEpub(), 'E:\\Books\\demo.epub')

  assert.equal(book.title, '测试书')
  assert.equal(book.author, '张三')
  assert.equal(book.chapters.length, 2)
  assert.equal(book.chapters[0].id, 'c001')
  assert.equal(book.chapters[1].id, 'c002')

  assert.equal(book.chapters[0].title, '第一章 初见')
  const blocks = book.chapters[0].blocks
  assert.deepEqual(blocks.map(block => block.type), ['h', 'p', 'quote', 'p', 'li', 'li', 'code', 'table', 'image'])
  assert.equal(blocks[0].text, '初见的正文标题')
  assert.equal(blocks[0].level, 1)
  assert.equal(blocks[1].text, '你好，世界。')
  assert.equal(blocks[2].text, '引用的句子。')
  assert.equal(blocks[3].text, '第一行\n第二行')
  assert.equal(blocks[6].text, 'const x = 1\nconsole.log(x)')
  assert.deepEqual(blocks[7], {
    type: 'table',
    text: '名称 值\nAlpha 1\nBeta 2',
    rows: [['名称', '值'], ['Alpha', '1'], ['Beta', '2']],
  })
  assert.deepEqual(blocks[8], { type: 'image', text: '插图', src: 'OEBPS/images/pic.png', alt: '插图' })

  assert.equal(book.chapters[1].title, '第二章 再会')
  assert.equal(book.chapters[1].blocks[0].text, '再会的正文标题')
  assert.equal(book.chapters[1].blocks[1].text, '第二章的正文。')

  for (const chapter of book.chapters) {
    assert.ok(chapter.chars > 0)
    assert.equal(chapter.chars, chapter.blocks.map(block => block.text).join('\n\n').length)
  }
  assert.equal(book.chars, book.chapters.reduce((sum, chapter) => sum + chapter.chars, 0))
  assert.ok(book.chars > 0)
})

test('parse_epub_merges_title_only_spine_page', async () => {
  const book = await parseEpub(await buildEpubWithTitlePage(), 'E:\\Books\\demo.epub')

  assert.equal(book.chapters.length, 3)
  assert.equal(book.chapters[0].skip, true)
  assert.equal(book.chapters[1].skip, undefined)
  assert.equal(book.chapters[1].title, '第一章 初见')
  assert.equal(book.chapters[1].blocks[0].text, '封面标题')
  assert.equal(book.chapters[1].blocks[1].text, '初见的正文标题')
  assert.match(book.chapters[1].blocks.map(block => block.text).join('\n'), /封面标题[\s\S]*初见的正文标题/)
})

test('parse_epub_keeps_title_page_over_char_limit', async () => {
  const body = `<p>${'甲'.repeat(31)}</p><p>${'乙'.repeat(31)}</p>`
  const book = await parseEpub(await buildEpubWithTitlePageContent(body), 'E:\\Books\\long-title.epub')

  assert.equal(book.chapters[0].skip, undefined)
  assert.equal(book.chapters[0].blocks.length, 2)
  assert.equal(book.chapters[1].blocks[0].text, '初见的正文标题')
})

test('parse_epub_keeps_title_page_with_long_paragraph', async () => {
  const body = `<p>${'丙'.repeat(45)}</p>`
  const book = await parseEpub(await buildEpubWithTitlePageContent(body), 'E:\\Books\\long-paragraph.epub')

  assert.equal(book.chapters[0].skip, undefined)
  assert.equal(book.chapters[0].blocks[0].text.length, 45)
  assert.equal(book.chapters[1].blocks[0].text, '初见的正文标题')
})

test('parse_epub_uses_title_page_toc_title', async () => {
  const book = await parseEpub(
    await buildEpubWithTitlePageContent('<h1>序</h1>', '序章'),
    'E:\\Books\\named-title.epub',
  )

  assert.equal(book.chapters[0].skip, true)
  assert.equal(book.chapters[1].title, '序章')
  assert.equal(book.chapters[1].blocks[0].text, '序')
})
test('parse_epub_table_blocks', async () => {
  const book = await parseEpub(await buildEpub(), 'E:\\Books\\table.epub')
  const table = book.chapters[0].blocks.find(block => block.type === 'table')
  assert.deepEqual(table?.rows, [['名称', '值'], ['Alpha', '1'], ['Beta', '2']])
})

function mutateFirstCentralEntry(buffer: Buffer, mutate: (copy: Buffer, offset: number) => void): Buffer {
  const copy = Buffer.from(buffer)
  let offset = -1
  for (let index = 0; index <= copy.length - 4; index += 1) {
    if (copy[index] === 0x50 && copy[index + 1] === 0x4b && copy[index + 2] === 0x01 && copy[index + 3] === 0x02) {
      offset = index
      break
    }
  }
  assert.ok(offset >= 0, '缺少 ZIP 中央目录')
  mutate(copy, offset)
  return copy
}

test('parse_epub_rejects_encrypted_archive_with_business_error', async () => {
  const encrypted = mutateFirstCentralEntry(await buildEpub(), (buffer, offset) => {
    buffer.writeUInt16LE(buffer.readUInt16LE(offset + 8) | 1, offset + 8)
  })
  await assert.rejects(() => parseEpub(encrypted, 'encrypted.epub'), (error: unknown) => {
    assert.ok(error instanceof ReaderError)
    assert.equal(error.code, 'invalid-epub')
    assert.match(error.message, /加密/)
    return true
  })
})

test('parse_epub_rejects_oversized_archive_with_business_error', async () => {
  const oversized = mutateFirstCentralEntry(await buildEpub(), (buffer, offset) => {
    buffer.writeUInt32LE(60 * 1024 * 1024, offset + 24)
  })
  await assert.rejects(() => parseEpub(oversized, 'oversized.epub'), (error: unknown) => {
    assert.ok(error instanceof ReaderError)
    assert.equal(error.code, 'book-too-large')
    assert.match(error.message, /超过 50 MB/)
    return true
  })
})

test('parse_epub_rejects_invalid_archive_with_business_error', async () => {
  await assert.rejects(() => parseEpub(Buffer.from('not a zip'), 'broken.epub'), (error: unknown) => {
    assert.ok(error instanceof ReaderError)
    assert.equal(error.code, 'invalid-epub')
    assert.ok(error.cause instanceof Error)
    return true
  })
})

test('parse_epub_rejects_invalid_opf_with_business_error', async () => {
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  zip.file('META-INF/container.xml', CONTAINER_XML)
  zip.file('OEBPS/content.opf', '<html/>')
  const buffer = await zip.generateAsync({ type: 'nodebuffer' })
  await assert.rejects(() => parseEpub(buffer, 'bad-opf.epub'), (error: unknown) => {
    assert.ok(error instanceof ReaderError)
    assert.equal(error.code, 'invalid-epub')
    assert.match(error.message, /OPF/)
    return true
  })
})

test('parse_epub_rejects_opf_missing_manifest_or_spine', async () => {
  const opfs = [
    '<?xml version="1.0"?><package><metadata/></package>',
    '<?xml version="1.0"?><package><metadata/><spine/></package>',
    '<?xml version="1.0"?><package><metadata/><manifest/><spine/></package>',
  ]
  for (const opf of opfs) {
    const zip = new JSZip()
    zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
    zip.file('META-INF/container.xml', CONTAINER_XML)
    zip.file('OEBPS/content.opf', opf)
    const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
    await assert.rejects(() => parseEpub(buffer, 'incomplete-opf.epub'), (error: unknown) => {
      assert.ok(error instanceof ReaderError)
      assert.equal(error.code, 'invalid-epub')
      assert.match(error.message, /OPF/)
      return true
    })
  }
})

function corruptZipEntry(buffer: Buffer, name: string): Buffer {
  const copy = Buffer.from(buffer)
  const target = Buffer.from(name, 'utf8')
  for (let index = 0; index <= copy.length - 46; index += 1) {
    if (copy.readUInt32LE(index) !== 0x02014b50) continue
    const nameLength = copy.readUInt16LE(index + 28)
    if (!copy.subarray(index + 46, index + 46 + nameLength).equals(target)) continue
    const compressedSize = copy.readUInt32LE(index + 20)
    const localOffset = copy.readUInt32LE(index + 42)
    assert.ok(compressedSize > 0, `条目未压缩：${name}`)
    const localNameLength = copy.readUInt16LE(localOffset + 26)
    const localExtraLength = copy.readUInt16LE(localOffset + 28)
    const dataStart = localOffset + 30 + localNameLength + localExtraLength
    copy.fill(0, dataStart, dataStart + compressedSize)
    return copy
  }
  throw new Error(`ZIP 中缺少条目：${name}`)
}

test('parse_epub_rejects_corrupt_entries_with_business_error', async () => {
  const deflated = await buildEpub('DEFLATE')
  for (const entry of ['OEBPS/text/ch1.xhtml', 'OEBPS/nav.xhtml']) {
    await assert.rejects(() => parseEpub(corruptZipEntry(deflated, entry), 'corrupt-entry.epub'), (error: unknown) => {
      assert.ok(error instanceof ReaderError)
      assert.equal(error.code, 'invalid-epub')
      assert.match(error.message, /压缩条目/)
      assert.ok(error.cause instanceof Error)
      return true
    })
  }
})

test('parse_epub_rejects_manifest_without_valid_spine_items', async () => {
  const withManifestButNoSpineItems = [
    '<?xml version="1.0"?><package><metadata/><manifest><item id="ch1" href="text/ch1.xhtml" media-type="application/xhtml+xml"/></manifest><spine/></package>',
    '<?xml version="1.0"?><package><metadata/><manifest><item id="ch1" href="text/ch1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="missing"/></spine></package>',
  ]
  for (const opf of withManifestButNoSpineItems) {
    const zip = new JSZip()
    zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
    zip.file('META-INF/container.xml', CONTAINER_XML)
    zip.file('OEBPS/content.opf', opf)
    zip.file('OEBPS/text/ch1.xhtml', CHAPTER_ONE)
    const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
    await assert.rejects(() => parseEpub(buffer, 'empty-spine.epub'), (error: unknown) => {
      assert.ok(error instanceof ReaderError)
      assert.equal(error.code, 'invalid-epub')
      assert.match(error.message, /没有有效章节/)
      return true
    })
  }
})
