import test from 'node:test'
import assert from 'node:assert/strict'
import { bindRuntime } from '../src/client/runtime.ts'
import { pdfPageFromProgress, rememberReaderScreen } from '../src/client/modules/reader/screen.ts'
import { pdfPagePercent, progressPercent } from '../src/client/modules/reader/paging.ts'
import { markSidebarProgressIntent } from '../src/client/modules/sidebar/navigation.ts'
import { useSidebarProgress } from '../src/client/modules/sidebar/use-sidebar-progress.ts'
import { useSidebarReader } from '../src/client/modules/sidebar/use-sidebar-reader.ts'

const settle = async (rounds = 4) => {
  for (let index = 0; index < rounds; index += 1) await new Promise(resolve => setImmediate(resolve))
}
const sameDeps = (left?: readonly unknown[], right?: readonly unknown[]) =>
  Boolean(left && right && left.length === right.length && left.every((value, index) => Object.is(value, right[index])))

/** 支持依赖比较、effect cleanup、外部存储与可控定时器的最小 React harness。 */
function createHarness() {
  const states: any[] = [], refs: any[] = []
  const memos: Array<{ deps?: readonly unknown[]; value: any }> = []
  const slots: Array<{ deps?: readonly unknown[]; cleanup?: () => void }> = []
  const timers = new Map<number, () => void>()
  const raf: Array<() => void> = []
  let hookIndex = 0, effectIndex = 0, timerId = 0, dirty = false
  let pending: Array<{ slot: number; fn: () => void | (() => void); deps?: readonly unknown[] }> = []
  const React = {
    createElement: (type: any, props: any, ...children: any[]) => ({ type, props, children }),
    useRef(initial: any) { const index = hookIndex++; refs[index] ??= { current: initial }; return refs[index] },
    useState(initial: any) {
      const index = hookIndex++
      if (!(index in states)) states[index] = typeof initial === 'function' ? initial() : initial
      return [states[index], (value: any) => {
        const next = typeof value === 'function' ? value(states[index]) : value
        if (!Object.is(next, states[index])) { states[index] = next; dirty = true }
      }]
    },
    useCallback(fn: any, deps?: readonly unknown[]) {
      const index = hookIndex++
      if (!memos[index] || deps === undefined || !sameDeps(memos[index].deps, deps)) memos[index] = { deps, value: fn }
      return memos[index].value
    },
    useMemo(factory: () => any, deps?: readonly unknown[]) {
      const index = hookIndex++
      if (!memos[index] || deps === undefined || !sameDeps(memos[index].deps, deps)) memos[index] = { deps, value: factory() }
      return memos[index].value
    },
    useEffect(fn: () => void | (() => void), deps?: readonly unknown[]) {
      const slot = effectIndex++
      if (!slots[slot]?.deps || !deps || !sameDeps(slots[slot].deps, deps)) pending.push({ slot, fn, deps })
    },
    useSyncExternalStore(_subscribe: any, getSnapshot: any) { hookIndex += 1; return getSnapshot() },
    Component: class {},
  }
  bindRuntime((name: string) => {
    if (name === 'react') return React
    if (name === 'react-dom') return { createPortal: (node: any) => node }
    if (name === '@deepseek-ai/dsh-client-ui-primitives/client') return { Modal: 'Modal', Tooltip: 'Tooltip', Toast: 'Toast', MarkdownText: 'MarkdownText' }
    throw new Error(`unexpected require: ${name}`)
  })
  const previous = {
    window: (globalThis as any).window, document: (globalThis as any).document, raf: (globalThis as any).requestAnimationFrame,
    cancel: (globalThis as any).cancelAnimationFrame, observer: (globalThis as any).ResizeObserver,
  }
  ;(globalThis as any).window = {
    localStorage: { getItem: () => null, setItem() {} },
    matchMedia: () => ({ matches: false }),
    innerWidth: 1200,
    addEventListener() {}, removeEventListener() {}, dispatchEvent: () => true,
    getComputedStyle: () => ({ width: '800px', paddingLeft: '0', paddingRight: '0', paddingTop: '0', paddingBottom: '0' }),
    setTimeout: (fn: () => void) => { const id = ++timerId; timers.set(id, fn); return id },
    clearTimeout: (id: number) => { timers.delete(id) },
  }
  ;(globalThis as any).document = { visibilityState: 'visible', addEventListener() {}, removeEventListener() {}, getSelection: () => null }
  ;(globalThis as any).requestAnimationFrame = (fn: () => void) => { raf.push(fn); const id = raf.length; fn(); return id }
  ;(globalThis as any).cancelAnimationFrame = () => {}
  ;(globalThis as any).ResizeObserver = class { observe() {} disconnect() {} }
  return {
    mount<T>(hook: () => T): T {
      let result!: T
      for (let pass = 0; pass < 20; pass += 1) {
        hookIndex = 0; effectIndex = 0; pending = []; dirty = false
        result = hook()
        for (const item of pending) {
          slots[item.slot]?.cleanup?.(); const cleanup = item.fn()
          slots[item.slot] = { deps: item.deps, cleanup: typeof cleanup === 'function' ? cleanup : undefined }
        }
        if (!dirty && pending.length === 0) break
      }
      return result
    },
    runTimers() { for (const callback of [...timers.values()]) callback(); timers.clear() },
    cleanup() {
      for (const slot of slots) slot?.cleanup?.()
      slots.length = 0
      timers.clear()
      rememberReaderScreen({ kind: 'library' })
      const restore = (key: string, value: any) => { if (value === undefined) delete (globalThis as any)[key]; else (globalThis as any)[key] = value }
      restore('window', previous.window); restore('document', previous.document)
      restore('requestAnimationFrame', previous.raf); restore('cancelAnimationFrame', previous.cancel)
      restore('ResizeObserver', previous.observer)
    },
  }
}

