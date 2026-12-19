import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { bindRuntime } from '../src/client/runtime.ts'
import { useSidebarResource } from '../src/client/modules/sidebar/use-sidebar-resource.ts'
import { useSidebarProgress } from '../src/client/modules/sidebar/use-sidebar-progress.ts'
import { useSidebarReader } from '../src/client/modules/sidebar/use-sidebar-reader.ts'
import { buildReaderResource } from '../src/client/modules/reader/resource.ts'
import { markSidebarProgressIntent } from '../src/client/modules/sidebar/navigation.ts'
import type { SidebarProgressIntent } from '../src/client/modules/sidebar/navigation.ts'
import { pdfPageFromProgress, rememberReaderScreen } from '../src/client/modules/reader/screen.ts'
import { createApp } from '../src/host/app.ts'
import { saveProgress } from '../src/host/modules/reading/progress-store.ts'
const settle = async (rounds = 4) => { for (let index = 0; index < rounds; index += 1) await new Promise(resolve => setImmediate(resolve)) }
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
    timers,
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
    drainTimers(): Array<() => void> { const callbacks = [...timers.values()]; timers.clear(); return callbacks },
    runTimers() { for (const callback of this.drainTimers()) callback() },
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

function textScreen(chapterId: string) {
  return {
    kind: 'book',
    detail: {
      book: { id: 'b1', title: '文本书', format: 'txt' },
      supported: true,
      toc: [{ id: 'c1', title: '一', chars: 1 }, { id: 'c2', title: '二', chars: 1 }],
      progress: null,
    },
    content: { chapterId, title: chapterId, blocks: [{ type: 'p', text: '正文' }] },
  } as any
}
function scanDetail(progress: any) {
  return {
    book: { id: 'b1', title: '扫描书', format: 'pdf', mtimeMs: 1, contentKey: 'k' },
    supported: true,
    toc: [{ id: 'scan', title: '扫描书', page: 1 }],
    pageCount: 406,
    scanOnly: true,
    progress,
  } as any
}

