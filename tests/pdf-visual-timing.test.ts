import test from 'node:test'
import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { bindSearchRuntime } from './support/search-runtime.ts'
import {
  READER_PALETTES,
} from '../src/client/lib/preferences.ts'
import {
  DEFAULT_PDF_SCALE,
  PDF_SCALE_KEY,
  adaptivePdfScale,
  clampPdfScale,
  pdfPageUrl,
  pdfVisual,
  readPdfScale,
  savePdfScale,
} from '../src/client/modules/reader/screen.ts'
import { pdfViewport, publishPdfViewport, subscribePdfViewport } from '../src/client/modules/reader/pdf-viewport.ts'
import { useVisual } from '../src/client/modules/reader/use-visual.ts'
import type { CallRpc, Screen } from '../src/client/lib/types.ts'

const translate = (key: string) => key
const setSelection = () => {}
const selectChapter = async () => true
const SIZE = { width: 500, height: 700, pageCount: 3 }
const TEXT_ITEMS = [{ text: 'hello', left: 0, top: 0, width: 10, height: 10, fontSize: 10 }]
const screen = {
  kind: 'book',
  detail: { book: { id: 'b1', mtimeMs: 1000, format: 'pdf' }, toc: [{ id: 'c1', title: 'One', page: 1 }] },
  content: { chapterId: 'c1', title: 'One', blocks: [] },
} as unknown as Screen

function installWindow(t: TestContext): Map<string, string> {
  const values = new Map<string, string>()
  const previous = (globalThis as any).window
  ;(globalThis as any).window = {
    localStorage: {
      getItem(key: string) { return values.get(key) ?? null },
      setItem(key: string, value: string) { values.set(key, String(value)) },
    },
  }
  t.after(() => {
    if (previous === undefined) delete (globalThis as any).window
    else (globalThis as any).window = previous
  })
  return values
}

/** 记录预取发起的图片地址；浏览器里这会命中与 <img> 相同的缓存。 */
function installImage(t: TestContext): string[] {
  const warmed: string[] = []
  const previous = (globalThis as any).Image
  ;(globalThis as any).Image = class {
    onerror: (() => void) | null = null
    set src(value: string) { warmed.push(value) }
  }
  t.after(() => {
    if (previous === undefined) delete (globalThis as any).Image
    else (globalThis as any).Image = previous
  })
  return warmed
}

function options(call: CallRpc) {
  return {
    call,
    t: translate,
    screen,
    palette: READER_PALETTES.auto,
    setSelection,
    selectChapter,
    readingMode: 'paged' as const,
    layout: 'single' as const,
  }
}

function recorder(handlers: { size?: (page: number) => any; text?: (page: number) => Promise<any> } = {}) {
  const calls: Array<Record<string, unknown>> = []
  const call = (async (endpoint: string, payload: any) => {
    calls.push({ endpoint, ...payload })
    if (payload.textItems === false) {
      const value = handlers.size?.(payload.page) ?? { ...SIZE, textItems: [] }
      if (value instanceof Error) throw value
      return value
    }
    return handlers.text?.(payload.page) ?? { ...SIZE, textItems: TEXT_ITEMS }
  }) as unknown as CallRpc
  return { calls, call }
}

async function settle(): Promise<void> {
  for (let index = 0; index < 8; index += 1) await new Promise(resolve => setTimeout(resolve, 0))
}

function openPdf(runtime: ReturnType<typeof bindSearchRuntime>, call: CallRpc) {
  const view = runtime.render(() => useVisual(options(call)))
  view.setVisual({ kind: 'pdf', page: 1, scale: DEFAULT_PDF_SCALE })
  return runtime.render(() => useVisual(options(call)))
}

function rerender(runtime: ReturnType<typeof bindSearchRuntime>, call: CallRpc) {
  return runtime.render(() => useVisual(options(call)))
}

