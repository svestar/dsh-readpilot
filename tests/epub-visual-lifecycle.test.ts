import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import JSZip from 'jszip'
import { createEpubArchive } from '../src/host/modules/reading/visual/epub/archive.ts'
import { createEpubDocument } from '../src/host/modules/reading/visual/epub/document.ts'
import { createEpubAsset } from '../src/host/modules/reading/visual/epub/asset.ts'
import { createReadingAssets } from '../src/host/modules/reading/assets.ts'
import { createReadingMediaRoutes } from '../src/host/modules/reading/media.ts'
import { registerHttp } from '../src/host/http.ts'
import { contentKeyFor } from '../src/host/modules/library/book.ts'
import { makePdf } from './support/api-helpers.ts'

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=',
  'base64',
)

interface EpubOptions { title?: string; body?: string; pic?: Buffer }

async function tempDir(t: any): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-epub-lifecycle-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  return root
}

async function makeEpub(filePath: string, options: EpubOptions = {}): Promise<void> {
  const { title = 'Test Book', body = '', pic = PNG } = options
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip')
  zip.file('META-INF/container.xml', `<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`)
  zip.file('OEBPS/content.opf', `<?xml version="1.0"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>${title}</dc:title><dc:creator>Test Author</dc:creator><meta name="cover" content="cover-img"/>
  </metadata>
  <manifest>
    <item id="ch1" href="ch1.xhtml" media-type="application/xhtml+xml"/>
    <item id="css" href="style.css" media-type="text/css"/>
    <item id="img" href="pic.png" media-type="image/png"/><item id="cover-img" href="cover.png" media-type="image/png"/>
  </manifest>
  <spine><itemref idref="ch1"/></spine>
</package>`)
  zip.file('OEBPS/ch1.xhtml', `<!DOCTYPE html><html><head><link rel="stylesheet" href="style.css"/></head><body><h1>Chapter</h1>${body}</body></html>`)
  zip.file('OEBPS/style.css', 'body{background:url(pic.png)}')
  zip.file('OEBPS/pic.png', pic)
  zip.file('OEBPS/cover.png', PNG)
  await writeFile(filePath, await zip.generateAsync({ type: 'nodebuffer' }))
}

function routeFetch(routes: readonly any[], path: string) {
  let entry: any
  registerHttp({
    inject(_names: string[], callback: (scope: any) => unknown) {
      callback({
        effect(callback: () => unknown) {
          callback()
          return () => {}
        },
        connection: {
          fetch: {
            register(route: any) {
              if (route.path === path) entry = route
              return async () => {}
            },
          },
        },
      })
    },
  }, { router: { handle: async () => null }, mediaRoutes: routes } as any)
  return (url: string) => entry.fetch(new Request(url))
}

test('epub_visual_prepare_keeps_extracted_content_and_meta_from_same_snapshot', async t => {
  const root = await tempDir(t)
  const filePath = join(root, 'book.epub')
  await makeEpub(filePath, { title: 'V1', body: '<p>V1-BODY</p>' })
  const first = await stat(filePath)
  const v1Key = await contentKeyFor(filePath, first.size, 'epub')
  let mutations = 0
  const archive = createEpubArchive({
    dataDir: join(root, 'data'),
    openZip: async (_path, bytes) => {
      const zip = await JSZip.loadAsync(bytes)
      if (mutations === 0) {
        mutations += 1
        await makeEpub(filePath, { title: 'V2', body: '<p>V2-BODY</p>' })
      }
      return zip
    },
  })
  const latest = await archive.prepare({ bookId: 'book1', filePath })
  assert.equal(mutations, 1)
  assert.equal(latest.title, 'V2')
  const doc = await createEpubDocument(archive)({
    bookId: 'book1', filePath, href: 'ch1.xhtml', assetBase: '/api/x/asset', docBase: '/api/x/doc',
    expectedVersion: v1Key,
  })
  assert.ok(doc.html.includes('V1-BODY'))
  assert.ok(!doc.html.includes('V2-BODY'))
  const asset = await createEpubAsset(archive).readAsset({
    bookId: 'book1', filePath, path: 'OEBPS/pic.png', expectedVersion: v1Key,
  })
  assert.deepEqual(Buffer.from(asset.bytes), PNG)
})

