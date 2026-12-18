import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import JSZip from 'jszip'
import { createEpubVisual } from '../src/host/modules/reading/visual/epub/index.ts'
import { visualForChapter } from '../src/client/modules/reader/screen.ts'

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=',
  'base64',
)

async function makeEpub(filePath: string, extraBody = '', largeEntryBytes = 0) {
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip')
  zip.file('META-INF/container.xml', `<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`)
  zip.file('OEBPS/content.opf', `<?xml version="1.0"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>Test Book</dc:title><dc:creator>Test Author</dc:creator><meta name="cover" content="cover-img"/>
  </metadata>
  <manifest>
    <item id="ch1" href="ch1.xhtml" media-type="application/xhtml+xml"/>
    <item id="css" href="style.css" media-type="text/css"/>
    <item id="img" href="pic.png" media-type="image/png"/><item id="cover-img" href="cover.png" media-type="image/png"/>
  </manifest>
  <spine><itemref idref="ch1"/></spine>
</package>`)
zip.file('OEBPS/ch1.xhtml', `<!DOCTYPE html>
<html><head><meta http-equiv="refresh" content="0;url=https://evil.example/redirect"/>
<style>@import "https://evil.example/evil.css"; .remote{background:url(https://evil.example/x.png)}</style>
<link rel="stylesheet" href="style.css"/></head>
<body><script>alert(1)</script><h1 onclick="x()">Chapter</h1>
<p><img src="pic.png" srcset="https://evil.example/a.png 1x, pic.png 2x"/></p>
<p><a href="ch1.xhtml#part">part</a></p><p style="color:red">styled</p>
<p style="background:url(https://evil.example/y.png)">inline remote</p>${extraBody}</body></html>`)
  if (largeEntryBytes > 0) zip.file('OEBPS/large.bin', Buffer.alloc(largeEntryBytes, 0x61))
  zip.file('OEBPS/style.css', '@import "https://evil.example/evil.css"; body{background:url(pic.png)} .remote{background:url(https://evil.example/x.png)}')
  zip.file('OEBPS/pic.png', PNG)
  zip.file('OEBPS/cover.png', PNG)
  await writeFile(filePath, await zip.generateAsync({
    type: 'nodebuffer',
    ...(largeEntryBytes > 0 ? { compression: 'STORE' } : {}),
  }))
}

test('epub_visual_prepare_spine', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-epub-visual-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const filePath = join(root, 'book.epub')
  await makeEpub(filePath)
  const visual = createEpubVisual({ dataDir: join(root, 'data') })

  const meta = await visual.prepare({ bookId: 'book1', filePath })
  assert.equal(meta.title, 'Test Book')
  assert.equal(meta.author, 'Test Author')
  assert.equal(meta.spine.length, 1)
  assert.equal(meta.spine[0].href, 'ch1.xhtml')
})

test('epub_visual_sanitizes_document', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-epub-visual-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const filePath = join(root, 'book.epub')
  await makeEpub(filePath)
  const visual = createEpubVisual({ dataDir: join(root, 'data') })

  const doc = await visual.readDocument({
    bookId: 'book1',
    filePath,
    href: 'ch1.xhtml',
    assetBase: '/api/x/asset',
    docBase: '/api/x/doc',
  })
  assert.equal(doc.contentType, 'text/html; charset=utf-8')
  assert.ok(!doc.html.includes('<script'))
  assert.ok(!doc.html.includes('onclick'))
  assert.ok(doc.html.includes('/api/x/asset?bookId=book1'))
  assert.ok(doc.html.includes('path=OEBPS%2Fpic.png'))
  assert.ok(doc.html.includes('/api/x/doc?bookId=book1'))
  assert.ok(doc.html.includes('href=ch1.xhtml'))
  assert.ok(!doc.html.includes('evil.example'))
})