test('pdf_size_request_precedes_text_items', async t => {
  installWindow(t)
  publishPdfViewport({ width: 0, height: 0 })
  t.after(() => publishPdfViewport({ width: 0, height: 0 }))
  let releaseText = () => {}
  const gate = new Promise<void>(resolve => { releaseText = resolve })
  const { calls, call } = recorder({ text: () => gate.then(() => ({ ...SIZE, textItems: TEXT_ITEMS })) })
  const runtime = bindSearchRuntime()
  openPdf(runtime, call)
  await settle()
  let view = rerender(runtime, call)

  assert.deepEqual(calls, [
    { endpoint: 'pageView', bookId: 'b1', page: 1, scale: 1, textItems: false },
    { endpoint: 'pageView', bookId: 'b1', page: 2, scale: 1, textItems: false },
    { endpoint: 'pageView', bookId: 'b1', page: 1, scale: 1.5 },
  ])
  assert.deepEqual(view.loadedView, { bookId: 'b1', page: 1 })
  assert.deepEqual(view.pageViews, [{ width: 750, height: 1050, pageCount: 3, textItems: [] }])
  assert.equal(view.visualLoading, false)
  assert.equal(view.visualError, '')

  releaseText()
  await settle()
  view = rerender(runtime, call)
  assert.deepEqual(view.pageViews[0].textItems, TEXT_ITEMS)
  assert.equal(view.pageViews[0].width, 750)
  assert.equal(view.visualError, '')
})

test('pdf_auto_scale_follows_container_width', async t => {
  installWindow(t)
  publishPdfViewport({ width: 1000, height: 2000 })
  t.after(() => publishPdfViewport({ width: 0, height: 0 }))
  const { calls, call } = recorder()
  const runtime = bindSearchRuntime()
  openPdf(runtime, call)
  await settle()
  let view = rerender(runtime, call)
  await settle()
  view = rerender(runtime, call)

  assert.equal(view.visual?.kind === 'pdf' ? view.visual.scale : 0, 1.7)
  assert.deepEqual(view.pageViews, [{ width: 850, height: 1190, pageCount: 3, textItems: TEXT_ITEMS }])
  const text = calls.find(entry => entry.textItems !== false)
  assert.deepEqual(text, { endpoint: 'pageView', bookId: 'b1', page: 1, scale: 1.7 })
})

test('pdf_manual_zoom_survives_auto_scale', async t => {
  const values = installWindow(t)
  publishPdfViewport({ width: 1000, height: 2000 })
  t.after(() => publishPdfViewport({ width: 0, height: 0 }))
  const { calls, call } = recorder()
  const runtime = bindSearchRuntime()
  let view = openPdf(runtime, call)
  await settle()
  view = rerender(runtime, call)
  await settle()
  view = rerender(runtime, call)

  view.zoomPdf(0.25)
  view = rerender(runtime, call)
  await settle()
  view = rerender(runtime, call)

  assert.equal(values.get(PDF_SCALE_KEY), '1.95')
  assert.equal(readPdfScale(), 1.95)
  assert.equal(view.visual?.kind === 'pdf' ? view.visual.scale : 0, 1.95)
  const text = calls.filter(entry => entry.textItems !== false).at(-1)
  assert.deepEqual(text, { endpoint: 'pageView', bookId: 'b1', page: 1, scale: 1.95 })
})

test('pdf_prefetch_warms_next_page_once', async t => {
  installWindow(t)
  const warmed = installImage(t)
  publishPdfViewport({ width: 1000, height: 2000 })
  t.after(() => publishPdfViewport({ width: 0, height: 0 }))
  const { calls, call } = recorder()
  const runtime = bindSearchRuntime()
  let view = openPdf(runtime, call)
  await settle()
  view = rerender(runtime, call)
  await settle()
  view = rerender(runtime, call)

  assert.deepEqual(warmed, [pdfPageUrl('b1', 2, 1.7, 1000)])
  assert.equal(calls.filter(entry => entry.textItems === false && entry.page === 2).length, 1)

  view.setVisual(previous => previous?.kind === 'pdf' ? { ...previous, page: 2 } : previous)
  view = rerender(runtime, call)
  await settle()
  view = rerender(runtime, call)

  assert.deepEqual(view.loadedView, { bookId: 'b1', page: 2 })
  assert.equal(calls.filter(entry => entry.textItems === false && entry.page === 2).length, 1)
  assert.deepEqual(warmed, [pdfPageUrl('b1', 2, 1.7, 1000), pdfPageUrl('b1', 3, 1.7, 1000)])
})

