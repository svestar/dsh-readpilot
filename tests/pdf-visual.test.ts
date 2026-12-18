import test from 'node:test'
import assert from 'node:assert/strict'
import { access, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createReaderApi } from '../src/host/app.ts'
import { createPdfPageRenderer } from '../src/host/modules/reading/visual/pdf.ts'
import { parsePdf } from '../src/host/modules/reading/formats/pdf/index.ts'
import { pdfWasmUrl } from '../src/host/modules/reading/visual/pdfjs.ts'
import { visualForChapter } from '../src/client/modules/reader/screen.ts'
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

function buildOutlinePdf() {
  const objects = [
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
  ]
  const chunks: Buffer[] = []
  let offset = 0
  const write = (value: string) => {
    const bytes = Buffer.from(value, 'latin1')
    chunks.push(bytes)
    offset += bytes.length
  }
  write('%PDF-1.4\n')
  const offsets = objects.map((body, index) => {
    const start = offset
    write(`${index + 1} 0 obj\n${body}\nendobj\n`)
    return start
  })
  const xref = offset
  write(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`)
  for (const start of offsets) write(`${String(start).padStart(10, '0')} 00000 n \n`)
  write(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`)
  return Buffer.concat(chunks)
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
  const pdf = {
    numPages: 1,
    async getPage() {
      return {
        getViewport({ scale }: { scale: number }) {
          return { width: 20 * scale, height: 20 * scale, scale, convertToViewportPoint: () => [0, 0] }
        },
        render() {
          options.onRender?.()
          return { promise: options.gate ?? Promise.resolve() }
        },
        async getTextContent() {
          return { items: [] }
        },
        cleanup() {},
      }
    },
  }
  const task = {
    promise: Promise.resolve(pdf),
    async destroy() {
      destroyed.value = true
    },
  }
  return { task, destroyed }
}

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