test('epub_visual_prepare_lease_protects_ready_version_before_read', async t => {
  const root = await tempDir(t)
  const filePath = join(root, 'book.epub')
  await makeEpub(filePath, { title: 'V1', body: '<p>V1-BODY</p>' })
  const archive = createEpubArchive({ dataDir: join(root, 'data') })
  const first = await archive.prepare({ bookId: 'book1', filePath })
  const old = new Date('2020-01-01T00:00:00Z')
  await utimes(first.root, old, old)
  let switched = false
  const wrapped = {
    ...archive,
    async prepare(request: any) {
      const prepared = await archive.prepare(request)
      if (!switched) {
        switched = true
        await makeEpub(filePath, { title: 'V2', body: '<p>V2-BODY</p>' })
        await archive.prepare({ bookId: 'book1', filePath })
        await makeEpub(filePath, { title: 'V3', body: '<p>V3-BODY</p>' })
        await archive.prepare({ bookId: 'book1', filePath })
      }
      return prepared
    },
  }
  const doc = await createEpubDocument(wrapped)({
    bookId: 'book1', filePath, href: 'ch1.xhtml', assetBase: '/api/x/asset', docBase: '/api/x/doc',
  })
  assert.equal(switched, true)
  assert.ok(doc.html.includes('V1-BODY'))
  await archive.prepare({ bookId: 'book1', filePath })
  assert.ok(!existsSync(first.root), 'released lease lets prune collect the old version')
})

test('epub_visual_prune_rechecks_hold_before_delete', async t => {
  const root = await tempDir(t)
  const filePath = join(root, 'book.epub')
  const dataDir = join(root, 'data')
  let archive!: ReturnType<typeof createEpubArchive>
  let heldRelease: (() => void) | undefined
  const removed: string[] = []
  archive = createEpubArchive({
    dataDir,
    removeDir: async path => {
      removed.push(path)
      if (path === second.root && !heldRelease) heldRelease = archive.acquire('book1', first.root)
      await rm(path, { recursive: true, force: true })
    },
  })
  await makeEpub(filePath, { title: 'V1' })
  const first = await archive.prepare({ bookId: 'book1', filePath, hold: true })
  await utimes(first.root, new Date('2020-01-01T00:00:00Z'), new Date('2020-01-01T00:00:00Z'))
  await makeEpub(filePath, { title: 'V2' })
  const second = await archive.prepare({ bookId: 'book1', filePath, hold: true })
  await utimes(second.root, new Date('2020-01-02T00:00:00Z'), new Date('2020-01-02T00:00:00Z'))
  await makeEpub(filePath, { title: 'V3' })
  const third = await archive.prepare({ bookId: 'book1', filePath, hold: true })
  await utimes(third.root, new Date('2020-01-03T00:00:00Z'), new Date('2020-01-03T00:00:00Z'))
  first.release?.()
  second.release?.()
  third.release?.()
  await makeEpub(filePath, { title: 'V4' })
  const fourth = await archive.prepare({ bookId: 'book1', filePath })
  assert.deepEqual(removed, [second.root])
  assert.ok(existsSync(first.root), 'hold acquired during prune must survive the delete pass')
  assert.ok(!existsSync(second.root))
  assert.equal((await readdir(join(dataDir, 'assets', 'book1'))).filter(name => !name.startsWith('.')).length, 3)
  heldRelease?.()
  await archive.prepare({ bookId: 'book1', filePath })
  assert.ok(!existsSync(first.root))
  assert.ok(existsSync(third.root))
  assert.ok(existsSync(fourth.root))
})