test('sidebar_session_progress', async () => {
  for (const sessionProgress of [{ chapterId: 'scan', chapterFraction: 0.01, percent: 1 }, null]) {
    rememberReaderScreen({ kind: 'library' })
    const harness = createHarness()
    try {
      const call = (async (method: string) => {
        if (method === 'sessionBook') return { bookId: 'b1', title: '扫描书', format: 'pdf', progress: sessionProgress }
        if (method === 'open') return scanDetail({ chapterId: 'scan', chapterFraction: 0.5, percent: 50 })
        return {}
      }) as any
      const hook = () => useSidebarResource({
        call, t: (key: string) => key, sessionId: 's1',
        useTabInfo: () => ({ tab: { contentId: '', navigation: { revision: 0 } } }),
      })
      harness.mount(hook); await settle()
      const view = harness.mount(hook)
      assert.equal(view.screen.kind, 'book')
      assert.equal(view.screen.kind === 'book' ? view.screen.detail.progress?.percent : null, 50, '缓存未命中以 open 进度为准')
    } finally {
      harness.cleanup()
    }
  }
  rememberReaderScreen({ kind: 'library' })
  const harness = createHarness()
  let revision = 0
  const call = (async (method: string) => {
    if (method === 'sessionBook') return { bookId: 'b1', title: '扫描书', format: 'pdf', progress: { chapterId: 'scan', percent: 10 } }
    if (method === 'open') return scanDetail({ chapterId: 'scan', percent: 10 })
    return {}
  }) as any
  const hook = () => useSidebarResource({
    call, t: (key: string) => key, sessionId: 's1',
    useTabInfo: () => ({ tab: { contentId: '', navigation: { revision } } }),
  })
  try {
    harness.mount(hook); await settle()
    let view = harness.mount(hook)
    markSidebarProgressIntent(view.progressIntentRef.current)
    const token = view.progressIntentRef.current.token
    revision = 1
    harness.mount(hook); await settle(); view = harness.mount(hook)
    assert.equal(view.progressIntentRef.current.pending, true, '被动会话刷新不丢待写标记')
    assert.equal(view.progressIntentRef.current.token, token)
  } finally {
    harness.cleanup()
  }
})
test('sidebar_scan_pdf_sync', async t => {
  rememberReaderScreen({ kind: 'library' })
  const harness = createHarness()
  t.after(() => harness.cleanup())
  let revision = 0
  let sessionProgress: any = { chapterId: 'scan', chapterFraction: 0.01, percent: 1 }
  const call = (async (method: string) => {
    if (method === 'sessionBook') return { bookId: 'b1', title: '扫描书', format: 'pdf', progress: { ...sessionProgress } }
    if (method === 'open') return scanDetail({ ...sessionProgress })
    if (method === 'readingProgress') return { ...sessionProgress }
    if (method === 'pageView') return { width: 500, height: 700, pageCount: 406, textItems: [] }
    if (method === 'readerActions') return { actions: [] }
    if (method === 'readerReceipts') return { receipts: [] }
    if (method === 'notes.list') return { notes: [] }
    return {}
  }) as any
  const hook = () => useSidebarReader({ call, t: (key: string) => key, sessionId: 's1', useTabInfo: () => ({ tab: { contentId: '', navigation: { revision } } }) })
  harness.mount(hook); await settle(); harness.mount(hook); await settle()
  let view = harness.mount(hook)
  assert.equal(view.visual?.kind, 'pdf')
  if (view.visual?.kind !== 'pdf') return
  assert.equal(view.visual.page, pdfPageFromProgress(1, 406), '初始按会话进度定位扫描版页码')
  sessionProgress = { chapterId: 'scan', chapterFraction: 0.5, percent: 50 }
  revision = 1
  harness.mount(hook); await settle(); harness.mount(hook); await settle(); view = harness.mount(hook)
  assert.equal(view.visual?.kind, 'pdf')
  if (view.visual?.kind !== 'pdf') return
  assert.equal(view.visual.page, pdfPageFromProgress(50, 406), '同书会话进度刷新后视觉页跟随更新')

  view.stepPdfPage(1); await settle(); view = harness.mount(hook)
  const localPage = view.visual?.kind === 'pdf' ? view.visual.page : 0
  assert.equal(localPage, pdfPageFromProgress(50, 406)! + 1)

  revision = 2
  harness.mount(hook); await settle(); harness.mount(hook); await settle(); view = harness.mount(hook)
  assert.equal(view.visual?.kind, 'pdf')
  assert.equal(view.visual?.kind === 'pdf' ? view.visual.page : 0, localPage, '进度未变时保留用户本地翻页')
})
test('sidebar_jump_before_count', async t => {
  rememberReaderScreen({ kind: 'library' })
  const harness = createHarness()
  t.after(() => harness.cleanup())
  const detail = {
    book: { id: 'b1', title: 'PDF', format: 'pdf', mtimeMs: 1, contentKey: 'k' }, supported: true, progress: null,
    toc: [{ id: 'c1', title: '一', chars: 1, page: 1 }, { id: 'c2', title: '二', chars: 1, page: 30 }],
  }
  const call = (async (method: string, payload: any) => {
    if (method === 'sessionBook') return { bookId: 'b1', title: 'PDF', format: 'pdf', progress: null }
    if (method === 'open') return detail
    if (method === 'chapter') return { chapterId: payload.chapterId, title: payload.chapterId, blocks: [{ type: 'p', text: '正文' }] }
    if (method === 'pageView') return new Promise(() => {})
    if (method === 'readerActions') return { actions: [] }
    if (method === 'readerReceipts') return { receipts: [] }
    if (method === 'notes.list') return { notes: [] }
    return {}
  }) as any
  const hook = () => useSidebarReader({ call, t: (key: string) => key, sessionId: 's1', useTabInfo: () => ({ tab: { contentId: '', navigation: { revision: 0 } } }) })
  harness.mount(hook); await settle(); harness.mount(hook); await settle()
  let view = harness.mount(hook)
  assert.equal(view.screen.kind, 'book')
  assert.equal(view.mode, 'original')
  assert.equal(view.pdfPageCount, 0, '页数尚未返回')
  view.goPdfPage(30)
  view = harness.mount(hook)
  assert.equal(view.visual?.kind, 'pdf')
  assert.equal(view.visual?.kind === 'pdf' ? view.visual.page : 0, 30, '目录/页码跳转不因页数未加载变成空操作')
  assert.deepEqual(view.progressIntentRef.current.target, { bookId: 'b1', chapterId: 'c2', page: 30 })
  assert.equal(view.progressIntentRef.current.pending, true)
})
test('sidebar_stale_target_clears', async t => {
  rememberReaderScreen({ kind: 'library' })
  const harness = createHarness()
  t.after(() => harness.cleanup())
  let sessionId = 'sA', revision = 0, bPercent = 10
  const books: Record<string, { bookId: string; title: string }> = { sA: { bookId: 'ba', title: 'A' }, sB: { bookId: 'bb', title: 'B' }, sC: { bookId: 'bc', title: 'C' } }
  const titles: Record<string, string> = { ba: 'A', bb: 'B', bc: 'C' }
  const detailOf = (bookId: string, percent: number) => ({
    book: { id: bookId, title: titles[bookId], format: 'pdf', mtimeMs: 1, contentKey: 'k' },
    supported: true, toc: [{ id: 'scan', title: titles[bookId], page: 1 }], pageCount: 406, scanOnly: true,
    progress: { chapterId: 'scan', chapterFraction: 0, percent },
  })
  const call = (async (method: string, payload: any) => {
    if (method === 'sessionBook') {
      const book = books[payload.sessionId]
      if (!book) return null
      return { ...book, format: 'pdf', progress: { chapterId: 'scan', chapterFraction: 0, percent: book.bookId === 'bb' ? bPercent : 0 } }
    }
    if (method === 'open') return detailOf(payload.bookId, payload.bookId === 'bb' ? bPercent : 0)
    if (method === 'pageView') return { width: 500, height: 700, pageCount: 406, textItems: [] }
    if (method === 'readerActions') return { actions: [] }
    if (method === 'readerReceipts') return { receipts: [] }
    if (method === 'notes.list') return { notes: [] }
    return {}
  }) as any
  const hook = () => useSidebarReader({ call, t: (key: string) => key, sessionId, useTabInfo: () => ({ tab: { contentId: '', navigation: { revision } } }) })
  harness.mount(hook); await settle(); harness.mount(hook); await settle()
  let view = harness.mount(hook)
  assert.equal(view.screen.kind === 'book' && view.screen.detail.book.id, 'ba')
  view.markUserNavigation({ bookId: 'bb', chapterId: 'scan', page: 4 })
  sessionId = 'sC'
  harness.mount(hook); await settle(); view = harness.mount(hook)
  assert.equal(view.screen.kind === 'book' && view.screen.detail.book.id, 'bc')
  assert.equal(view.progressIntentRef.current.pending, false, '目标书未渲染即换书时丢弃目标意图')
  assert.equal(view.progressIntentRef.current.target, undefined)
  sessionId = 'sB'
  harness.mount(hook); await settle(); harness.mount(hook); await settle(); view = harness.mount(hook)
  assert.equal(view.screen.kind === 'book' && view.screen.detail.book.id, 'bb')
  assert.equal(view.visual?.kind === 'pdf' ? view.visual.page : 0, pdfPageFromProgress(10, 406), '初次打开按已存进度定位')
  bPercent = 50; revision = 1
  harness.mount(hook); await settle(); harness.mount(hook); await settle(); view = harness.mount(hook)
  assert.equal(view.visual?.kind === 'pdf' ? view.visual.page : 0, pdfPageFromProgress(50, 406), '同书进度刷新仍跟随目标页')
})
test('sidebar_resource_failure', async t => {
  rememberReaderScreen({ kind: 'library' })
  const harness = createHarness()
  t.after(() => harness.cleanup())
  let address = buildReaderResource('b2'); const tFn = (key: string) => key
  const call = (async (method: string, payload: any) => {
    if (method === 'open') {
      if (payload.bookId === 'b2') return new Promise(() => {})
      if (payload.bookId === 'b3') throw new Error('boom')
      return scanDetail(null)
    }
    if (method === 'sessionBook') return { bookId: 'b1', title: '扫描书', format: 'pdf', progress: null }
    return {}
  }) as any
  const hook = () => useSidebarResource({ call, t: tFn, sessionId: 's1', useTabInfo: () => ({ tab: { contentId: address, navigation: { revision: 0 } } }) })
  harness.mount(hook); await settle()
  let view = harness.mount(hook)
  assert.equal(view.progressIntentRef.current.pending, true)
  assert.equal(view.progressIntentRef.current.target?.bookId, 'b2')
  address = ''
  harness.mount(hook); await settle(); view = harness.mount(hook)
  assert.equal(view.screen.kind, 'book')
  assert.equal(view.progressIntentRef.current.pending, false, '取消的目标书加载不遗留意图')
  assert.equal(view.progressIntentRef.current.target, undefined)
  address = buildReaderResource('b3')
  harness.mount(hook); await settle(); view = harness.mount(hook)
  assert.ok(view.error.includes('boom'))
  assert.equal(view.progressIntentRef.current.pending, false, '失败的目标书加载不遗留意图')
  assert.equal(view.progressIntentRef.current.target, undefined)
})
function createProgressSetup(initialFraction: number) {
  const harness = createHarness()
  const calls: Array<{ method: string; payload: any }> = []
  const call = (async (method: string, payload: any) => { calls.push({ method, payload }); return {} }) as any
  let screen = textScreen('c1')
  let textPager: any = { pageStart: 1, pageEnd: 1, pageTotal: 1, chapterFraction: initialFraction, layoutReady: true }
  const contentRef = { current: null }
  const intent: SidebarProgressIntent = { token: 0, pending: false }
  const progressIntentRef = { current: intent }
  const hook = () => useSidebarProgress({
    call, screen, mode: 'text', textPager, visual: null, pdfPageCount: 0,
    epubPage: 0, epubPageCount: 1, epubMeasured: true, sessionId: 's1',
    activeChapterId: screen.content.chapterId, contentRef, progressIntentRef,
  } as any)
  return {
    harness, intent, hook, progressCalls: () => calls.filter(entry => entry.method === 'progress'),
    setScreen(next: any) { screen = next }, setFraction(fraction: number) { textPager = { ...textPager, chapterFraction: fraction } },
  }
}

