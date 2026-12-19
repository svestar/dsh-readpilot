import test from 'node:test'
import assert from 'node:assert/strict'
import { access, mkdir, mkdtemp, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createReaderApi } from '../src/host/app.ts'
import { ReaderError } from '../src/host/lib/errors.ts'
import { createPdfPageRenderer } from '../src/host/modules/reading/visual/pdf.ts'
import { parsePdf } from '../src/host/modules/reading/formats/pdf/index.ts'
import { pdfWasmUrl } from '../src/host/modules/reading/visual/pdfjs.ts'
import { pdfPageUrl, visualForChapter } from '../src/client/modules/reader/screen.ts'
import { VisualReader } from '../src/client/modules/reader/VisualReader.ts'
import { useVisual } from '../src/client/modules/reader/use-visual.ts'
import { publishPdfViewport } from '../src/client/modules/reader/pdf-viewport.ts'
import { READER_PALETTES } from '../src/client/lib/preferences.ts'
import { bindSearchRuntime } from './support/search-runtime.ts'
import { bindFakeRuntime, findAll } from './support/vdom.ts'
import { fakeContext, makePdf } from './support/api-helpers.ts'

test('pdf_page_measure_returns_size_without_text', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-pdf-visual-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const filePath = join(root, 'hello.pdf')
  await writeFile(filePath, makePdf('Hello PDF'))
  const renderer = createPdfPageRenderer({ cacheDir: join(root, 'cache') })

  const size = await renderer.measure({ bookId: 'book1', filePath, page: 1, scale: 1 })
  assert.equal(size.pageCount, 1)
  assert.ok(size.width > 0 && size.height > 0)
  // 只量尺寸：不渲染位图，因此也不写页面缓存。
  await assert.rejects(() => access(join(root, 'cache', 'book1', '1@1.png')))

  const page = await renderer.render({ bookId: 'book1', filePath, page: 1, scale: 1 })
  assert.equal(page.width, Math.ceil(size.width))
  assert.equal(page.height, Math.ceil(size.height))
})

test('pdf_page_measure_rejects_out_of_range', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-pdf-visual-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const filePath = join(root, 'hello.pdf')
  await writeFile(filePath, makePdf('Hello PDF'))
  const renderer = createPdfPageRenderer({ cacheDir: join(root, 'cache') })

  await assert.rejects(
    () => renderer.measure({ bookId: 'book1', filePath, page: 2, scale: 1 }),
    /exceeds page count/,
  )
  await assert.rejects(
    () => renderer.measure({ bookId: 'book1', filePath, page: 1, scale: 4 }),
    /scale must be/,
  )
})

test('page_view_size_only_skips_text_items', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-api-'))
  const library = join(root, 'books')
  const data = join(root, 'data')
  await mkdir(library, { recursive: true })
  await writeFile(join(library, 'text.pdf'), makePdf('Hello PDF'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const bookId = state.books[0].id

  const size = await api.pageView({ bookId, page: 1, scale: 1, textItems: false })
  assert.deepEqual(size.textItems, [])
  assert.equal(size.pageCount, 1)
  assert.ok(size.width > 0 && size.height > 0)

  // 省略 textItems 时行为不变：仍渲染页面并返回文本项。
  const full = await api.pageView({ bookId, page: 1, scale: 1 })
  assert.equal(full.width, Math.ceil(size.width))
  assert.ok(full.textItems.some((item: any) => item.text.includes('Hello PDF')))
})

test('render_pdf_page_png', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-pdf-visual-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const filePath = join(root, 'hello.pdf')
  await writeFile(filePath, makePdf('Hello PDF'))
  const renderer = createPdfPageRenderer({ cacheDir: join(root, 'cache') })

  const page = await renderer.render({ bookId: 'book1', filePath, page: 1, scale: 1 })
  assert.equal(page.png.subarray(0, 4).toString('hex'), '89504e47')
  assert.ok(page.width > 0 && page.height > 0)
  assert.equal(page.pageCount, 1)
  assert.ok(page.textItems.some(item => item.text.includes('Hello PDF')))

  const pngPath = join(root, 'cache', 'book1', '1@1.png')
  const first = await stat(pngPath)
  const again = await renderer.render({ bookId: 'book1', filePath, page: 1, scale: 1 })
  const second = await stat(pngPath)
  assert.equal(again.pageCount, 1)
  assert.equal(second.mtimeMs, first.mtimeMs)
  assert.deepEqual(await readFile(pngPath), page.png)
})