test('epub_visual_three_version_concurrent_reads_hold_leases', async t => {
  const root = await tempDir(t)
  const filePath = join(root, 'book.epub')
  const archive = createEpubArchive({ dataDir: join(root, 'data') })
  await makeEpub(filePath, { title: 'V1', body: '<p>V1-BODY</p>' })
  const first = await archive.prepare({ bookId: 'book1', filePath, hold: true })
  await utimes(first.root, new Date('2020-01-01T00:00:00Z'), new Date('2020-01-01T00:00:00Z'))
  await makeEpub(filePath, { title: 'V2', body: '<p>V2-BODY</p>' })
  const second = await archive.prepare({ bookId: 'book1', filePath, hold: true })
  await utimes(second.root, new Date('2020-01-02T00:00:00Z'), new Date('2020-01-02T00:00:00Z'))
  await makeEpub(filePath, { title: 'V3', body: '<p>V3-BODY</p>' })
  const third = await archive.prepare({ bookId: 'book1', filePath, hold: true })
  await utimes(third.root, new Date('2020-01-03T00:00:00Z'), new Date('2020-01-03T00:00:00Z'))
  // 释放构造阶段的租约，由读取路径自行取得租约。
  first.release?.()
  second.release?.()
  third.release?.()
  let entered = 0
  let allEntered!: () => void
  const allRead = new Promise<void>(resolve => { allEntered = resolve })
  let releaseReads!: () => void
  const readGate = new Promise<void>(resolve => { releaseReads = resolve })
  const document = createEpubDocument(archive, async path => {
    const text = await readFile(path, 'utf8')
    entered += 1
    if (entered === 3) allEntered()
    await readGate
    return text
  })
  const versions = [first, second, third]
  const reads = versions.map(version => document({
    bookId: 'book1', filePath, href: 'ch1.xhtml', assetBase: '/api/x/asset', docBase: '/api/x/doc',
    expectedVersion: version.sourceKey,
  }))
  await allRead
  await makeEpub(filePath, { title: 'V4', body: '<p>V4-BODY</p>' })
  const fourth = await archive.prepare({ bookId: 'book1', filePath })
  for (const version of versions) assert.ok(existsSync(version.root), 'held version survives concurrent prune')
  releaseReads()
  const documents = await Promise.all(reads)
  assert.ok(documents[0].html.includes('V1-BODY'))
  assert.ok(documents[1].html.includes('V2-BODY'))
  assert.ok(documents[2].html.includes('V3-BODY'))
  await archive.prepare({ bookId: 'book1', filePath })
  assert.ok(!existsSync(first.root))
  assert.ok(!existsSync(second.root))
  assert.ok(existsSync(third.root))
  assert.ok(existsSync(fourth.root))
})

test('epub_visual_failed_prepare_limits_published_versions', async t => {
  const root = await tempDir(t)
  const filePath = join(root, 'book.epub')
  const dataDir = join(root, 'data')
  await makeEpub(filePath, { title: 'V0' })
  let builds = 0
  const archive = createEpubArchive({
    dataDir,
    openZip: async (path, bytes) => {
      const zip = await JSZip.loadAsync(bytes)
      builds += 1
      await makeEpub(path, { title: `T${builds}`, body: `<p>B${builds}</p>` })
      return zip
    },
  })
  await assert.rejects(() => archive.prepare({ bookId: 'book1', filePath }), /持续变化/)
  assert.ok(builds >= 2 && builds <= 5)
  const base = join(dataDir, 'assets', 'book1')
  const entries = await readdir(base)
  assert.ok(entries.filter(name => !name.startsWith('.')).length <= 2)
  assert.deepEqual(entries.filter(name => name.startsWith('.build-')), [])
})

test('epub_visual_treats_corrupt_meta_paths_as_incomplete', async t => {
  const root = await tempDir(t)
  const filePath = join(root, 'book.epub')
  await makeEpub(filePath, { title: 'V1', body: '<p>V1-BODY</p>' })
  const visual = createEpubArchive({ dataDir: join(root, 'data') })
  const first = await visual.prepare({ bookId: 'book1', filePath })
  await writeFile(join(first.root, 'meta.json'), JSON.stringify({
    metaVersion: 2,
    sourceKey: first.sourceKey, sourceMtimeMs: first.sourceMtimeMs, sourceSize: first.sourceSize,
    title: first.title, author: first.author, opfPath: 'OEBPS/content.opf', opfDir: '.',
    coverPath: null, spine: [{ id: 'ch1', href: '../escape.xhtml' }],
  }))
  const healed = await visual.prepare({ bookId: 'book1', filePath })
  const doc = await createEpubDocument(visual)({
    bookId: 'book1', filePath, href: 'ch1.xhtml', assetBase: '/api/x/asset', docBase: '/api/x/doc',
  })
  assert.equal(healed.opfDir, 'OEBPS')
  assert.ok(doc.html.includes('V1-BODY'))
})