function createSidebarApi(config: {
  sessions: Record<string, string>
  books: Record<string, { pageCount: number; wait?: boolean; rejectAbove?: number }>
}) {
  const calls: Array<{ method: string; payload: any }> = []
  const pending: Array<{ bookId: string; resolve: (value: any) => void }> = []
  const call = (async (method: string, payload: any) => {
    calls.push({ method, payload })
    if (method === 'sessionBook') {
      const bookId = config.sessions[payload.sessionId]
      return bookId ? { bookId, title: bookId, format: 'pdf', progress: null } : null
    }
    if (method === 'open') {
      const bookId = payload.bookId
      return {
        book: { id: bookId, title: bookId, format: 'pdf', mtimeMs: 1, contentKey: 'k' },
        supported: true,
        toc: [{ id: 'scan', title: '扫描书', page: 1 }],
        progress: null,
      }
    }
    if (method === 'chapter') return { chapterId: payload.chapterId, title: payload.chapterId, blocks: [{ type: 'p', text: '正文' }] }
    if (method === 'pageView') {
      const book = config.books[payload.bookId]
      if (book?.rejectAbove && payload.page > book.rejectAbove) {
        throw Object.assign(new Error(`page ${payload.page} exceeds page count ${book.rejectAbove}`), {
          code: 'invalid-pdf', retryable: false,
        })
      }
      const value = { width: 500, height: 700, pageCount: book?.pageCount ?? 0, textItems: [] }
      if (book?.wait) return new Promise(resolve => { pending.push({ bookId: payload.bookId, resolve }) })
      return value
    }
    if (method === 'readerActions') return { actions: [] }
    if (method === 'readerReceipts') return { receipts: [] }
    if (method === 'notes.list') return { notes: [] }
    return {}
  }) as any
  return {
    calls,
    call,
    resolvePending(bookId: string, pageCount: number) {
      for (const item of pending.filter(entry => entry.bookId === bookId)) {
        item.resolve({ width: 500, height: 700, pageCount, textItems: [] })
      }
      for (let index = pending.length - 1; index >= 0; index -= 1) {
        if (pending[index].bookId === bookId) pending.splice(index, 1)
      }
    },
  }
}