test('epub_visual_asset_urls_and_path_guard', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-epub-visual-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const filePath = join(root, 'book.epub')
  await makeEpub(filePath)
  const visual = createEpubVisual({ dataDir: join(root, 'data') })

  const css = await visual.readAsset({ bookId: 'book1', filePath, path: 'OEBPS/style.css' })
  assert.equal(css.contentType, 'text/css; charset=utf-8')
  const cssText = new TextDecoder().decode(css.bytes)
  assert.ok(cssText.includes('/api/dsh-readpilot/epub-asset?bookId=book1'))
  assert.ok(cssText.includes('path=OEBPS%2Fpic.png'))
  assert.ok(cssText.includes('url("")'))
  assert.ok(!cssText.includes('evil.example'))

  const image = await visual.readAsset({ bookId: 'book1', filePath, path: 'OEBPS/pic.png' })
  assert.equal(image.contentType, 'image/png')
  assert.deepEqual(image.bytes, PNG)

  await assert.rejects(
    () => visual.readAsset({ bookId: 'book1', filePath, path: '../secret.txt' }),
    /invalid EPUB path|escapes/,
  )
})

test('epub_visual_document_urls_carry_version', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-epub-visual-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const filePath = join(root, 'book.epub')
  await makeEpub(
    filePath,
    '<style>.local{background:url(style.png)}</style><p style="background:url(inline.png)">inline</p>',
  )
  const visual = createEpubVisual({ dataDir: join(root, 'data') })

  const doc = await visual.readDocument({
    bookId: 'book1',
    filePath,
    href: 'ch1.xhtml',
    assetBase: '/api/x/asset',
    docBase: '/api/x/doc',
    version: 12345,
  })
  const html = doc.html.replaceAll('&amp;', '&')
  const asset = (path: string) => `/api/x/asset?bookId=book1&path=${encodeURIComponent(path)}&v=12345`
  assert.ok(html.includes(`src="${asset('OEBPS/pic.png')}"`))
  assert.ok(html.includes(asset('OEBPS/style.png')))
  assert.ok(html.includes(asset('OEBPS/inline.png')))
  assert.ok(html.includes(`${asset('OEBPS/pic.png')} 2x`))
  assert.ok(html.includes('/api/x/doc?bookId=book1&href=ch1.xhtml&v=12345#part'))
  assert.ok(!html.includes('evil.example'))
})

test('epub_visual_asset_css_urls_carry_version', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-epub-visual-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const filePath = join(root, 'book.epub')
  await makeEpub(filePath)
  const visual = createEpubVisual({ dataDir: join(root, 'data') })

  const css = await visual.readAsset({ bookId: 'book1', filePath, path: 'OEBPS/style.css', version: '42' })
  const cssText = new TextDecoder().decode(css.bytes)
  assert.ok(cssText.includes('/api/dsh-readpilot/epub-asset?bookId=book1&path=OEBPS%2Fpic.png&v=42'))
  assert.ok(cssText.includes('url("")'))
  assert.ok(!cssText.includes('evil.example'))
})

test('epub_visual_srcset_filters_remote_and_keeps_data', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-epub-visual-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const filePath = join(root, 'book.epub')
  const dataUri = `data:image/png;base64,${PNG.toString('base64')}`
  const srcset = `https://evil.example/b.png 1x, javascript:alert(1) 2x, ${dataUri} 3x, srcset.png 4x`
  await makeEpub(filePath, `<p><img src="pic.png" srcset="${srcset}"/></p>`)
  const visual = createEpubVisual({ dataDir: join(root, 'data') })

  const doc = await visual.readDocument({
    bookId: 'book1',
    filePath,
    href: 'ch1.xhtml',
    assetBase: '/api/x/asset',
    docBase: '/api/x/doc',
    version: 7,
  })
  const html = doc.html.replaceAll('&amp;', '&')
  assert.ok(!html.includes('evil.example'))
  assert.ok(!html.toLowerCase().includes('javascript:'))
  assert.ok(html.includes(`${dataUri} 3x`))
  assert.ok(html.includes('/api/x/asset?bookId=book1&path=OEBPS%2Fsrcset.png&v=7 4x'))
})

