import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, readFile, rm, stat, unlink, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { crc32 } from 'node:zlib'
import JSZip from 'jszip'
import { createEpubVisual } from '../src/host/modules/reading/visual/epub/index.ts'
import { createEpubArchive } from '../src/host/modules/reading/visual/epub/archive.ts'
import { createEpubDocument } from '../src/host/modules/reading/visual/epub/document.ts'
import { createEpubAsset } from '../src/host/modules/reading/visual/epub/asset.ts'
import { createReadingAssets } from '../src/host/modules/reading/assets.ts'
import { createReadingMediaRoutes } from '../src/host/modules/reading/media.ts'
import { contentKeyFor, scanLibrary } from '../src/host/modules/library/book.ts'

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=',
  'base64',
)

interface EpubOptions {
  body?: string
  title?: string
  pic?: Buffer
  store?: boolean
}

async function tempDir(t: any): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-epub-versions-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  return root
}

function bookEntries(options: EpubOptions) {
  return {
    title: options.title ?? 'Test Book',
    body: options.body ?? '',
    pic: options.pic ?? PNG,
  }
}

async function buildZip(options: EpubOptions): Promise<JSZip> {
  const { title, body, pic } = bookEntries(options)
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
  return zip
}

async function makeEpub(filePath: string, options: EpubOptions = {}): Promise<void> {
  const zip = await buildZip(options)
  await writeFile(filePath, await zip.generateAsync({
    type: 'nodebuffer',
    ...(options.store ? { compression: 'STORE' } : {}),
  }))
}

async function makeLargeEpub(filePath: string): Promise<Buffer> {
  const zip = await buildZip({})
  const pad = (prefix: string, count: number) => {
    for (let index = 0; index < count; index += 1) {
      zip.file(`OEBPS/${prefix}/${'p'.repeat(120)}${String(index).padStart(4, '0')}`, '')
    }
  }
  pad('before', 450)
  zip.file('OEBPS/mid.bin', Buffer.alloc(512, 'A'))
  pad('after', 450)
  const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'STORE' })
  await writeFile(filePath, buffer)
  return buffer
}

function patchStoredZipEntry(source: Buffer, name: string, from: Buffer, to: Buffer): Buffer {
  const result = Buffer.from(source)
  const offset = source.indexOf(from)
  assert.ok(offset > 0, 'zip entry payload not found')
  to.copy(result, offset)
  const crc = crc32(to)
  const eocd = source.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  let position = source.readUInt32LE(eocd + 16)
  const targetName = Buffer.from(name)
  while (position < eocd) {
    assert.equal(source.readUInt32LE(position), 0x02014b50)
    const nameLength = source.readUInt16LE(position + 28)
    if (source.subarray(position + 46, position + 46 + nameLength).equals(targetName)) {
      const local = source.readUInt32LE(position + 42)
      assert.equal(source.readUInt32LE(local), 0x04034b50)
      const dataStart = local + 30 + source.readUInt16LE(local + 26) + source.readUInt16LE(local + 28)
      assert.equal(dataStart, offset)
      result.writeUInt32LE(crc, local + 14)
      result.writeUInt32LE(crc, position + 16)
      return result
    }
    position += 46 + nameLength + source.readUInt16LE(position + 30) + source.readUInt16LE(position + 32)
  }
  throw new Error(`zip entry not found: ${name}`)
}

test('epub_visual_prepare_heals_incomplete_version', async t => {
  for (const missing of ['OEBPS/content.opf', 'OEBPS/ch1.xhtml']) {
    const root = await tempDir(t)
    const filePath = join(root, 'book.epub')
    await makeEpub(filePath)
    const visual = createEpubVisual({ dataDir: join(root, 'data') })
    await visual.prepare({ bookId: 'book1', filePath })
    const base = join(root, 'data', 'assets', 'book1')
    const versionDir = (await readdir(base)).find(name => !name.startsWith('.'))!
    await unlink(join(base, versionDir, 'files', missing))
    const meta = await visual.prepare({ bookId: 'book1', filePath })
    assert.equal(meta.opfPath, 'OEBPS/content.opf')
    const doc = await visual.readDocument({
      bookId: 'book1', filePath, href: 'ch1.xhtml', assetBase: '/api/x/asset', docBase: '/api/x/doc',
    })
    assert.ok(doc.html.includes('Chapter'))
    const asset = await visual.readAsset({ bookId: 'book1', filePath, path: 'OEBPS/pic.png' })
    assert.deepEqual(asset.bytes, PNG)
  }
})