test('sidebar_pdf_switch_jump', async t => {
  rememberReaderScreen({ kind: 'library' })
  const harness = createHarness()
  t.after(() => harness.cleanup())
  const api = createSidebarApi({
    sessions: { sA: 'ba', sB: 'bb' },
    books: { ba: { pageCount: 100 }, bb: { pageCount: 500, wait: true } },
  })
  let sessionId = 'sA'
  const hook = () => useSidebarReader({
    call: api.call, t: (key: string) => key, sessionId,
    useTabInfo: () => ({ tab: { contentId: '', navigation: { revision: 0 } } }),
  })
  harness.mount(hook); await settle(); harness.mount(hook); await settle()
  let view = harness.mount(hook)
  assert.equal(view.screen.kind === 'book' && view.screen.detail.book.id, 'ba')
  assert.equal(view.pdfPageCount, 100, '旧书页数已加载')
  sessionId = 'sB'
  harness.mount(hook); await settle(); harness.mount(hook); await settle(); view = harness.mount(hook)
  assert.equal(view.screen.kind === 'book' && view.screen.detail.book.id, 'bb')
  assert.equal(view.pdfPageCount, 0, '切书后不沿用旧书页数')
  assert.equal(view.loadedView, null)
  assert.equal(view.barProps?.pageTotal, 0, '新书页数未到达前总页数不取旧值')
  view.goPdfPage(300)
  view = harness.mount(hook)
  assert.equal(view.visual?.kind === 'pdf' ? view.visual.page : 0, 300, '新书页数未到达时不被旧页数截断')
  assert.deepEqual(view.progressIntentRef.current.target, { bookId: 'bb', chapterId: 'scan', page: 300 })
  for (let pass = 0; pass < 4; pass += 1) {
    api.resolvePending('bb', 500)
    await settle(); view = harness.mount(hook)
  }
  assert.equal(view.pdfPageCount, 500, '新书页数到达')
  assert.equal(view.visual?.kind === 'pdf' ? view.visual.page : 0, 300)
  assert.equal(view.barProps?.pageTotal, 500)
  harness.runTimers(); await settle(); view = harness.mount(hook)
  const written = api.calls.filter(entry => entry.method === 'progress')
  assert.equal(written.length, 1)
  assert.equal(written[0].payload.bookId, 'bb')
  assert.equal(written[0].payload.chapterId, 'scan')
  assert.equal(written[0].payload.percent, progressPercent(pdfPagePercent(300, 500), true))
  assert.equal(pdfPageFromProgress(written[0].payload.percent, 500), 300)
  assert.equal(view.progressIntentRef.current.pending, false)
})

/** 侧栏 PDF 进度 hook 的最小 harness：控制页数到达与意图写入。 */
function createPdfProgressHarness(screen: any, visual: any, pdfPageCount: number) {
  const states: any[] = [], refs: any[] = [], timers = new Map<number, () => void>()
  const calls: Array<{ method: string; payload: any }> = []
  const slots: Array<{ deps?: readonly unknown[]; cleanup?: () => void }> = []
  let effects: Array<{ slot: number; fn: () => void | (() => void); deps?: readonly unknown[] }> = []
  let hookIndex = 0, timerId = 0, effectIndex = 0
  const React = {
    createElement: () => null,
    useRef(initial: any) { const index = hookIndex++; refs[index] ??= { current: initial }; return refs[index] },
    useState(initial: any) {
      const index = hookIndex++
      if (!(index in states)) states[index] = typeof initial === 'function' ? initial() : initial
      return [states[index], (value: any) => { states[index] = typeof value === 'function' ? value(states[index]) : value }]
    },
    useCallback(fn: any) { hookIndex += 1; return fn },
    useMemo(factory: any) { hookIndex += 1; return factory() },
    useEffect(fn: () => void | (() => void), deps?: readonly unknown[]) {
      const slot = effectIndex++
      if (!slots[slot]?.deps || !deps || !sameDeps(slots[slot].deps, deps)) effects.push({ slot, fn, deps })
    },
    Component: class {},
  }
  bindRuntime((name: string) => {
    if (name === 'react') return React
    if (name === 'react-dom') return { createPortal: (node: any) => node }
    if (name === '@deepseek-ai/dsh-client-ui-primitives/client') return { Modal: 'Modal', Tooltip: 'Tooltip', Toast: 'Toast', MarkdownText: 'MarkdownText' }
    throw new Error(`unexpected require: ${name}`)
  })
  ;(globalThis as any).window = {
    setTimeout: (callback: () => void) => { timers.set(++timerId, callback); return timerId },
    clearTimeout: (id: number) => { timers.delete(id) },
    addEventListener() {}, removeEventListener() {}, dispatchEvent: () => true,
  }
  const call = (async (method: string, payload: any) => { calls.push({ method, payload }); return {} }) as any
  const state = { screen, visual, pdfPageCount }
  const intent: any = { token: 0, pending: false }
  const progressIntentRef = { current: intent }
  return {
    calls,
    intent,
    state,
    progressCalls: () => calls.filter(entry => entry.method === 'progress'),
    render() {
      hookIndex = 0; effectIndex = 0; effects = []
      return useSidebarProgress({
        call, screen: state.screen, mode: 'original',
        textPager: { page: 0, pageCount: 2, pageStart: 1, pageEnd: 1, pageTotal: 1, chapterFraction: 0, layoutReady: true },
        visual: state.visual, pdfPageCount: state.pdfPageCount,
        epubPage: 0, epubPageCount: 1, epubMeasured: true, sessionId: 's1',
        activeChapterId: state.screen.content.chapterId, contentRef: { current: null }, progressIntentRef,
      } as any)
    },
    flush() {
      const queue = effects; effects = []
      for (const item of queue) {
        slots[item.slot]?.cleanup?.()
        const cleanup = item.fn()
        slots[item.slot] = { deps: item.deps, cleanup: typeof cleanup === 'function' ? cleanup : undefined }
      }
    },
    runTimers() { for (const callback of [...timers.values()]) callback(); timers.clear() },
  }
}

