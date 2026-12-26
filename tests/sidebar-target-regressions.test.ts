import test from 'node:test'
import assert from 'node:assert/strict'
import { bindRuntime } from '../src/client/runtime.ts'
import { useSidebarReader } from '../src/client/modules/sidebar/use-sidebar-reader.ts'
import { buildReaderResource } from '../src/client/modules/reader/resource.ts'
import { rememberReaderScreen } from '../src/client/modules/reader/screen.ts'
import { REFLOW_BOOKS_KEY } from '../src/client/lib/preferences.ts'

const settle = async (rounds = 4) => { for (let index = 0; index < rounds; index += 1) await new Promise(resolve => setImmediate(resolve)) }
const text = (key: string) => key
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

const defaultToc = [
  { id: 'c1', title: '一', chars: 1, page: 1 },
  { id: 'c2', title: '二', chars: 1, page: 30 },
]

const pdfDetail = (progress: any, toc = defaultToc) => ({
  book: { id: 'b1', title: 'PDF 书', format: 'pdf', mtimeMs: 1, contentKey: 'k' },
  supported: true,
  toc,
  pageCount: 100,
  progress,
})

function createSidebarCall(progress: any, toc = defaultToc) {
  return (async (method: string, payload: any) => {
    if (method === 'sessionBook') return { bookId: 'b1', title: 'PDF 书', format: 'pdf', progress }
    if (method === 'open') return pdfDetail(progress, toc)
    if (method === 'readingProgress') return progress
    if (method === 'chapter') return { chapterId: payload.chapterId, title: payload.chapterId, blocks: [{ type: 'p', text: '正文' }] }
    if (method === 'pageView') return { width: 500, height: 700, pageCount: 100, textItems: [] }
    if (method === 'readerActions') return { actions: [] }
    if (method === 'readerReceipts') return { receipts: [] }
    if (method === 'notes.list') return { notes: [] }
    return {}
  }) as any
}

test('sidebar_pdf_same_book_chapter_jump_keeps_original_visual_chapter', async t => {
  rememberReaderScreen({ kind: 'library' })
  const harness = createHarness()
  t.after(() => harness.cleanup())
  const progress = { chapterId: 'c1', chapterFraction: 0, percent: 0 }
  const call = createSidebarCall(progress)
  const hook = () => useSidebarReader({
    call, t: text, sessionId: 's1',
    useTabInfo: () => ({ tab: { contentId: '', navigation: { revision: 0 } } }),
  })
  harness.mount(hook); await settle(); harness.mount(hook); await settle()
  let view = harness.mount(hook)
  assert.equal(view.mode, 'original', 'PDF 默认原版')
  assert.equal(view.screen.kind === 'book' && view.screen.content.chapterId, 'c1')
  assert.equal(view.visual?.kind === 'pdf' ? view.visual.page : -1, 1)

  assert.equal(await view.selectChapter('b1', 'c2'), true, '同书跳章成功')
  for (let pass = 0; pass < 3; pass += 1) { await settle(); view = harness.mount(hook) }
  assert.equal(view.screen.kind === 'book' && view.screen.content.chapterId, 'c2', '视觉页不得把内容拉回旧章')
  assert.equal(view.visual?.kind === 'pdf' ? view.visual.page : -1, 30, '原版 PDF 跳章同步到目标章首页')
  harness.runTimers()
  await settle()
  view = harness.mount(hook)
  assert.equal(view.screen.kind === 'book' && view.screen.content.chapterId, 'c2', '落定后仍停在目标章')
})

test('sidebar_explicit_pdf_chapter_wins_over_saved_progress', async t => {
  rememberReaderScreen({ kind: 'library' })
  const harness = createHarness()
  t.after(() => harness.cleanup())
  const progress = { chapterId: 'c1', chapterFraction: 0, percent: 0 }
  const call = createSidebarCall(progress)
  const address = buildReaderResource('b1', 'c2')
  const hook = () => useSidebarReader({
    call, t: text, sessionId: 's1',
    useTabInfo: () => ({ tab: { contentId: address, navigation: { revision: 0 } } }),
  })
  harness.mount(hook); await settle(); harness.mount(hook); await settle()
  let view = harness.mount(hook)
  for (let pass = 0; pass < 2; pass += 1) { await settle(); view = harness.mount(hook) }
  assert.equal(view.screen.kind === 'book' && view.screen.content.chapterId, 'c2', '显式章优先于 c1 进度')
  assert.equal(view.visual?.kind === 'pdf' ? view.visual.page : -1, 30, '视觉页使用显式章的目标页')
  assert.equal(view.progressIntentRef.current.target?.chapterId, 'c2')
  assert.equal(view.progressIntentRef.current.target?.page, 30, '待写意图的页也来自显式章')
})

