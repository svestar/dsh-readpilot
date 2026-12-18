import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { bindRuntime } from '../src/client/runtime.ts'
import { useSidebarResource } from '../src/client/modules/sidebar/use-sidebar-resource.ts'
import { useSidebarProgress } from '../src/client/modules/sidebar/use-sidebar-progress.ts'
import { useSidebarReader } from '../src/client/modules/sidebar/use-sidebar-reader.ts'
import { markSidebarProgressIntent } from '../src/client/modules/sidebar/navigation.ts'
import type { SidebarProgressIntent } from '../src/client/modules/sidebar/navigation.ts'
import { pdfPageFromProgress, rememberReaderScreen } from '../src/client/modules/reader/screen.ts'
import { createApp } from '../src/host/app.ts'
import { saveProgress } from '../src/host/modules/reading/progress-store.ts'

const settle = async (rounds = 4) => {
  for (let index = 0; index < rounds; index += 1) await new Promise(resolve => setImmediate(resolve))
}

const sameDeps = (left?: readonly unknown[], right?: readonly unknown[]) =>
  Boolean(left && right && left.length === right.length && left.every((value, index) => Object.is(value, right[index])))

/** 支持依赖比较、effect cleanup、外部存储与可控定时器的最小 React harness。 */
function createHarness() {
  const states: any[] = []
  const refs: any[] = []
  const memos: Array<{ deps?: readonly unknown[]; value: any }> = []
  const slots: Array<{ deps?: readonly unknown[]; cleanup?: () => void }> = []
  const timers = new Map<number, () => void>()
  const raf: Array<() => void> = []
  let hookIndex = 0
  let effectIndex = 0
  let timerId = 0
  let dirty = false
  let pending: Array<{ slot: number; fn: () => void | (() => void); deps?: readonly unknown[] }> = []
  const React = {
    createElement: (type: any, props: any, ...children: any[]) => ({ type, props, children }),
    useRef(initial: any) {
      const index = hookIndex++
      refs[index] ??= { current: initial }
      return refs[index]
    },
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
      if (memos[index] && deps !== undefined && sameDeps(memos[index].deps, deps)) return memos[index].value
      memos[index] = { deps, value: fn }
      return fn
    },
    useMemo(factory: () => any, deps?: readonly unknown[]) {
      const index = hookIndex++
      if (memos[index] && deps !== undefined && sameDeps(memos[index].deps, deps)) return memos[index].value
      const value = factory()
      memos[index] = { deps, value }
      return value
    },
    useEffect(fn: () => void | (() => void), deps?: readonly unknown[]) {
      const slot = effectIndex++
      if (!slots[slot]?.deps || !deps || !sameDeps(slots[slot].deps, deps)) pending.push({ slot, fn, deps })
    },
    useSyncExternalStore(_subscribe: any, getSnapshot: any) {
      hookIndex += 1
      return getSnapshot()
    },
    Component: class {},
  }
  bindRuntime((name: string) => {
    if (name === 'react') return React
    if (name === 'react-dom') return { createPortal: (node: any) => node }
    if (name === '@deepseek-ai/dsh-client-ui-primitives/client') return { Modal: 'Modal', Tooltip: 'Tooltip', Toast: 'Toast', MarkdownText: 'MarkdownText' }
    throw new Error(`unexpected require: ${name}`)
  })
  const previous = {
    window: (globalThis as any).window,
    document: (globalThis as any).document,
    raf: (globalThis as any).requestAnimationFrame,
    cancel: (globalThis as any).cancelAnimationFrame,
    observer: (globalThis as any).ResizeObserver,
  }
  ;(globalThis as any).window = {
    localStorage: { getItem: () => null, setItem() {} },
    matchMedia: () => ({ matches: false }),
    innerWidth: 1200,
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent: () => true,
    getComputedStyle: () => ({ width: '800px', paddingLeft: '0', paddingRight: '0', paddingTop: '0', paddingBottom: '0' }),
    setTimeout: (fn: () => void) => { const id = ++timerId; timers.set(id, fn); return id },
    clearTimeout: (id: number) => { timers.delete(id) },
  }
  ;(globalThis as any).document = {
    visibilityState: 'visible',
    addEventListener() {},
    removeEventListener() {},
    getSelection: () => null,
  }
  ;(globalThis as any).requestAnimationFrame = (fn: () => void) => { raf.push(fn); const id = raf.length; fn(); return id }
  ;(globalThis as any).cancelAnimationFrame = () => {}
  ;(globalThis as any).ResizeObserver = class {
    observe() {}
    disconnect() {}
  }
  return {
    timers,
    mount<T>(hook: () => T): T {
      let result!: T
      for (let pass = 0; pass < 20; pass += 1) {
        hookIndex = 0
        effectIndex = 0
        pending = []
        dirty = false
        result = hook()
        const effects = pending
        pending = []
        for (const item of effects) {
          slots[item.slot]?.cleanup?.()
          const cleanup = item.fn()
          slots[item.slot] = { deps: item.deps, cleanup: typeof cleanup === 'function' ? cleanup : undefined }
        }
        if (!dirty && pending.length === 0) break
      }
      return result
    },
    drainTimers(): Array<() => void> {
      const callbacks = [...timers.values()]
      timers.clear()
      return callbacks
    },
    runTimers() {
      for (const callback of this.drainTimers()) callback()
    },
    cleanup() {
      for (const slot of slots) slot?.cleanup?.()
      slots.length = 0
      timers.clear()
      rememberReaderScreen({ kind: 'library' })
      if (previous.window === undefined) delete (globalThis as any).window
      else (globalThis as any).window = previous.window
      if (previous.document === undefined) delete (globalThis as any).document
      else (globalThis as any).document = previous.document
      if (previous.raf === undefined) delete (globalThis as any).requestAnimationFrame
      else (globalThis as any).requestAnimationFrame = previous.raf
      if (previous.cancel === undefined) delete (globalThis as any).cancelAnimationFrame
      else (globalThis as any).cancelAnimationFrame = previous.cancel
      if (previous.observer === undefined) delete (globalThis as any).ResizeObserver
      else (globalThis as any).ResizeObserver = previous.observer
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
  for (const sessionProgress of [
    { chapterId: 'scan', chapterFraction: 0.01, percent: 1 },
    null,
  ]) {
    rememberReaderScreen({ kind: 'library' })
    const harness = createHarness()
    try {
      const call = (async (method: string) => {
        if (method === 'sessionBook') return { bookId: 'b1', title: '扫描书', format: 'pdf', progress: sessionProgress }
        if (method === 'open') return scanDetail({ chapterId: 'scan', chapterFraction: 0.5, percent: 50 })
        return {}
      }) as any
      const hook = () => useSidebarResource({
        call,
        t: (key: string) => key,
        sessionId: 's1',
        useTabInfo: () => ({ tab: { contentId: '', navigation: { revision: 0 } } }),
      })
      harness.mount(hook)
      await settle()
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
    call,
    t: (key: string) => key,
    sessionId: 's1',
    useTabInfo: () => ({ tab: { contentId: '', navigation: { revision } } }),
  })
  try {
    harness.mount(hook)
    await settle()
    let view = harness.mount(hook)
    markSidebarProgressIntent(view.progressIntentRef.current)
    const token = view.progressIntentRef.current.token
    revision = 1
    harness.mount(hook)
    await settle()
    view = harness.mount(hook)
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
    if (method === 'companionContext' || method === 'progress') return {}
    if (method === 'readerActions') return { actions: [] }
    if (method === 'readerReceipts') return { receipts: [] }
    if (method === 'notes.list') return { notes: [] }
    return {}
  }) as any
  const hook = () => useSidebarReader({
    call,
    t: (key: string) => key,
    sessionId: 's1',
    useTabInfo: () => ({ tab: { contentId: '', navigation: { revision } } }),
  })
  harness.mount(hook)
  await settle()
  let view = harness.mount(hook)
  await settle()
  view = harness.mount(hook)
  assert.equal(view.visual?.kind, 'pdf')
  if (view.visual?.kind !== 'pdf') return
  assert.equal(view.visual.page, pdfPageFromProgress(1, 406), '初始按会话进度定位扫描版页码')

  sessionProgress = { chapterId: 'scan', chapterFraction: 0.5, percent: 50 }
  revision = 1
  harness.mount(hook)
  await settle()
  view = harness.mount(hook)
  await settle()
  view = harness.mount(hook)
  assert.equal(view.visual?.kind, 'pdf')
  if (view.visual?.kind !== 'pdf') return
  assert.equal(view.visual.page, pdfPageFromProgress(50, 406), '同书会话进度刷新后视觉页跟随更新')

  view.stepPdfPage(1)
  await settle()
  view = harness.mount(hook)
  const localPage = view.visual?.kind === 'pdf' ? view.visual.page : 0
  assert.equal(localPage, pdfPageFromProgress(50, 406)! + 1)

  revision = 2
  harness.mount(hook)
  await settle()
  view = harness.mount(hook)
  await settle()
  view = harness.mount(hook)
  assert.equal(view.visual?.kind, 'pdf')
  if (view.visual?.kind !== 'pdf') return
  assert.equal(view.visual.page, localPage, '进度未变时保留用户本地翻页')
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
    harness, intent, hook,
    progressCalls: () => calls.filter(entry => entry.method === 'progress'),
    setScreen(next: any) { screen = next },
    setFraction(fraction: number) { textPager = { ...textPager, chapterFraction: fraction } },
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
    harness.runTimers()
    await settle()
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
    harness.runTimers()
    await settle()
    const written = progressCalls()
    assert.equal(written.length, 1)
    assert.equal(written[0].payload.chapterFraction, 0.1)

    passive.setFraction(0.9)
    harness.mount(hook)
    harness.runTimers()
    await settle()
    assert.equal(progressCalls().length, 1, '提交后被动落定不重复写')
  } finally {
    passive.harness.cleanup()
  }
})

test('reading_progress_slim', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-readpilot-progress-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await saveProgress(dir, {
    b1: { chapterId: 'c1', chapterTitle: '一', chapterFraction: 0.4, percent: 50, updatedAt: 123, secret: 'x' } as any,
  })
  const app = createApp({ dataDir: dir })
  t.after(() => app.dispose())
  const progress = await app.router.handle('readingProgress', { bookId: 'b1' })
  assert.deepEqual(progress, { chapterId: 'c1', chapterTitle: '一', chapterFraction: 0.4, percent: 50, updatedAt: 123 })
  assert.equal(await app.router.handle('readingProgress', { bookId: 'missing' }), null)
  assert.deepEqual(await app.api.readingProgress({ bookId: 'b1' }), progress)
})