test('sidebar_pdf_intent_clamp', async () => {
  const screen = {
    kind: 'book',
    detail: { book: { id: 'bb', title: 'B', format: 'pdf' }, supported: true, toc: [{ id: 'scan', title: '扫描书', page: 1 }] },
    content: { chapterId: 'scan', title: '扫描书', blocks: [] },
  } as any
  const harness = createPdfProgressHarness(screen, { kind: 'pdf', page: 200, scale: 1.5 }, 0)
  markSidebarProgressIntent(harness.intent, { bookId: 'bb', chapterId: 'scan', page: 300 })
  harness.render(); harness.flush(); harness.runTimers()
  assert.equal(harness.progressCalls().length, 0, '页数未到达不写进度')
  assert.equal(harness.intent.pending, true)
  harness.state.pdfPageCount = 200
  harness.render(); harness.flush(); harness.runTimers()
  await Promise.resolve()
  const written = harness.progressCalls()
  assert.equal(written.length, 1, '页数到达后按夹取目标写回')
  assert.equal(written[0].payload.percent, progressPercent(pdfPagePercent(200, 200), true))
  assert.equal(harness.intent.pending, false)
})

test('sidebar_pdf_pending_jump_clamp', async t => {
  rememberReaderScreen({ kind: 'library' })
  const harness = createHarness()
  t.after(() => harness.cleanup())
  const api = createSidebarApi({
    sessions: { sA: 'ba', sB: 'bb' },
    books: { ba: { pageCount: 100 }, bb: { pageCount: 200, wait: true, rejectAbove: 200 } },
  })
  let sessionId = 'sA'
  const hook = () => useSidebarReader({
    call: api.call, t: (key: string) => key, sessionId,
    useTabInfo: () => ({ tab: { contentId: '', navigation: { revision: 0 } } }),
  })
  harness.mount(hook); await settle(); harness.mount(hook); await settle()
  let view = harness.mount(hook)
  assert.equal(view.pdfPageCount, 100, '旧书页数已加载')
  sessionId = 'sB'
  harness.mount(hook); await settle(); harness.mount(hook); await settle(); view = harness.mount(hook)
  assert.equal(view.screen.kind === 'book' && view.screen.detail.book.id, 'bb')
  assert.equal(view.screen.kind === 'book' ? view.screen.detail.pageCount : -1, undefined, '新书详情无页数')
  assert.equal(view.pdfPageCount, 0, '新书页数待真实响应')
  view.goPdfPage(300)
  view = harness.mount(hook)
  assert.equal(view.visual?.kind === 'pdf' ? view.visual.page : 0, 300, '页数未知时跳 300 不被旧书 100 页截断')
  assert.deepEqual(view.progressIntentRef.current.target, { bookId: 'bb', chapterId: 'scan', page: 300 })
  for (let pass = 0; pass < 6; pass += 1) {
    api.resolvePending('bb', 200)
    await settle(); view = harness.mount(hook)
  }
  assert.equal(view.pdfPageCount, 200, '真实页数到达')
  assert.equal(view.visual?.kind === 'pdf' ? view.visual.page : 0, 200, '视觉页随实际页数夹取')
  assert.equal(view.barProps?.pageTotal, 200)
  assert.equal(view.progressIntentRef.current.target?.page, 200, '待写目标同步夹取')
  harness.runTimers(); await settle(); view = harness.mount(hook)
  const written = api.calls.filter(entry => entry.method === 'progress')
  assert.equal(written.length, 1)
  assert.equal(written[0].payload.bookId, 'bb')
  assert.equal(written[0].payload.percent, progressPercent(pdfPagePercent(200, 200), true))
  assert.equal(pdfPageFromProgress(written[0].payload.percent, 200), 200)
  assert.equal(view.progressIntentRef.current.pending, false, '夹取写回后不滞留待写意图')
})
