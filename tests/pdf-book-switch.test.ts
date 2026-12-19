import test from 'node:test'
import assert from 'node:assert/strict'
import { READER_PALETTES } from '../src/client/lib/preferences.ts'
import { useVisual } from '../src/client/modules/reader/use-visual.ts'
import { bindSearchRuntime } from './support/search-runtime.ts'

const settle = async (rounds = 8) => {
  for (let index = 0; index < rounds; index += 1) await new Promise(resolve => setImmediate(resolve))
}

function pdfScreen(bookId: string, pageCount?: number) {
  return {
    kind: 'book',
    detail: {
      book: { id: bookId, title: bookId, format: 'pdf', mtimeMs: 1, contentKey: 'k' },
      supported: true,
      toc: [{ id: 'c1', title: '一', page: 1 }],
      ...(pageCount === undefined ? {} : { pageCount }),
      progress: null,
    },
    content: { chapterId: 'c1', title: '一', blocks: [] },
  } as any
}

function mountVisual(
  runtime: ReturnType<typeof bindSearchRuntime>,
  call: any,
  getScreen: () => any,
  onUserNavigate?: () => void,
) {
  return runtime.render(() => useVisual({
    call,
    t: (key: string) => key,
    screen: getScreen(),
    palette: READER_PALETTES.auto,
    setSelection: () => {},
    selectChapter: async () => true,
    readingMode: 'paged',
    layout: 'single',
    onUserNavigate,
  }))
}

test('pdf_switch_clears_old_count', async () => {
  const runtime = bindSearchRuntime()
  let screen = pdfScreen('b1', 100)
  const pending: Array<(value: any) => void> = []
  const calls: Array<{ bookId: string; page: number; textItems?: boolean }> = []
  const call = (async (method: string, payload: any) => {
    if (method !== 'pageView') return {}
    calls.push(payload)
    if (payload.bookId === 'b1') return { width: 500, height: 700, pageCount: 100, textItems: [] }
    return new Promise(resolve => { pending.push(resolve) })
  }) as any
  const navigations: number[] = []
  const render = () => mountVisual(runtime, call, () => screen, () => { navigations.push(1) })
  let view = render()
  view.setVisual({ kind: 'pdf', page: 1, scale: 1.5 })
  view = render()
  await settle()
  view = render()
  assert.equal(view.pdfPageCount, 100)
  assert.deepEqual(view.loadedView, { bookId: 'b1', page: 1 })

  screen = pdfScreen('b2')
  view = render()
  assert.equal(view.pdfPageCount, 0, '切书立即清空旧书页数')
  assert.equal(view.pageView, null, '切书清空旧书页面尺寸')
  assert.deepEqual(view.pageViews, [])
  assert.equal(view.loadedView, null)
  view.goPdfPage(300)
  view = render()
  assert.equal(view.visual?.kind === 'pdf' ? view.visual.page : 0, 300, '页数未知时不被旧书 100 页截断')
  assert.equal(navigations.length, 1, '用户跳页通知清除恢复跳过标记')
  assert.ok(calls.some(entry => entry.bookId === 'b2' && entry.page === 300))
  for (let pass = 0; pass < 4; pass += 1) {
    for (const resolve of pending.splice(0)) resolve({ width: 500, height: 700, pageCount: 500, textItems: [] })
    await settle()
    view = render()
  }
  assert.equal(view.pdfPageCount, 500, '新书页数到达后采用新总页数')
  assert.equal(view.visual?.kind === 'pdf' ? view.visual.page : 0, 300, '目标页保持 300')
  assert.deepEqual(view.loadedView, { bookId: 'b2', page: 300 })
})

test('pdf_switch_clamps_jump', async () => {
  const runtime = bindSearchRuntime()
  let screen = pdfScreen('b1', 100)
  const call = (async (method: string, payload: any) => {
    if (method !== 'pageView') return {}
    if (payload.bookId === 'b1') return { width: 500, height: 700, pageCount: 100, textItems: [] }
    if (payload.page > 200) {
      throw Object.assign(new Error('page exceeds page count 200'), { code: 'invalid-pdf', retryable: false })
    }
    return { width: 500, height: 700, pageCount: 200, textItems: [] }
  }) as any
  const render = () => mountVisual(runtime, call, () => screen)
  let view = render()
  view.setVisual({ kind: 'pdf', page: 1, scale: 1.5 })
  view = render()
  await settle()
  view = render()
  assert.equal(view.pdfPageCount, 100)

  screen = pdfScreen('b2')
  view = render()
  view.goPdfPage(300)
  view = render()
  assert.equal(view.visual?.kind === 'pdf' ? view.visual.page : 0, 300)
  for (let pass = 0; pass < 6; pass += 1) {
    await settle()
    view = render()
  }
  assert.equal(view.visual?.kind === 'pdf' ? view.visual.page : 0, 200, '页数到达后夹到实际页数')
  assert.equal(view.pdfPageCount, 200)
  assert.deepEqual(view.loadedView, { bookId: 'b2', page: 200 })
  assert.equal(view.visualError, '')
})