test('pdf_document_cache_reloads_when_source_changes', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-pdf-visual-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const filePath = join(root, 'changing.pdf')
  await writeFile(filePath, makePdf('Hello PDF'))
  const renderer = createPdfPageRenderer({ cacheDir: join(root, 'cache') })

  const first = await renderer.render({ bookId: 'book1', filePath, page: 1, scale: 1 })
  assert.equal(first.pageCount, 1)

  await writeFile(filePath, buildOutlinePdf())
  const second = await renderer.render({ bookId: 'book1', filePath, page: 2, scale: 1 })
  assert.equal(second.pageCount, 2)
  assert.ok(second.textItems.some(item => item.text.includes('Two')))
})

test('pdf_page_rejects_out_of_range', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-pdf-visual-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const filePath = join(root, 'hello.pdf')
  await writeFile(filePath, makePdf('Hello PDF'))
  const renderer = createPdfPageRenderer({ cacheDir: join(root, 'cache') })

  await assert.rejects(
    () => renderer.render({ bookId: 'book1', filePath, page: 2, scale: 1 }),
    /exceeds page count/,
  )
  await assert.rejects(
    () => renderer.render({ bookId: 'book1', filePath, page: 1, scale: 4 }),
    /scale must be/,
  )
})

function outlineStream(text: string) {
  const body = `BT\n/F1 24 Tf\n72 720 Td\n(${text}) Tj\nET`
  return `<< /Length ${Buffer.byteLength(body, 'latin1')} >>\nstream\n${body}\nendstream`
}