test('epub_fallback_version_disables_immutable_cache_headers', async t => {
  const root = await tempDir(t)
  const filePath = join(root, 'book.epub')
  await makeEpub(filePath, { title: 'V1', body: '<p>V1-BODY</p>' })
  const book: any = { id: 'book1', title: 'Book', path: filePath, format: 'epub', supported: true, size: 0, mtimeMs: 0, contentKey: '' }
  const sync = async () => {
    const info = await stat(filePath)
    book.size = info.size
    book.mtimeMs = info.mtimeMs
    book.contentKey = await contentKeyFor(filePath, info.size, 'epub')
  }
  await sync()
  const v1Key = book.contentKey
  const assets = createReadingAssets({
    dataDir: join(root, 'data'),
    resolveBook: async () => book,
    currentSettings: async () => ({} as any),
  })
  const routes = createReadingMediaRoutes(assets as any)
  const doc = routeFetch(routes, '/api/dsh-readpilot/epub-doc')
  const asset = routeFetch(routes, '/api/dsh-readpilot/epub-asset')
  const docUrl = (key: string) => `http://x/api/dsh-readpilot/epub-doc?bookId=book1&href=ch1.xhtml&v=${encodeURIComponent(key)}`
  const assetUrl = (key: string) => `http://x/api/dsh-readpilot/epub-asset?bookId=book1&path=OEBPS%2Fstyle.css&v=${encodeURIComponent(key)}`
  const v1 = await doc(docUrl(v1Key))
  assert.equal(v1.status, 200)
  assert.match(v1.headers.get('cache-control') ?? '', /immutable/)
  await makeEpub(filePath, { title: 'V2', body: '<p>V2-BODY</p>' })
  await sync()
  const v2Key = book.contentKey
  await doc(docUrl(v2Key))
  await makeEpub(filePath, { title: 'V3', body: '<p>V3-BODY</p>' })
  await sync()
  const current = await doc(docUrl(book.contentKey))
  assert.match(current.headers.get('cache-control') ?? '', /immutable/)
  assert.ok((await current.text()).includes('V3-BODY'))
  const retained = await doc(docUrl(v2Key))
  assert.match(retained.headers.get('cache-control') ?? '', /immutable/)
  assert.ok((await retained.text()).includes('V2-BODY'))
  const fallback = await doc(docUrl(v1Key))
  assert.equal(fallback.status, 200)
  assert.equal(fallback.headers.get('cache-control'), 'no-store')
  assert.ok((await fallback.text()).includes('V3-BODY'))
  const freshAsset = await asset(assetUrl(book.contentKey))
  assert.match(freshAsset.headers.get('cache-control') ?? '', /immutable/)
  const staleAsset = await asset(assetUrl(v1Key))
  assert.equal(staleAsset.status, 200)
  assert.equal(staleAsset.headers.get('cache-control'), 'no-store')
  assert.ok(new TextDecoder().decode(new Uint8Array(await staleAsset.arrayBuffer())).includes(`v=${book.contentKey}`))
})

test('media_routes_disable_immutable_for_stale_cover_and_pdf_version', async t => {
  const root = await tempDir(t)
  const epubPath = join(root, 'cover.epub')
  await makeEpub(epubPath)
  const pdfPath = join(root, 'doc.pdf')
  await writeFile(pdfPath, makePdf('Cover'))
  const books = new Map<string, any>([
    ['epub1', { id: 'epub1', title: 'E', path: epubPath, format: 'epub', supported: true, size: 1, mtimeMs: 12345, contentKey: 'key-epub' }],
    ['pdf1', { id: 'pdf1', title: 'P', path: pdfPath, format: 'pdf', supported: true, size: 1, mtimeMs: 12345, contentKey: 'key-pdf' }],
  ])
  const assets = createReadingAssets({
    dataDir: join(root, 'data'),
    resolveBook: async (bookId: any) => books.get(bookId) as any,
    currentSettings: async () => ({ libraryDir: root } as any),
  })
  const routes = createReadingMediaRoutes(assets as any)
  const cover = routeFetch(routes, '/api/dsh-readpilot/cover')
  const page = routeFetch(routes, '/api/dsh-readpilot/pdf-page')
  const freshCover = await cover('http://x/api/dsh-readpilot/cover?bookId=epub1&v=key-epub')
  assert.equal(freshCover.status, 200)
  assert.match(freshCover.headers.get('cache-control') ?? '', /immutable/)
  assert.deepEqual(Buffer.from(await freshCover.arrayBuffer()), PNG)
  const staleCover = await cover('http://x/api/dsh-readpilot/cover?bookId=epub1&v=stale')
  assert.equal(staleCover.status, 200)
  assert.equal(staleCover.headers.get('cache-control'), 'no-store')
  const stalePdfCover = await cover('http://x/api/dsh-readpilot/cover?bookId=pdf1&v=stale')
  assert.equal(stalePdfCover.status, 200)
  assert.equal(stalePdfCover.headers.get('cache-control'), 'no-store')
  const freshPage = await page('http://x/api/dsh-readpilot/pdf-page?bookId=pdf1&page=1&scale=0.5&v=key-pdf')
  assert.equal(freshPage.status, 200)
  assert.match(freshPage.headers.get('cache-control') ?? '', /immutable/)
  const stalePage = await page('http://x/api/dsh-readpilot/pdf-page?bookId=pdf1&page=1&scale=0.5&v=stale')
  assert.equal(stalePage.status, 200)
  assert.equal(stalePage.headers.get('cache-control'), 'no-store')
})