test('epub_visual_read_document_pins_prepared_version', async t => {
  const root = await tempDir(t)
  const filePath = join(root, 'book.epub')
  await makeEpub(filePath, { body: '<p>OLD-MARK</p>' })
  const archive = createEpubArchive({ dataDir: join(root, 'data') })
  await archive.prepare({ bookId: 'book1', filePath })
  let switched = false
  const wrapped = {
    ...archive,
    async prepare(request: any) {
      const prepared = await archive.prepare(request)
      if (!switched) {
        switched = true
        await makeEpub(filePath, { body: '<p>NEW-MARK</p>', title: 'Second Title' })
        const newer = await archive.prepare({ bookId: 'book1', filePath })
        assert.equal(newer.title, 'Second Title')
      }
      return prepared
    },
  }
  const doc = await createEpubDocument(wrapped)({
    bookId: 'book1', filePath, href: 'ch1.xhtml', assetBase: '/api/x/asset', docBase: '/api/x/doc',
  })
  assert.equal(switched, true)
  assert.ok(doc.html.includes('OLD-MARK'))
  assert.ok(!doc.html.includes('NEW-MARK'))
})

test('epub_visual_read_asset_pins_prepared_version', async t => {
  const root = await tempDir(t)
  const filePath = join(root, 'book.epub')
  await makeEpub(filePath, { pic: Buffer.from('old-image') })
  const archive = createEpubArchive({ dataDir: join(root, 'data') })
  await archive.prepare({ bookId: 'book1', filePath })
  let switched = false
  const wrapped = {
    ...archive,
    async prepare(request: any) {
      const prepared = await archive.prepare(request)
      if (!switched) {
        switched = true
        await makeEpub(filePath, { pic: Buffer.from('new-image'), title: 'Second Title' })
        const newer = await archive.prepare({ bookId: 'book1', filePath })
        assert.equal(newer.title, 'Second Title')
      }
      return prepared
    },
  }
  const result = await createEpubAsset(wrapped).readAsset({
    bookId: 'book1', filePath, path: 'OEBPS/pic.png',
  })
  assert.equal(switched, true)
  assert.deepEqual(Buffer.from(result.bytes), Buffer.from('old-image'))
})

test('epub_visual_stale_version_url_reads_matching_version', async t => {
  const root = await tempDir(t)
  const filePath = join(root, 'book.epub')
  await makeEpub(filePath, { body: '<p>V1-BODY</p>', title: 'Volume One' })
  const firstInfo = await stat(filePath)
  const book: any = {
    id: 'book1', title: 'Book', path: filePath, format: 'epub', supported: true,
    size: firstInfo.size, mtimeMs: firstInfo.mtimeMs,
    contentKey: await contentKeyFor(filePath, firstInfo.size, 'epub'),
  }
  const oldKey = book.contentKey
  const assets = createReadingAssets({
    dataDir: join(root, 'data'),
    resolveBook: async () => book,
    currentSettings: async () => ({} as any),
  })
  const routes = createReadingMediaRoutes({
    epubDocument: assets.epubDocument,
    epubAsset: assets.epubAsset,
  } as any)
  const docRoute = routes.find(route => route.path === '/api/dsh-readpilot/epub-doc')!
  const assetRoute = routes.find(route => route.path === '/api/dsh-readpilot/epub-asset')!
  const oldDocUrl = `http://x/api/dsh-readpilot/epub-doc?bookId=book1&href=ch1.xhtml&v=${encodeURIComponent(oldKey)}`
  const oldAssetUrl = `http://x/api/dsh-readpilot/epub-asset?bookId=book1&path=OEBPS%2Fstyle.css&v=${encodeURIComponent(oldKey)}`
  assert.ok(String((await docRoute.load(new URL(oldDocUrl)))!.body).includes('V1-BODY'))
  assert.ok(new TextDecoder().decode((await assetRoute.load(new URL(oldAssetUrl)))!.body as Uint8Array).includes(`v=${oldKey}`))

  await makeEpub(filePath, { body: '<p>V2-BODY</p>', title: 'Volume Two' })
  const secondInfo = await stat(filePath)
  book.size = secondInfo.size
  book.mtimeMs = secondInfo.mtimeMs
  book.contentKey = await contentKeyFor(filePath, secondInfo.size, 'epub')
  const newUrl = `http://x/api/dsh-readpilot/epub-doc?bookId=book1&href=ch1.xhtml&v=${encodeURIComponent(book.contentKey)}`
  assert.ok(String((await docRoute.load(new URL(newUrl)))!.body).includes('V2-BODY'))
  const retained = await docRoute.load(new URL(oldDocUrl))
  assert.ok(String(retained!.body).includes('V1-BODY'))
  assert.ok(new TextDecoder().decode((await assetRoute.load(new URL(`http://x/api/dsh-readpilot/epub-asset?bookId=book1&path=OEBPS%2Fstyle.css&v=${encodeURIComponent(book.contentKey)}`)))!.body as Uint8Array).includes(`v=${book.contentKey}`))
})