function rawPdf(objects: string[]) {
  let pdf = '%PDF-1.4\n'; const offsets: number[] = []
  for (const [index, body] of objects.entries()) { offsets.push(Buffer.byteLength(pdf, 'latin1')); pdf += `${index + 1} 0 obj\n${body}\nendobj\n` }
  const xref = Buffer.byteLength(pdf, 'latin1')
  return Buffer.from(`${pdf}xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(start => `${String(start).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`, 'latin1')
}

function buildOutlinePdf() {
  return rawPdf([
    '<< /Type /Catalog /Pages 2 0 R /Outlines 8 0 R >>',
    '<< /Type /Pages /Kids [4 0 R 6 0 R] /Count 2 >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R >>',
    outlineStream('One'),
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents 7 0 R >>',
    outlineStream('Two'),
    '<< /Type /Outlines /First 9 0 R /Last 9 0 R /Count 2 >>',
    '<< /Title (Chapter One) /Parent 8 0 R /Dest [4 0 R /XYZ 0 792 0] /First 10 0 R /Last 10 0 R /Count 1 >>',
    '<< /Title (Section A) /Parent 9 0 R /Dest [6 0 R /XYZ 0 792 0] >>',
  ])
}

test('parse_pdf_outline_hierarchy', async () => {
  const book = await parsePdf(buildOutlinePdf(), 'outline.pdf')
  assert.equal(book.chapters.length, 2)
  assert.deepEqual((book.outline ?? []).map(item => ({
    title: item.title,
    level: item.level,
    page: item.page,
  })), [
    { title: 'Chapter One', level: 0, page: 1 },
    { title: 'Section A', level: 1, page: 2 },
  ])
})

test('visual_target_restores_pdf_page', () => {
  const detail = {
    book: { format: 'pdf' },
    toc: [{ id: 'c1', title: '第一章', page: 12 }, { id: 'c2', title: '无页码' }],
  } as any
  assert.deepEqual(visualForChapter(detail, 'c1'), { kind: 'pdf', page: 12, scale: 1.5 })
  assert.deepEqual(visualForChapter(detail, 'c2'), { kind: 'pdf', page: 1, scale: 1.5 })
  assert.equal(visualForChapter(detail, 'missing'), null)
  assert.equal(visualForChapter({ ...detail, book: { format: 'txt' } }, 'c1'), null)
})

test('pdfjs_wasm_decoder_assets_are_present', async () => {
  await access(join(pdfWasmUrl(), 'jbig2.wasm'))
  await access(join(pdfWasmUrl(), 'openjpeg.wasm'))
})

function fakePdfDocument(options: { gate?: Promise<void>; onRender?: () => void } = {}) {
  const destroyed = { value: false }
  const page = {
    getViewport({ scale }: { scale: number }) { return { width: 20 * scale, height: 20 * scale, scale, convertToViewportPoint: () => [0, 0] } },
    render() { options.onRender?.(); return { promise: options.gate ?? Promise.resolve() } },
    async getTextContent() { return { items: [] } },
    cleanup() {},
  }
  const pdf = { numPages: 1, async getPage() { return page } }
  return { task: { promise: Promise.resolve(pdf), async destroy() { destroyed.value = true } }, destroyed }
}

test('pdf_visual_maps_corrupt_and_page_limit_like_parse', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-pdf-visual-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const library = join(root, 'books')
  await mkdir(library, { recursive: true })
  const catalog = '<< /Type /Catalog /Pages 2 0 R >>'
  const page = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>'
  const kids = Array.from({ length: 2001 }, () => '3 0 R').join(' ')
  await writeFile(join(library, 'broken.pdf'), rawPdf([catalog, '<< /Type /Pages /Kids 5 /Count 1 >>', page]))
  await writeFile(join(library, 'many.pdf'), rawPdf([catalog, `<< /Type /Pages /Kids [${kids}] /Count 2001 >>`, page]))
  await writeFile(join(library, 'bytes.pdf'), Buffer.from('%PDF-1.4\nnot a valid pdf'))
  const api = createReaderApi({ ctx: fakeContext(), dataDir: join(root, 'data') })
  const state = await api.configureLibrary({ path: library })
  const id = (title: string) => state.books.find((book: any) => book.title === title)!.id
  const cases: Array<[string, (error: any) => void]> = [
    ['broken', (error: any) => {
      assert.ok(error instanceof ReaderError)
      assert.equal(error.code, 'corrupt-pdf')
      assert.equal((error.cause as any)?.name, 'UnknownErrorException')
      assert.match(String((error.cause as any)?.details), /FormatError/)
    }],
    ['bytes', (error: any) => {
      assert.ok(error instanceof ReaderError)
      assert.equal(error.code, 'corrupt-pdf')
      assert.equal((error.cause as any)?.name, 'InvalidPDFException')
    }],
    ['many', (error: any) => {
      assert.ok(error instanceof ReaderError)
      assert.equal(error.code, 'pdf-too-many-pages')
      assert.match(error.message, /超过 2000 页上限（共 2001 页）/)
    }],
  ]
  for (const [title, check] of cases) {
    const bookId = id(title)
    for (const call of [
      () => api.open({ bookId }),
      () => api.pageView({ bookId, page: 1, scale: 1 }),
      () => api.pageView({ bookId, page: 1, scale: 1, textItems: false }),
      () => api.pdfPage({ bookId, page: 1, scale: 1 }),
    ]) await assert.rejects(call, (error: any) => { check(error); return true })
  }
})

test('pdf_renderer_defers_destroy_until_active_render_finishes', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-pdf-visual-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const filePath = join(root, 'slow.pdf')
  await writeFile(filePath, makePdf('One'))
  let releaseRender!: () => void
  const gate = new Promise<void>(resolve => { releaseRender = resolve })
  let markStarted!: () => void
  const started = new Promise<void>(resolve => { markStarted = resolve })
  const documents: Array<{ value: boolean }> = []
  let opened = 0
  const openDocument = () => {
    opened += 1
    const document = opened === 1 ? fakePdfDocument({ gate, onRender: markStarted }) : fakePdfDocument()
    documents.push(document.destroyed)
    return document.task as any
  }
  const renderer = createPdfPageRenderer({ cacheDir: join(root, 'cache'), openDocument })

  await renderer.measure({ bookId: 'book1', filePath, page: 1, scale: 1 })
  const rendering = renderer.render({ bookId: 'book1', filePath, page: 1, scale: 1 })
  await started
  await writeFile(filePath, makePdf('Two pages content changed'))
  await renderer.measure({ bookId: 'book1', filePath, page: 1, scale: 1 })
  assert.equal(opened, 2)
  assert.equal(documents[0].value, false)
  releaseRender()
  const page = await rendering
  assert.equal(page.pageCount, 1)
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.equal(documents[0].value, true)
})

test('pdf_renderer_defers_pruned_document_until_render_finishes', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-pdf-visual-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const filePath = join(root, 'shared.pdf')
  await writeFile(filePath, makePdf('One'))
  let releaseRender!: () => void
  const gate = new Promise<void>(resolve => { releaseRender = resolve })
  let markStarted!: () => void
  const started = new Promise<void>(resolve => { markStarted = resolve })
  const documents: Array<{ value: boolean }> = []
  let opened = 0
  const openDocument = () => {
    opened += 1
    const document = opened === 1 ? fakePdfDocument({ gate, onRender: markStarted }) : fakePdfDocument()
    documents.push(document.destroyed)
    return document.task as any
  }
  const renderer = createPdfPageRenderer({ cacheDir: join(root, 'cache'), openDocument })

  await renderer.measure({ bookId: 'book1', filePath, page: 1, scale: 1 })
  const rendering = renderer.render({ bookId: 'book1', filePath, page: 1, scale: 1 })
  await started
  for (const bookId of ['book2', 'book3', 'book4', 'book5']) {
    await renderer.measure({ bookId, filePath, page: 1, scale: 1 })
  }
  assert.equal(documents.length, 5)
  assert.equal(documents[0].value, false)
  releaseRender()
  await rendering
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.equal(documents[0].value, true)
})

test('pdf_renderer_reloads_when_content_key_changes', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-pdf-visual-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const filePath = join(root, 'same-size.pdf')
  const fixed = new Date('2020-01-01T00:00:00Z')
  await writeFile(filePath, makePdf('One'))
  await utimes(filePath, fixed, fixed)
  const size = (await stat(filePath)).size
  const renderer = createPdfPageRenderer({ cacheDir: join(root, 'cache') })
  const first = await renderer.render({ bookId: 'book1', filePath, page: 1, scale: 1, contentKey: 'key-one' })
  assert.ok(first.textItems.some(item => item.text.includes('One')))

  await writeFile(filePath, makePdf('Two'))
  await utimes(filePath, fixed, fixed)
  const replaced = await stat(filePath)
  assert.equal(replaced.size, size)
  assert.equal(replaced.mtimeMs, fixed.getTime())
  const second = await renderer.render({ bookId: 'book1', filePath, page: 1, scale: 1, contentKey: 'key-two' })
  assert.ok(second.textItems.some(item => item.text.includes('Two')))
  assert.equal(second.textItems.some(item => item.text.includes('One')), false)
})

test('visual_reader_urls_use_content_key', () => {
  bindFakeRuntime()
  assert.equal(pdfPageUrl('b1', 2, 1.5, 'key-pdf'), '/api/dsh-readpilot/pdf-page?bookId=b1&page=2&scale=1.5&v=key-pdf')
  const props = {
    t: (key: string) => key,
    pageViews: [{ width: 100, height: 100, pageCount: 2, textItems: [] }],
    loadedView: { bookId: 'b1', page: 1 }, layout: 'single' as const, readingMode: 'paged' as const,
    stepPdfPage: () => {}, visualLoading: false, visualError: '', onPdfMouseUp: () => {},
    noteLayerRef: { current: null }, onEpubLoad: () => {}, epubFrameRef: { current: null },
  }
  const screenOf = (format: string, contentKey: string) => ({
    kind: 'book',
    detail: { book: { id: 'b1', format, contentKey, mtimeMs: 1000 }, toc: [] },
    content: { chapterId: 'c1', title: 'One', blocks: [] },
  }) as any
  const pdf = VisualReader({ ...props, screen: screenOf('pdf', 'key-pdf'), visual: { kind: 'pdf', page: 1, scale: 1.5 } } as any)
  const image = findAll(pdf, node => typeof node.props?.src === 'string')[0]
  assert.match(image.props.src, /\/pdf-page\?.*&v=key-pdf$/)
  assert.doesNotMatch(image.props.src, /v=1000/)
  const epub = VisualReader({ ...props, screen: screenOf('epub', 'key-epub'), visual: { kind: 'epub', href: 'ch1.xhtml' } } as any)
  const frame = findAll(epub, node => node.type === 'iframe')[0]
  assert.match(frame.props.src, /\/epub-doc\?.*&v=key-epub$/)
  assert.doesNotMatch(frame.props.src, /v=1000/)
})

test('pdf_visual_cache_uses_content_key', async t => {
  const values = new Map<string, string>()
  const previousWindow = (globalThis as any).window
  ;(globalThis as any).window = { localStorage: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, String(value)) },
  } }
  t.after(() => {
    if (previousWindow === undefined) delete (globalThis as any).window
    else (globalThis as any).window = previousWindow
  })
  publishPdfViewport({ width: 0, height: 0 })
  t.after(() => publishPdfViewport({ width: 0, height: 0 }))
  const calls: any[] = []
  const call = (async (endpoint: string, payload: any) => {
    calls.push({ endpoint, ...payload })
    return { width: 500, height: 700, pageCount: 1, textItems: [] }
  }) as any
  const screenFor = (contentKey: string) => ({
    kind: 'book',
    detail: { book: { id: 'b1', format: 'pdf', mtimeMs: 1000, contentKey }, toc: [{ id: 'c1', title: 'One', page: 1 }] },
    content: { chapterId: 'c1', title: 'One', blocks: [] },
  }) as any
  const runtime = bindSearchRuntime()
  const render = (screen: any, visual: any) => runtime.render(() => useVisual({
    call, t: (key: string) => key, screen, palette: READER_PALETTES.auto,
    setSelection: () => {}, selectChapter: async () => true, readingMode: 'paged', layout: 'single',
  }))
  const settle = async () => {
    for (let index = 0; index < 8; index += 1) await new Promise(resolve => setTimeout(resolve, 0))
  }
  let view = render(screenFor('key-a'), null)
  view.setVisual({ kind: 'pdf', page: 1, scale: 1.5 })
  view = render(screenFor('key-a'), view.visual)
  await settle()
  view = render(screenFor('key-a'), view.visual)
  const sizeCalls = () => calls.filter(entry => entry.textItems === false && entry.page === 1).length
  assert.equal(sizeCalls(), 1)
  const replaced = screenFor('key-b')
  view = render(replaced, view.visual)
  await settle()
  render(replaced, view.visual)
  assert.equal(sizeCalls(), 2, '内容版本变化后重新取页面尺寸')
})
