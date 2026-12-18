import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import JSZip from 'jszip'
import { createEpubVisual } from '../src/host/modules/reading/visual/epub/index.ts'
import { createEpubArchive } from '../src/host/modules/reading/visual/epub/archive.ts'
import { createEpubDocument } from '../src/host/modules/reading/visual/epub/document.ts'

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=',
  'base64',
)

async function tempDir(t: any): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-epub-safety-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  return root
}

async function makeEpub(
  filePath: string,
  { title = 'Test Book', body = '', store = false }: { title?: string; body?: string; store?: boolean } = {},
): Promise<void> {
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
    <item id="img" href="pic.png" media-type="image/png"/><item id="cover-img" href="cover.png" media-type="image/png"/>
  </manifest>
  <spine><itemref idref="ch1"/></spine>
</package>`)
  zip.file('OEBPS/ch1.xhtml', `<!DOCTYPE html><html><head></head><body><h1>Chapter</h1>${body}</body></html>`)
  zip.file('OEBPS/pic.png', PNG)
  zip.file('OEBPS/cover.png', PNG)
  await writeFile(filePath, await zip.generateAsync({
    type: 'nodebuffer',
    ...(store ? { compression: 'STORE' } : {}),
  }))
}

test('epub_visual_legacy_meta_rebuild', async t => {
  const root = await tempDir(t)
  const filePath = join(root, 'book.epub')
  await makeEpub(filePath, { title: 'Fresh Title', body: '<p>FRESH-BODY</p>' })
  const visual = createEpubVisual({ dataDir: join(root, 'data') })
  const first = await visual.prepare({ bookId: 'book1', filePath })
  const metaPath = join(first.root, 'meta.json')
  const legacy = JSON.parse(await readFile(metaPath, 'utf8'))
  assert.equal(legacy.metaVersion, 2)
  delete legacy.metaVersion
  legacy.title = 'Legacy Title'
  await writeFile(metaPath, JSON.stringify(legacy), 'utf8')
  await writeFile(
    join(first.root, 'files', 'OEBPS', 'ch1.xhtml'),
    '<html><body><p>STALE-BODY</p></body></html>',
    'utf8',
  )
  const rebuilt = await visual.prepare({ bookId: 'book1', filePath })
  assert.equal(rebuilt.title, 'Fresh Title')
  const doc = await visual.readDocument({
    bookId: 'book1', filePath, href: 'ch1.xhtml', assetBase: '/api/x/asset', docBase: '/api/x/doc',
  })
  assert.ok(doc.html.includes('FRESH-BODY'))
  assert.ok(!doc.html.includes('STALE-BODY'))
  const meta = JSON.parse(await readFile(join(rebuilt.root, 'meta.json'), 'utf8'))
  assert.equal(meta.metaVersion, 2)
  assert.equal(meta.sourceKey, first.sourceKey)
})

test('epub_visual_legacy_version_ignored', async t => {
  const root = await tempDir(t)
  const filePath = join(root, 'book.epub')
  await makeEpub(filePath, { title: 'Current Title', body: '<p>CURRENT-BODY</p>' })
  const dataDir = join(root, 'data')
  const staleKey = 'a'.repeat(64)
  const legacyRoot = join(dataDir, 'assets', 'book1', 'legacy-version')
  await mkdir(join(legacyRoot, 'files', 'OEBPS'), { recursive: true })
  await writeFile(join(legacyRoot, 'files', 'OEBPS', 'content.opf'), '<package/>')
  await writeFile(join(legacyRoot, 'files', 'OEBPS', 'ch1.xhtml'), '<p>LEGACY-BODY</p>')
  await writeFile(join(legacyRoot, 'meta.json'), JSON.stringify({
    sourceKey: staleKey, sourceMtimeMs: 1, sourceSize: 1, title: 'Legacy Title', author: 'Old',
    opfPath: 'OEBPS/content.opf', opfDir: 'OEBPS', coverPath: null, spine: [{ id: 'ch1', href: 'ch1.xhtml' }],
  }))
  const archive = createEpubArchive({ dataDir })
  const prepared = await archive.prepare({ bookId: 'book1', filePath, version: staleKey })
  assert.equal(prepared.fallback, true)
  assert.notEqual(prepared.root, legacyRoot)
  assert.equal(prepared.title, 'Current Title')
  const meta = JSON.parse(await readFile(join(prepared.root, 'meta.json'), 'utf8'))
  assert.equal(meta.metaVersion, 2)
  const doc = await createEpubDocument(archive)({
    bookId: 'book1', filePath, href: 'ch1.xhtml', assetBase: '/api/x/asset', docBase: '/api/x/doc',
  })
  assert.ok(doc.html.includes('CURRENT-BODY'))
})

test('epub_visual_prepare_lease_root', { timeout: 5000 }, async t => {
  const root = await tempDir(t)
  const filePath = join(root, 'book.epub')
  let pauseRoot: string | undefined
  let entered!: () => void
  const enteredP = new Promise<void>(resolve => { entered = resolve })
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  const archive = createEpubArchive({
    dataDir: join(root, 'data'),
    beforeAcquire: async ({ root: candidate }) => {
      if (pauseRoot && candidate === pauseRoot) {
        entered()
        await gate
      }
    },
  })
  await makeEpub(filePath, { title: 'V1', body: '<p>V1-BODY</p>' })
  const first = await archive.prepare({ bookId: 'book1', filePath })
  await utimes(first.root, new Date('2020-01-01T00:00:00Z'), new Date('2020-01-01T00:00:00Z'))
  await makeEpub(filePath, { title: 'V2', body: '<p>V2-BODY</p>' })
  const second = await archive.prepare({ bookId: 'book1', filePath })
  await utimes(second.root, new Date('2020-01-02T00:00:00Z'), new Date('2020-01-02T00:00:00Z'))
  pauseRoot = second.root
  const pending = archive.prepare({ bookId: 'book1', filePath, hold: true })
  await enteredP
  await makeEpub(filePath, { title: 'V3', body: '<p>V3-BODY</p>' })
  const third = await archive.prepare({ bookId: 'book1', filePath })
  await makeEpub(filePath, { title: 'V4', body: '<p>V4-BODY</p>' })
  const fourth = await archive.prepare({ bookId: 'book1', filePath })
  assert.ok(!existsSync(second.root), 'newer versions prune the verified root')
  release()
  const prepared = await pending
  assert.ok(existsSync(prepared.root), 'prepare must not return a pruned root')
  assert.equal(prepared.title, 'V4')
  assert.notEqual(prepared.root, second.root)
  prepared.release?.()
  assert.ok(existsSync(third.root))
  assert.ok(existsSync(fourth.root))
})

test('epub_visual_same_timestamp_change', async t => {
  const root = await tempDir(t)
  const filePath = join(root, 'book.epub')
  const fixed = new Date('2020-01-01T00:00:00Z')
  await makeEpub(filePath, { title: 'V1', body: '<p>V1-BODY</p>', store: true })
  await utimes(filePath, fixed, fixed)
  let mutated = false
  const archive = createEpubArchive({
    dataDir: join(root, 'data'),
    openZip: async (_path, bytes) => {
      const zip = await JSZip.loadAsync(bytes)
      if (!mutated) {
        mutated = true
        await makeEpub(filePath, { title: 'V2', body: '<p>V2-BODY</p>', store: true })
        await utimes(filePath, fixed, fixed)
      }
      return zip
    },
  })
  const prepared = await archive.prepare({ bookId: 'book1', filePath })
  assert.equal(mutated, true)
  assert.equal(prepared.title, 'V2')
  const doc = await createEpubDocument(archive)({
    bookId: 'book1', filePath, href: 'ch1.xhtml', assetBase: '/api/x/asset', docBase: '/api/x/doc',
  })
  assert.ok(doc.html.includes('V2-BODY'))
  assert.ok(!doc.html.includes('V1-BODY'))
})