test('sidebar_progress_tokens', async () => {
  const stale = createProgressSetup(0)
  try {
    const { harness, intent, hook, progressCalls } = stale
    harness.mount(hook)
    markSidebarProgressIntent(intent)
    stale.setFraction(0.2)
    harness.mount(hook)
    const staleTimers = harness.drainTimers()
    assert.equal(staleTimers.length, 1)
    // 用户已点下一章但章节请求还没返回，旧章定时器先触发。
    markSidebarProgressIntent(intent)
    for (const run of staleTimers) run()
    assert.equal(progressCalls().length, 0, '旧定时器不提交旧章')
    assert.equal(intent.pending, true, '旧定时器不清除新待写意图')
    stale.setScreen(textScreen('c2'))
    stale.setFraction(0.4)
    harness.mount(hook)
    harness.runTimers(); await settle()
    const written = progressCalls()
    assert.equal(written.length, 1)
    assert.equal(written[0].payload.chapterId, 'c2')
    assert.equal(written[0].payload.chapterFraction, 0.4)
    assert.equal(intent.pending, false)
  } finally {
    stale.harness.cleanup()
  }
  const passive = createProgressSetup(0.1)
  try {
    const { harness, intent, hook, progressCalls } = passive
    harness.mount(hook)
    markSidebarProgressIntent(intent)
    harness.mount(hook)
    passive.setScreen(textScreen('c1'))
    harness.mount(hook)
    harness.runTimers(); await settle()
    const written = progressCalls()
    assert.equal(written.length, 1)
    assert.equal(written[0].payload.chapterFraction, 0.1)
    passive.setFraction(0.9)
    harness.mount(hook)
    harness.runTimers(); await settle()
    assert.equal(progressCalls().length, 1, '提交后被动落定不重复写')
  } finally {
    passive.harness.cleanup()
  }
})

test('reading_progress_slim', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-readpilot-progress-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await saveProgress(dir, { b1: { chapterId: 'c1', chapterTitle: '一', chapterFraction: 0.4, percent: 50, updatedAt: 123, secret: 'x' } as any })
  const app = createApp({ dataDir: dir })
  t.after(() => app.dispose())
  const progress = await app.router.handle('readingProgress', { bookId: 'b1' })
  assert.deepEqual(progress, { chapterId: 'c1', chapterTitle: '一', chapterFraction: 0.4, percent: 50, updatedAt: 123 })
  assert.equal(await app.router.handle('readingProgress', { bookId: 'missing' }), null)
  assert.deepEqual(await app.api.readingProgress({ bookId: 'b1' }), progress)
})