test('sidebar_pdf_without_explicit_chapter_still_uses_saved_progress_page', async t => {
  rememberReaderScreen({ kind: 'library' })
  const harness = createHarness()
  t.after(() => harness.cleanup())
  const progress = { chapterId: 'c1', chapterFraction: 0.2, percent: 50 }
  const call = createSidebarCall(progress)
  const address = buildReaderResource('b1')
  const hook = () => useSidebarReader({
    call, t: text, sessionId: 's1',
    useTabInfo: () => ({ tab: { contentId: address, navigation: { revision: 0 } } }),
  })
  harness.mount(hook); await settle(); harness.mount(hook); await settle()
  let view = harness.mount(hook)
  for (let pass = 0; pass < 2; pass += 1) { await settle(); view = harness.mount(hook) }
  assert.equal(view.screen.kind === 'book' && view.screen.content.chapterId, 'c1')
  assert.equal(view.visual?.kind === 'pdf' ? view.visual.page : -1, 51, '无显式章仍按保存进度还原页码')
  assert.equal(view.progressIntentRef.current.target?.page, 51)
})

test('sidebar_explicit_pdf_chapter_ignores_progress_page_within_the_same_chapter', async t => {
  rememberReaderScreen({ kind: 'library' })
  const harness = createHarness()
  t.after(() => harness.cleanup())
  const progress = { chapterId: 'c2', chapterFraction: 0.5, percent: 50 }
  const call = createSidebarCall(progress)
  const address = buildReaderResource('b1', 'c2')
  const hook = () => useSidebarReader({
    call, t: text, sessionId: 's1',
    useTabInfo: () => ({ tab: { contentId: address, navigation: { revision: 0 } } }),
  })
  harness.mount(hook); await settle(); harness.mount(hook); await settle()
  let view = harness.mount(hook)
  for (let pass = 0; pass < 2; pass += 1) { await settle(); view = harness.mount(hook) }
  assert.equal(view.screen.kind === 'book' && view.screen.content.chapterId, 'c2')
  assert.equal(view.visual?.kind === 'pdf' ? view.visual.page : -1, 30, '显式章目标页不被同章的保存进度页码覆盖')
  assert.equal(view.progressIntentRef.current.target?.page, 30)
})

test('sidebar_same_book_explicit_chapter_update_moves_pdf_visual', async t => {
  rememberReaderScreen({ kind: 'library' })
  const harness = createHarness()
  t.after(() => harness.cleanup())
  const progress = { chapterId: 'c1', chapterFraction: 0, percent: 0 }
  const call = createSidebarCall(progress)
  let address = buildReaderResource('b1', 'c1')
  const hook = () => useSidebarReader({
    call, t: text, sessionId: 's1',
    useTabInfo: () => ({ tab: { contentId: address, navigation: { revision: 0 } } }),
  })
  harness.mount(hook); await settle(); harness.mount(hook); await settle()
  let view = harness.mount(hook)
  assert.equal(view.screen.kind === 'book' && view.screen.content.chapterId, 'c1')
  assert.equal(view.visual?.kind === 'pdf' ? view.visual.page : -1, 1)

  address = buildReaderResource('b1', 'c2')
  harness.mount(hook)
  for (let pass = 0; pass < 3; pass += 1) {
    await settle()
    view = harness.mount(hook)
  }
  assert.equal(view.screen.kind === 'book' && view.screen.content.chapterId, 'c2', '同书显式章节更新不得被旧视觉页拉回')
  assert.equal(view.visual?.kind === 'pdf' ? view.visual.page : -1, 30, '同书显式章节更新同步到目标页')
  assert.equal(view.progressIntentRef.current.target?.chapterId, 'c2')
  assert.equal(view.progressIntentRef.current.target?.page, 30)
})