test('pdf_prefetch_failure_keeps_current_page', async t => {
  installWindow(t)
  publishPdfViewport({ width: 1000, height: 2000 })
  t.after(() => publishPdfViewport({ width: 0, height: 0 }))
  const { call } = recorder({ size: page => (page === 2 ? new Error('prefetch failed') : { ...SIZE, textItems: [] }) })
  const runtime = bindSearchRuntime()
  let view = openPdf(runtime, call)
  await settle()
  view = rerender(runtime, call)
  await settle()
  view = rerender(runtime, call)

  assert.equal(view.visualError, '')
  assert.deepEqual(view.loadedView, { bookId: 'b1', page: 1 })
  assert.deepEqual(view.pageViews, [{ width: 850, height: 1190, pageCount: 3, textItems: TEXT_ITEMS }])
})

test('pdf_adaptive_scale_fits_column_width', () => {
  assert.equal(adaptivePdfScale({ width: 1000, height: 2000 }, { width: 500, height: 700 }), 1.7)
  // 页面太高时按可用高度收敛，不让位图超出显示区域。
  assert.equal(adaptivePdfScale({ width: 1000, height: 350 }, { width: 500, height: 700 }), 1)
  assert.equal(adaptivePdfScale({ width: 400, height: 2000 }, { width: 500, height: 700 }), 1)
})

test('pdf_adaptive_scale_clamps_and_falls_back', () => {
  assert.equal(adaptivePdfScale({ width: 0, height: 0 }, { width: 500, height: 700 }), DEFAULT_PDF_SCALE)
  assert.equal(adaptivePdfScale({ width: NaN, height: NaN }, { width: 500, height: 700 }), DEFAULT_PDF_SCALE)
  assert.equal(adaptivePdfScale({ width: 1000, height: 2000 }, { width: 0, height: 0 }), DEFAULT_PDF_SCALE)
  assert.equal(adaptivePdfScale({ width: 100000, height: 100000 }, { width: 10, height: 10 }), 3)
  assert.equal(clampPdfScale(0.2), 1)
  assert.equal(clampPdfScale(9), 3)
  assert.equal(clampPdfScale(Number.NaN), DEFAULT_PDF_SCALE)
})

test('pdf_visual_prefers_manual_scale', t => {
  const values = installWindow(t)
  assert.deepEqual(pdfVisual(3), { kind: 'pdf', page: 3, scale: DEFAULT_PDF_SCALE })
  values.set(PDF_SCALE_KEY, '2.25')
  assert.deepEqual(pdfVisual(3), { kind: 'pdf', page: 3, scale: 2.25 })
  values.set(PDF_SCALE_KEY, 'bogus')
  assert.deepEqual(pdfVisual(3), { kind: 'pdf', page: 3, scale: DEFAULT_PDF_SCALE })
  savePdfScale(1.006)
  assert.equal(readPdfScale(), 1.01)
  savePdfScale(42)
  assert.equal(readPdfScale(), 3)
})

test('pdf_page_url_and_viewport_channel', () => {
  assert.equal(pdfPageUrl('b1', 2, 1.5, 1234.9), '/api/dsh-readpilot/pdf-page?bookId=b1&page=2&scale=1.5&v=1234')
  publishPdfViewport({ width: 0, height: 0 })
  assert.deepEqual(pdfViewport(), { width: 0, height: 0 })
  const seen: Array<{ width: number; height: number }> = []
  const unsubscribe = subscribePdfViewport(box => { seen.push(box) })
  publishPdfViewport({ width: 800, height: 600 })
  publishPdfViewport({ width: 800, height: 600 })
  assert.deepEqual(pdfViewport(), { width: 800, height: 600 })
  publishPdfViewport({ width: -1, height: Number.NaN })
  assert.deepEqual(pdfViewport(), { width: 0, height: 0 })
  unsubscribe()
  publishPdfViewport({ width: 10, height: 10 })
  assert.deepEqual(seen, [{ width: 800, height: 600 }, { width: 0, height: 0 }])
  publishPdfViewport({ width: 0, height: 0 })
})