test('epub_visual_retains_recent_versions_and_prunes_old', async t => {
  const root = await tempDir(t)
  const filePath = join(root, 'book.epub')
  const dataDir = join(root, 'data')
  await makeEpub(filePath, { title: 'V1' })
  const visual = createEpubVisual({ dataDir })
  const first = await visual.prepare({ bookId: 'book1', filePath })
  const old = new Date('2020-01-01T00:00:00Z')
  await utimes(first.root, old, old)
  await makeEpub(filePath, { title: 'V2' })
  const second = await visual.prepare({ bookId: 'book1', filePath })
  assert.notEqual(second.root, first.root)
  await makeEpub(filePath, { title: 'V3' })
  const third = await visual.prepare({ bookId: 'book1', filePath })
  const base = join(dataDir, 'assets', 'book1')
  const dirs = (await readdir(base)).filter(name => !name.startsWith('.'))
  assert.equal(dirs.length, 2)
  assert.ok(existsSync(third.root))
  assert.ok(existsSync(second.root))
  assert.ok(!existsSync(first.root))
})

test('epub_visual_read_lease_protects_version_from_prune', async t => {
  const root = await tempDir(t)
  const filePath = join(root, 'book.epub')
  await makeEpub(filePath, { title: 'V1', body: '<p>V1-BODY</p>' })
  const archive = createEpubArchive({ dataDir: join(root, 'data') })
  const first = await archive.prepare({ bookId: 'book1', filePath })
  const old = new Date('2020-01-01T00:00:00Z')
  await utimes(first.root, old, old)
  let releaseRead!: () => void
  const readGate = new Promise<void>(resolve => { releaseRead = resolve })
  let enteredRead!: () => void
  const readEntered = new Promise<void>(resolve => { enteredRead = resolve })
  const document = createEpubDocument(archive, async path => {
    const text = await readFile(path, 'utf8')
    enteredRead()
    await readGate
    return text
  })
  const reading = document({
    bookId: 'book1', filePath, href: 'ch1.xhtml', assetBase: '/api/x/asset', docBase: '/api/x/doc',
  })
  await readEntered
  await makeEpub(filePath, { title: 'V2' })
  const second = await archive.prepare({ bookId: 'book1', filePath })
  await makeEpub(filePath, { title: 'V3' })
  const third = await archive.prepare({ bookId: 'book1', filePath })
  assert.notEqual(second.root, first.root)
  assert.notEqual(third.root, first.root)
  assert.ok(existsSync(first.root), 'held version must survive prune')
  releaseRead()
  const doc = await reading
  assert.ok(doc.html.includes('V1-BODY'))
  await archive.prepare({ bookId: 'book1', filePath })
  assert.ok(!existsSync(first.root))
})

