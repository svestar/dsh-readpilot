import test from 'node:test'
import assert from 'node:assert/strict'
import { bindRuntime } from '../src/client/runtime.ts'
import { useSidebarProgress } from '../src/client/modules/sidebar/use-sidebar-progress.ts'
import { useSidebarResource } from '../src/client/modules/sidebar/use-sidebar-resource.ts'
import { buildReaderResource } from '../src/client/modules/reader/resource.ts'
import { pdfPageFromProgress, rememberReaderScreen, visualForChapter } from '../src/client/modules/reader/screen.ts'
import { pdfPagePercent, progressPercent } from '../src/client/modules/reader/paging.ts'
import { markSidebarProgressIntent } from '../src/client/modules/sidebar/navigation.ts'

const settleAsync = () => new Promise(resolve => setImmediate(resolve))

function stubPrimitives() {
  bindRuntime((name: string) => {
    if (name === 'react') return (globalThis as any).__syncReact
    if (name === 'react-dom') return { createPortal: (node: any) => node }
    if (name === '@deepseek-ai/dsh-client-ui-primitives/client') return { Modal: 'Modal', Tooltip: 'Tooltip', Toast: 'Toast', MarkdownText: 'MarkdownText' }
    throw new Error(`unexpected require: ${name}`)
  })
}

/** 资源 hook 的最小 React harness：支持 state/ref/callback/memo/effect 依赖与 cleanup。 */
function createResourceHarness() {
  const states: any[] = [], refs: any[] = []
  const memos: Array<{ deps?: any[]; value: any }> = []
  const slots: Array<{ deps?: any[]; cleanup?: () => void }> = []
  let hookIndex = 0, effectIndex = 0, dirty = false
  let pending: Array<{ slot: number; fn: () => any; deps?: any[] }> = []
  const sameDeps = (left?: any[], right?: any[]) => Boolean(left && right && left.length === right.length && left.every((value, index) => Object.is(value, right[index])))
  const React = {
    createElement: () => null,
    useRef(initial: any) { const index = hookIndex++; refs[index] ??= { current: initial }; return refs[index] },
    useState(initial: any) {
      const index = hookIndex++
      if (!(index in states)) states[index] = typeof initial === 'function' ? initial() : initial
      return [states[index], (value: any) => {
        const next = typeof value === 'function' ? value(states[index]) : value
        if (!Object.is(next, states[index])) { states[index] = next; dirty = true }
      }]
    },
    useCallback(fn: any, deps?: any[]) {
      const index = hookIndex++
      if (memos[index] && sameDeps(memos[index].deps, deps)) return memos[index].value
      memos[index] = { deps, value: fn }
      return fn
    },
    useMemo(factory: () => any, deps?: any[]) {
      const index = hookIndex++
      if (memos[index] && sameDeps(memos[index].deps, deps)) return memos[index].value
      const value = factory()
      memos[index] = { deps, value }
      return value
    },
    useEffect(fn: () => any, deps?: any[]) {
      const slot = effectIndex++
      if (!slots[slot]?.deps || !deps || !sameDeps(slots[slot].deps, deps)) pending.push({ slot, fn, deps })
    },
    Component: class {},
  }
  ;(globalThis as any).__syncReact = React
  stubPrimitives()
  return {
    mount<T>(useHook: () => T): T {
      let result!: T
      for (let pass = 0; pass < 12; pass += 1) {
        hookIndex = 0; effectIndex = 0; pending = []; dirty = false
        result = useHook()
        const effects = pending; pending = []
        for (const item of effects) {
          slots[item.slot]?.cleanup?.()
          const cleanup = item.fn()
          slots[item.slot] = { deps: item.deps, cleanup: typeof cleanup === 'function' ? cleanup : undefined }
        }
        if (!dirty && pending.length === 0) break
      }
      return result
    },
  }
}