test('sidebar_same_page_toc_explicit_chapter_update_keeps_target', async t => {
  const denseToc = [
    { id: 'c1', title: '一', chars: 1, page: 1 },
    { id: 'c2', title: '二', chars: 1, page: 1 },
    { id: 'c30', title: '三十', chars: 1, page: 30 },
    { id: 'c31', title: '三十一', chars: 1, page: 30 },
  ]
  for (const [from, to, page] of [['c1', 'c2', 1], ['c30', 'c31', 30]] as const) {
    rememberReaderScreen({ kind: 'library' })
    const harness = createHarness()
    try {
      const progress = { chapterId: from, chapterFraction: 0, percent: 0 }
      const call = createSidebarCall(progress, denseToc)
      let address = buildReaderResource('b1', from)
      const hook = () => useSidebarReader({
        call, t: text, sessionId: 's1',
        useTabInfo: () => ({ tab: { contentId: address, navigation: { revision: 0 } } }),
      })
      harness.mount(hook); await settle(); harness.mount(hook); await settle()
      let view = harness.mount(hook)
      assert.equal(view.screen.kind === 'book' && view.screen.content.chapterId, from)
      assert.equal(view.visual?.kind === 'pdf' ? view.visual.page : -1, page)

      address = buildReaderResource('b1', to)
      harness.mount(hook)
      for (let pass = 0; pass < 3; pass += 1) {
        await settle()
        view = harness.mount(hook)
      }
      assert.equal(view.screen.kind === 'book' && view.screen.content.chapterId, to, `同页 ${page} 的显式目标章节不得被同页首项拉回`)
      assert.equal(view.visual?.kind === 'pdf' ? view.visual.page : -1, page)
      assert.equal(view.progressIntentRef.current.target?.chapterId, to, '待写进度跟随显式目标章节')
    } finally {
      harness.cleanup()
    }
  }
})

test('sidebar_original_pdf_resource_update_to_reflow_keeps_target_chapter', async t => {
  rememberReaderScreen({ kind: 'library' })
  const harness = createHarness()
  t.after(() => harness.cleanup())
  const progress = { chapterId: 'c1', chapterFraction: 0, percent: 0 }
  const call = createSidebarCall(progress)
  let address = buildReaderResource('b1', 'c1')
  const hook = () => useSidebarReader({
    call, t: text, sessionId: 's1',
    useTabInfo: () => ({ tab: { contentId: address, navigation: { revision: 0 } } }),
  })
  harness.mount(hook); await settle(); harness.mount(hook); await settle()
  let view = harness.mount(hook)
  assert.equal(view.mode, 'original')
  assert.equal(view.screen.kind === 'book' && view.screen.content.chapterId, 'c1')

  ;(globalThis as any).window.localStorage.getItem = (key: string) =>
    key === REFLOW_BOOKS_KEY ? JSON.stringify({ b1: true }) : null
  address = buildReaderResource('b1', 'c2')
  harness.mount(hook)
  for (let pass = 0; pass < 3; pass += 1) {
    await settle()
    view = harness.mount(hook)
  }
  assert.equal(view.mode, 'text', '更新后切到重排文字')
  assert.equal(view.screen.kind === 'book' && view.screen.content.chapterId, 'c2', '旧 PDF visual 不得把重排目标拉回')
  assert.equal(view.visual, null)
})

test('sidebar_session_follow_pdf_progress_keeps_target_chapter', async t => {
  for (const transition of ['session', 'revision'] as const) {
    rememberReaderScreen({ kind: 'library' })
    const harness = createHarness()
    try {
      let progress = { chapterId: 'c1', chapterFraction: 0, percent: 0 }
      const baseCall = createSidebarCall(progress)
      const call = (async (method: string, payload: any) => {
        if (method === 'sessionBook') return { bookId: 'b1', title: 'PDF 书', format: 'pdf', progress }
        if (method === 'readingProgress') return progress
        return baseCall(method, payload)
      }) as any
      let sessionId = 's1'
      let revision = 0
      const hook = () => useSidebarReader({
        call, t: text, sessionId,
        useTabInfo: () => ({ tab: { contentId: '', navigation: { revision } } }),
      })
      harness.mount(hook); await settle(); harness.mount(hook); await settle()
      let view = harness.mount(hook)
      assert.equal(view.screen.kind === 'book' && view.screen.content.chapterId, 'c1')
      assert.equal(view.visual?.kind === 'pdf' ? view.visual.page : -1, 1)

      progress = { chapterId: 'c2', chapterFraction: 0.5, percent: 29 }
      if (transition === 'session') sessionId = 's2'
      else revision += 1
      harness.mount(hook)
      for (let pass = 0; pass < 3; pass += 1) {
        await settle()
        view = harness.mount(hook)
      }
      assert.equal(view.screen.kind === 'book' && view.screen.content.chapterId, 'c2', `${transition}: 会话跟随到进度章节，不能被旧 visual 页拉回`)
      assert.equal(view.visual?.kind === 'pdf' ? view.visual.page : -1, 30, `${transition}: 会话跟随同步到进度页`)
    } finally {
      harness.cleanup()
    }
  }
})
