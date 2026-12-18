import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import JSZip from 'jszip'
import { createReaderApi } from '../src/host/app.ts'
import { ReaderError } from '../src/host/lib/errors.ts'
import { createLimiter } from '../src/host/lib/limit.ts'
import { createReadingMediaRoutes } from '../src/host/modules/reading/media.ts'
import { makePdf } from './support/api-helpers.ts'

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=',
  'base64',
)

function fakeContext() {
  const workspaces: any[] = []
  return {
    get(name: string) {
      if (name !== 'workspaceRegistry') return undefined
      return {
        async resolveByPath(path: string) {
          return workspaces.find(workspace => workspace.path === path)
        },
        async create(path: string, title: string) {
          const workspace = { id: `ws-${workspaces.length + 1}`, path, title }
          workspaces.push(workspace)
          return workspace
        },
      }
    },
  }
}

async function makeEpubWithCover(filePath: string) {
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip')
  zip.file('META-INF/container.xml', `<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`)
  zip.file('OEBPS/content.opf', `<?xml version="1.0"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>Cover Book</dc:title><dc:creator>Author</dc:creator>
    <meta name="cover" content="cover-img"/>
  </metadata>
  <manifest>
    <item id="ch1" href="ch1.xhtml" media-type="application/xhtml+xml"/>
    <item id="cover-img" href="cover.png" media-type="image/png"/>
  </manifest>
  <spine><itemref idref="ch1"/></spine>
</package>`)
  zip.file('OEBPS/ch1.xhtml', '<html><body><p>Chapter</p></body></html>')
  zip.file('OEBPS/cover.png', PNG)
  await writeFile(filePath, await zip.generateAsync({ type: 'nodebuffer' }))
}

test('cover_reads_epub_and_pdf', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-cover-'))
  const library = join(root, 'books')
  await mkdir(library, { recursive: true })
  t.after(() => rm(root, { recursive: true, force: true }))
  await makeEpubWithCover(join(library, 'cover.epub'))
  await writeFile(join(library, 'page.pdf'), makePdf('Cover PDF'))
  await writeFile(join(library, 'plain.txt'), '第一章 开始\n\n正文', 'utf8')

  const api = createReaderApi({ ctx: fakeContext(), dataDir: join(root, 'data') })
  const state = await api.configureLibrary({ path: library })
  const epub = state.books.find(book => book.format === 'epub')!
  const pdf = state.books.find(book => book.format === 'pdf')!
  const txt = state.books.find(book => book.format === 'txt')!

  const epubCover = await api.cover({ bookId: epub.id })
  assert.equal(epubCover.contentType, 'image/png')
  assert.deepEqual(epubCover.bytes, PNG)

  const pdfCover = await api.cover({ bookId: pdf.id })
  assert.equal(pdfCover.contentType, 'image/png')
  assert.equal(pdfCover.bytes.subarray(0, 4).toString('hex'), '89504e47')

  await assert.rejects(() => api.cover({ bookId: txt.id }), /封面/)
})

test('rpc_asset_facade_strips_cache_control', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-cover-'))
  const library = join(root, 'books')
  await mkdir(library, { recursive: true })
  t.after(() => rm(root, { recursive: true, force: true }))
  await makeEpubWithCover(join(library, 'cover.epub'))
  await writeFile(join(library, 'page.pdf'), makePdf('Cover PDF'))
  const api = createReaderApi({ ctx: fakeContext(), dataDir: join(root, 'data') })
  const state = await api.configureLibrary({ path: library })
  const epub = state.books.find(book => book.format === 'epub')!
  const pdf = state.books.find(book => book.format === 'pdf')!

  const cover = await api.cover({ bookId: epub.id, version: 'stale' })
  assert.equal('cacheControl' in cover, false)
  assert.equal(cover.contentType, 'image/png')

  const page = await api.pdfPage({ bookId: pdf.id, page: 1, scale: 0.5, version: 'stale' })
  assert.equal('cacheControl' in page, false)
  assert.equal(page.contentType, 'image/png')

  const doc = await api.epubDocument({ bookId: epub.id, href: 'ch1.xhtml', version: 'stale' })
  assert.equal('cacheControl' in doc, false)
  assert.equal(doc.contentType, 'text/html; charset=utf-8')
  assert.match(doc.html, /Chapter/)

  const asset = await api.epubAsset({ bookId: epub.id, path: 'OEBPS/cover.png', version: 'stale' })
  assert.equal('cacheControl' in asset, false)
  assert.deepEqual(asset.bytes, PNG)
})

test('cover_route_maps_missing_business_and_internal_errors', async () => {
  const routes = createReadingMediaRoutes({} as any)
  const route = routes.find(item => item.path === '/api/dsh-readpilot/cover')!
  assert.ok(route.errorResponse)

  const missing = route.errorResponse(new ReaderError('no-cover', '这本书没有封面'))
  assert.equal(missing.status, 404)
  assert.equal(missing.body, null)

  const unknownBook = route.errorResponse(new ReaderError('book-not-found', '书库中找不到书籍'))
  assert.equal(unknownBook.status, 404)
  assert.equal(unknownBook.body, null)

  const invalid = route.errorResponse(new ReaderError('invalid-path', '路径无效'))
  assert.equal(invalid.status, 400)
  assert.equal(invalid.contentType, 'application/json; charset=utf-8')
  assert.equal((JSON.parse(String(invalid.body)) as any).error.code, 'invalid-path')

  const internal = route.errorResponse(new Error('EACCES: open C:\\secret\\cover.png'))
  assert.equal(internal.status, 500)
  assert.equal(internal.contentType, 'application/json; charset=utf-8')
  const internalBody = JSON.parse(String(internal.body))
  assert.equal(internalBody.error.code, 'media-error')
  assert.doesNotMatch(String(internal.body), /EACCES|secret|cover\.png/i)
})
function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>(done => { resolve = done })
  return { promise, resolve }
}

test('limiter_caps_concurrency', async () => {
  const run = createLimiter(2)
  let active = 0
  let peak = 0
  const gates = [deferred(), deferred(), deferred(), deferred()]
  const tasks = gates.map(gate => run(async () => {
    active += 1
    peak = Math.max(peak, active)
    await gate.promise
    active -= 1
    return true
  }))

  await new Promise(resolve => setTimeout(resolve, 0))
  assert.equal(peak, 2)
  assert.equal(active, 2)

  for (const gate of gates) gate.resolve()
  assert.deepEqual(await Promise.all(tasks), [true, true, true, true])
  assert.equal(peak, 2)
  assert.equal(active, 0)
})

test('limiter_releases_slot_after_failure', async () => {
  const run = createLimiter(1)
  await assert.rejects(() => run(async () => { throw new Error('boom') }), /boom/)
  assert.equal(await run(async () => 'next'), 'next')
})