/** 侧栏进度 hook 的最小 React harness：手动控制 effect 刷新与定时器。 */
function createProgressHarness(initial: {
  screen: any
  mode?: 'text' | 'original'
  visual?: any
  pdfPageCount?: number
  chapterFraction?: number
  epubPage?: number
  epubPageCount?: number
  epubMeasured?: boolean
}) {
  const states: any[] = [], refs: any[] = [], timers = new Map<number, () => void>()
  const calls: Array<{ method: string; payload: any }> = []
  const effectSlots: Array<{ deps?: readonly unknown[]; cleanup?: () => void }> = []
  let effects: Array<{ slot: number; fn: () => void | (() => void); deps?: readonly unknown[] }> = []
  let hookIndex = 0, effectIndex = 0, timerId = 0
  const sameDeps = (left?: readonly unknown[], right?: readonly unknown[]) =>
    Boolean(left && right && left.length === right.length && left.every((value, index) => Object.is(value, right[index])))
  const React = {
    createElement: () => null,
    useRef(initialValue: any) { const index = hookIndex++; refs[index] ??= { current: initialValue }; return refs[index] },
    useState(initialValue: any) {
      const index = hookIndex++
      if (!(index in states)) states[index] = typeof initialValue === 'function' ? initialValue() : initialValue
      return [states[index], (value: any) => {
        states[index] = typeof value === 'function' ? value(states[index]) : value
      }]
    },
    useCallback: (callback: any) => callback,
    useMemo: (factory: any) => factory(),
    useEffect(fn: () => void | (() => void), deps?: readonly unknown[]) {
      const slot = effectIndex++
      if (!effectSlots[slot]?.deps || !deps || !sameDeps(effectSlots[slot].deps, deps)) {
        effects.push({ slot, fn, deps })
      }
    },
    Component: class {},
  }
  ;(globalThis as any).__syncReact = React
  stubPrimitives()
  ;(globalThis as any).window = {
    setTimeout: (callback: () => void) => { timers.set(++timerId, callback); return timerId },
    clearTimeout: (id: number) => { timers.delete(id) },
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent: () => true,
  }
  const call = (async (method: string, payload: any) => {
    calls.push({ method, payload })
    return {}
  }) as any
  const state = {
    screen: initial.screen,
    mode: initial.mode ?? 'original',
    visual: initial.visual ?? null,
    pdfPageCount: initial.pdfPageCount ?? 406,
    textPager: { pageStart: 1, pageEnd: 1, pageTotal: 1, chapterFraction: initial.chapterFraction ?? 0, layoutReady: true },
    epubPage: initial.epubPage ?? 0,
    epubPageCount: initial.epubPageCount ?? 1,
    epubMeasured: initial.epubMeasured ?? true,
  }
  const intent = { token: 0, pending: false as boolean }
  const progressIntentRef = { current: intent }
  return {
    state,
    progressIntentRef,
    navigate() { markSidebarProgressIntent(intent) },
    progressCalls: () => calls.filter(entry => entry.method === 'progress'),
    companionCalls: () => calls.filter(entry => entry.method === 'companionContext'),
    render() {
      hookIndex = 0
      effectIndex = 0
      effects = []
      return useSidebarProgress({
        call,
        screen: state.screen,
        mode: state.mode,
        textPager: state.textPager,
        visual: state.visual,
        pdfPageCount: state.pdfPageCount,
        epubPage: state.epubPage,
        epubPageCount: state.epubPageCount,
        epubMeasured: state.epubMeasured,
        sessionId: 's1',
        activeChapterId: state.screen.kind === 'book' ? state.screen.content.chapterId : null,
        contentRef: { current: null },
        progressIntentRef,
      } as any)
    },
    flush() {
      const queue = effects
      effects = []
      for (const item of queue) {
        effectSlots[item.slot]?.cleanup?.()
        const cleanup = item.fn()
        effectSlots[item.slot] = { deps: item.deps, cleanup: typeof cleanup === 'function' ? cleanup : undefined }
      }
    },
    runTimers() {
      for (const callback of [...timers.values()]) callback()
      timers.clear()
    },
  }
}