test('epub_visual_tolerates_malformed_percent_escape', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-epub-visual-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const filePath = join(root, 'book.epub')
  await makeEpub(filePath, '<p><img src="bad%zz.png" alt="broken"/></p>')
  const visual = createEpubVisual({ dataDir: join(root, 'data') })

  const doc = await visual.readDocument({
    bookId: 'book1',
    filePath,
    href: 'ch1.xhtml',
    assetBase: '/api/x/asset',
    docBase: '/api/x/doc',
  })
  const html = doc.html.replaceAll('&amp;', '&')
  assert.ok(html.includes('/api/x/asset?bookId=book1&path=OEBPS%2Fbad%25zz.png'))
})

test('epub_visual_concurrent_prepare_shares_rebuild', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-epub-visual-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const filePath = join(root, 'book.epub')
  await makeEpub(filePath, '', 16 * 1024 * 1024)
  const dataDir = join(root, 'data')
  const visual = createEpubVisual({ dataDir })

  const first = visual.prepare({ bookId: 'book1', filePath })
  const marker = join(dataDir, 'assets', 'book1', 'files', 'OEBPS', 'ch1.xhtml')
  for (let attempt = 0; attempt < 2000 && !existsSync(marker); attempt += 1) {
    await new Promise(resolve => setTimeout(resolve, 0))
  }
  const second = visual.prepare({ bookId: 'book1', filePath })
  const [firstMeta, secondMeta, thirdMeta] = await Promise.all([first, second, visual.prepare({ bookId: 'book1', filePath })])
  assert.deepEqual(secondMeta, firstMeta)
  assert.deepEqual(thirdMeta, firstMeta)
  const doc = await visual.readDocument({
    bookId: 'book1',
    filePath,
    href: 'ch1.xhtml',
    assetBase: '/api/x/asset',
    docBase: '/api/x/doc',
  })
  assert.ok(doc.html.includes('Chapter'))
  const asset = await visual.readAsset({ bookId: 'book1', filePath, path: 'OEBPS/pic.png' })
  assert.deepEqual(asset.bytes, PNG)
})

test('visual_target_restores_epub_frame', () => {
  const detail = {
    book: { format: 'epub' },
    toc: [{ id: 'e1', title: '一章', href: 'text/ch1.xhtml' }, { id: 'e2', title: '无链接' }],
  } as any
  assert.deepEqual(visualForChapter(detail, 'e1'), { kind: 'epub', href: 'text/ch1.xhtml' })
  assert.equal(visualForChapter(detail, 'e2'), null)
  assert.equal(visualForChapter(detail, undefined), null)
})
test('epub_cover_reads_cover_image', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-epub-visual-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const filePath = join(root, 'book.epub')
  await makeEpub(filePath)
  const visual = createEpubVisual({ dataDir: join(root, 'data') })
  const meta = await visual.prepare({ bookId: 'book1', filePath })
  assert.equal(meta.coverPath, 'OEBPS/cover.png')
  const cover = await visual.cover({ bookId: 'book1', filePath })
  assert.equal(cover?.contentType, 'image/png')
  assert.deepEqual(cover?.bytes, PNG)
})
test('visual_target_reflow_flags', () => {
  const detail = {
    book: { format: 'epub' },
    toc: [{ id: 'e1', title: '一章', href: 'text/ch1.xhtml' }],
  } as any
  assert.deepEqual(visualForChapter(detail, 'e1'), { kind: 'epub', href: 'text/ch1.xhtml' })
  assert.equal(visualForChapter(detail, 'e1', true), null)
  const pdf = { book: { format: 'pdf' }, toc: [{ id: 'p1', page: 3 }] } as any
  assert.deepEqual(visualForChapter(pdf, 'p1'), { kind: 'pdf', page: 3, scale: 1.5 })
  assert.equal(visualForChapter(pdf, 'p1', true), null)
})