test('epub_visual_cleans_residual_build_dirs_without_breaking_active_build', async t => {
  const root = await tempDir(t)
  const filePath = join(root, 'book.epub')
  const dataDir = join(root, 'data')
  await makeEpub(filePath, { title: 'V1' })
  const base = join(dataDir, 'assets', 'book1')
  await mkdir(join(base, '.build-crashed'), { recursive: true })
  await writeFile(join(base, '.build-crashed', 'partial'), 'x')
  let builds = 0
  let releaseFirst!: () => void
  const firstGate = new Promise<void>(resolve => { releaseFirst = resolve })
  let firstStarted!: () => void
  const firstOpened = new Promise<void>(resolve => { firstStarted = resolve })
  const archive = createEpubArchive({
    dataDir,
    openZip: async path => {
      builds += 1
      const zip = await JSZip.loadAsync(await readFile(path))
      if (builds === 1) { firstStarted(); await firstGate }
      return zip
    },
  })
  const firstBuild = archive.prepare({ bookId: 'book1', filePath })
  await firstOpened
  const activeBuildDir = (await readdir(base)).find(name => name.startsWith('.build-') && name !== '.build-crashed')!
  assert.ok(activeBuildDir)
  assert.ok(!existsSync(join(base, '.build-crashed')))
  await makeEpub(filePath, { title: 'V2' })
  const second = await archive.prepare({ bookId: 'book1', filePath })
  assert.ok(existsSync(join(base, activeBuildDir)), 'cleanup must skip active build dir')
  releaseFirst()
  const first = await firstBuild
  assert.equal(builds, 2)
  assert.ok(existsSync(second.root))
  assert.equal(first.root, second.root)
  const doc = await createEpubDocument(archive)({
    bookId: 'book1', filePath, href: 'ch1.xhtml', assetBase: '/api/x/asset', docBase: '/api/x/doc',
  })
  assert.ok(doc.html.includes('Chapter'))
  assert.ok(!existsSync(join(base, activeBuildDir)))
  assert.deepEqual((await readdir(base)).filter(name => name.startsWith('.build-')), [])
})

test('epub_full_content_key_detects_middle_changes', async t => {
  const root = await tempDir(t)
  const library = join(root, 'lib')
  await mkdir(library, { recursive: true })
  const filePath = join(library, 'big.epub')
  const size = 256 * 1024
  const original = Buffer.alloc(size, 'a')
  const changed = Buffer.from(original)
  changed.fill('b', 128 * 1024 - 8, 128 * 1024)
  const fixed = new Date('2020-01-01T00:00:00Z')
  await writeFile(filePath, original)
  await utimes(filePath, fixed, fixed)
  const sampledBefore = await contentKeyFor(filePath, size)
  const fullBefore = await contentKeyFor(filePath, size, 'epub')
  const [bookBefore] = await scanLibrary(library)
  await writeFile(filePath, changed)
  await utimes(filePath, fixed, fixed)
  assert.equal(await contentKeyFor(filePath, size), sampledBefore)
  assert.notEqual(await contentKeyFor(filePath, size, 'epub'), fullBefore)
  const [bookAfter] = await scanLibrary(library)
  assert.equal(bookBefore.contentKey, fullBefore)
  assert.notEqual(bookAfter.contentKey, bookBefore.contentKey)
  assert.equal(bookAfter.mtimeMs, bookBefore.mtimeMs)
  assert.equal(bookAfter.size, bookBefore.size)
})

test('epub_visual_rebuilds_when_middle_bytes_change', async t => {
  const root = await tempDir(t)
  const filePath = join(root, 'big.epub')
  const original = await makeLargeEpub(filePath)
  const fixed = new Date('2020-01-01T00:00:00Z')
  await utimes(filePath, fixed, fixed)
  const from = Buffer.alloc(512, 'A')
  const to = Buffer.alloc(512, 'B')
  const changed = patchStoredZipEntry(original, 'OEBPS/mid.bin', from, to)
  const head = 64 * 1024
  assert.deepEqual(changed.subarray(0, head), original.subarray(0, head))
  assert.deepEqual(changed.subarray(changed.length - head), original.subarray(original.length - head))
  const visual = createEpubVisual({ dataDir: join(root, 'data') })
  const before = await visual.prepare({ bookId: 'book1', filePath })
  const sampledBefore = await contentKeyFor(filePath, original.length)
  await writeFile(filePath, changed)
  await utimes(filePath, fixed, fixed)
  assert.equal(await contentKeyFor(filePath, original.length), sampledBefore)
  const after = await visual.prepare({ bookId: 'book1', filePath })
  assert.notEqual(after.root, before.root)
  assert.notEqual(after.sourceKey, before.sourceKey)
  const doc = await visual.readDocument({
    bookId: 'book1', filePath, href: 'ch1.xhtml', assetBase: '/api/x/asset', docBase: '/api/x/doc',
  })
  assert.ok(doc.html.includes('Chapter'))
})