function scanScreen(progress: any) {
  return {
    kind: 'book',
    detail: {
      book: { id: 'b1', title: '扫描书', format: 'pdf' },
      supported: true,
      toc: [{ id: 'scan', title: '扫描书', page: 1 }],
      pageCount: 406,
      scanOnly: true,
      progress,
    },
    content: { chapterId: 'scan', title: '扫描书', blocks: [] },
  } as any
}

const STALE_PROGRESS = { chapterId: 'scan', chapterFraction: 0.01, percent: 1 }
const LATEST_PROGRESS = { chapterId: 'scan', chapterFraction: 0.5, percent: 50 }

test('sidebar_reuses_progress', async t => {
  const harness = createResourceHarness()
  const previousDocument = (globalThis as any).document
  ;(globalThis as any).document = { addEventListener() {}, removeEventListener() {} }
  t.after(() => {
    rememberReaderScreen({ kind: 'library' })
    if (previousDocument === undefined) delete (globalThis as any).document
    else (globalThis as any).document = previousDocument
  })
  rememberReaderScreen(scanScreen(STALE_PROGRESS))
  const opened: string[] = []
  const call = (async (method: string, payload: any) => {
    if (method === 'sessionBook') return { bookId: 'b1', title: '扫描书', format: 'pdf', progress: LATEST_PROGRESS }
    if (method === 'open') { opened.push(payload.bookId); return scanScreen(STALE_PROGRESS).detail }
    return {}
  }) as any
  const render = () => harness.mount(() => useSidebarResource({
    call, t: (key: string) => key, sessionId: 's1', useTabInfo: () => ({ tab: { contentId: '', navigation: { revision: 0 } } }),
  }))
  render()
  await settleAsync()
  const view = render()
  assert.deepEqual(opened, [], '复用主阅读器详情不重复 open')
  assert.equal(view.screen.kind, 'book')
  assert.equal((view.screen as any).detail.progress?.percent, 50, '复用详情时进度取 sessionBook 最新快照')
  const latestPage = pdfPageFromProgress(50, 406)!
  const visual = visualForChapter((view.screen as any).detail, 'scan', false, (view.screen as any).detail.progress)
  assert.equal(visual?.kind, 'pdf')
  if (visual?.kind === 'pdf') assert.equal(visual.page, latestPage, '扫描版按最新百分比定位而非旧详情进度')

  const progressHarness = createProgressHarness({ screen: view.screen, visual: { kind: 'pdf', page: latestPage + 1, scale: 1.5 } })
  progressHarness.navigate()
  progressHarness.render()
  progressHarness.flush()
  progressHarness.runTimers()
  const written = progressHarness.progressCalls()
  assert.equal(written.length, 1)
  assert.equal(written[0].payload.percent, progressPercent(pdfPagePercent(latestPage + 1, 406), true), '侧栏翻页写回基于最新页而非旧进度')
  assert.ok(written[0].payload.percent > 40)
})

test('sidebar_resource_progress', async t => {
  const harness = createResourceHarness()
  const previousDocument = (globalThis as any).document
  ;(globalThis as any).document = { addEventListener() {}, removeEventListener() {} }
  t.after(() => {
    rememberReaderScreen({ kind: 'library' })
    if (previousDocument === undefined) delete (globalThis as any).document
    else (globalThis as any).document = previousDocument
  })
  rememberReaderScreen(scanScreen(STALE_PROGRESS))
  const address = buildReaderResource('b1')
  const opened: string[] = []
  const called = new Set<string>()
  const call = (async (method: string, payload: any) => {
    called.add(method)
    if (method === 'readingProgress') return LATEST_PROGRESS
    if (method === 'open') { opened.push(payload.bookId); return scanScreen(STALE_PROGRESS).detail }
    return {}
  }) as any
  const render = () => harness.mount(() => useSidebarResource({
    call, t: (key: string) => key, useTabInfo: () => ({ tab: { contentId: address, navigation: { revision: 0 } } }),
  }))
  render()
  await settleAsync()
  const view = render()
  assert.deepEqual(opened, [], '资源地址复用主阅读器详情不重复 open')
  assert.equal(view.screen.kind, 'book')
  assert.equal((view.screen as any).detail.progress?.percent, 50, '资源路径进度取轻量接口最新值')
  assert.equal(called.has('readingProgress'), true)
  assert.equal(called.has('state'), false, '侧栏缓存命中不调用完整 state')
  assert.equal((view.screen as any).content.chapterId, 'scan')
  const visual = visualForChapter((view.screen as any).detail, (view.screen as any).content.chapterId, false, (view.screen as any).detail.progress)
  assert.equal(visual?.kind, 'pdf')
  if (visual?.kind === 'pdf') assert.equal(visual.page, pdfPageFromProgress(50, 406))
})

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

test('sidebar_pending_progress_kept', async () => {
  const harness = createProgressHarness({ screen: textScreen('c1'), mode: 'text', chapterFraction: 0 })
  harness.render()
  harness.flush()
  harness.runTimers()
  assert.equal(harness.progressCalls().length, 0)

  // 用户跳转章节后立即切到新章，随后布局测量再次变化。
  harness.navigate()
  harness.state.screen = textScreen('c2')
  harness.state.textPager = { ...harness.state.textPager, chapterFraction: 0.4 }
  harness.render()
  harness.flush()
  harness.state.textPager = { ...harness.state.textPager, chapterFraction: 0.6 }
  harness.render()
  harness.flush()
  harness.runTimers()
  await Promise.resolve()
  const written = harness.progressCalls()
  assert.equal(written.length, 1, '依赖变化只重置定时器，不丢失待写意图')
  assert.equal(written[0].payload.chapterId, 'c2')
  assert.equal(written[0].payload.chapterTitle, '二')
  assert.equal(written[0].payload.chapterFraction, 0.6)
  assert.equal(written[0].payload.percent, 80)
  assert.equal(harness.progressIntentRef.current.pending, false, '提交后才清待写标记')

  harness.state.textPager = { ...harness.state.textPager, chapterFraction: 0.9 }
  harness.render()
  harness.flush()
  harness.runTimers()
  assert.equal(harness.progressCalls().length, 1, '提交后被动落定不再补写')
})

test('sidebar_epub_unmeasured', () => {
  const screen = {
    kind: 'book',
    detail: { book: { id: 'b1', title: '书', format: 'epub' }, toc: [{ id: 'c1', title: '一' }, { id: 'c2', title: '二' }] },
    content: { chapterId: 'c2', title: '二', blocks: [] },
  } as any
  const harness = createProgressHarness({
    screen,
    visual: { kind: 'epub', href: 'ch2.xhtml' },
    epubPage: 0,
    epubPageCount: 1,
    epubMeasured: false,
  })
  harness.navigate()
  const unmeasured = harness.render()
  harness.flush()
  harness.runTimers()
  assert.equal(unmeasured.chapterFraction, 0)
  assert.equal(harness.progressCalls().length, 0, '未测量不写章末 100%')
  assert.equal(harness.progressIntentRef.current.pending, true, '待写意图等待测量落定')

  harness.state.epubMeasured = true
  harness.state.epubPage = 0
  harness.state.epubPageCount = 1
  const measured = harness.render()
  harness.flush()
  harness.runTimers()
  assert.equal(measured.readingPercent, 100, '已测量的单页末章仍为 100%')
  const written = harness.progressCalls()
  assert.equal(written.length, 1)
  assert.equal(written[0].payload.chapterFraction, 1)
  assert.equal(written[0].payload.percent, 100)
})

test('sidebar_effect_deps', () => {
  const harness = createProgressHarness({ screen: textScreen('c1'), mode: 'text' })
  harness.render()
  harness.flush()
  assert.equal(harness.companionCalls().length, 1)
  harness.render()
  harness.flush()
  assert.equal(harness.companionCalls().length, 1, '依赖未变不重跑 effect')
  harness.state.textPager = { ...harness.state.textPager, pageStart: 2, pageEnd: 2 }
  harness.render()
  harness.flush()
  assert.equal(harness.companionCalls().length, 2, '依赖变化后重跑 effect')
})
