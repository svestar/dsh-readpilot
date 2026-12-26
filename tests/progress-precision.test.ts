import test from 'node:test'
import assert from 'node:assert/strict'
import { bindRuntime } from '../src/client/runtime.ts'
import { pdfPagePercent, progressPercent } from '../src/client/modules/reader/paging.ts'
import { pdfPageFromProgress, visualForChapter } from '../src/client/modules/reader/screen.ts'
import { useReadingProgress } from '../src/client/modules/reader/use-reading-progress.ts'
import { useSidebarProgress } from '../src/client/modules/sidebar/use-sidebar-progress.ts'
import { markSidebarProgressIntent, preserveSidebarVisual } from '../src/client/modules/sidebar/navigation.ts'

function scanScreen(pageCount: number, progress: any = null, bookId = 'b1') {
  return {
    kind: 'book',
    detail: {
      book: { id: bookId, title: '扫描书', format: 'pdf' },
      supported: true,
      toc: [{ id: 'scan', title: '扫描书', page: 1 }],
      pageCount,
      scanOnly: true,
      progress,
    },
    content: { chapterId: 'scan', title: '扫描书', blocks: [] },
  } as any
}

function bindReact(React: any) {
  bindRuntime((name: string) => {
    if (name === 'react') return React
    if (name === 'react-dom') return { createPortal: (node: any) => node }
    if (name === '@deepseek-ai/dsh-client-ui-primitives/client') return { Modal: 'Modal', Tooltip: 'Tooltip', Toast: 'Toast', MarkdownText: 'MarkdownText' }
    throw new Error(`unexpected require: ${name}`)
  })
}

function installGlobals() {
  const timers = new Map<number, () => void>()
  let timerId = 0
  const previous = {
    window: (globalThis as any).window,
    raf: (globalThis as any).requestAnimationFrame,
    cancel: (globalThis as any).cancelAnimationFrame,
  }
  ;(globalThis as any).window = {
    localStorage: { getItem: () => null, setItem() {} },
    matchMedia: () => ({ matches: false }),
    innerWidth: 1400,
    addEventListener() {},
    removeEventListener() {},
    getComputedStyle: () => ({ width: '800px', paddingLeft: '0', paddingRight: '0', paddingTop: '0', paddingBottom: '0' }),
    setTimeout: (fn: () => void) => { timers.set(++timerId, fn); return timerId },
    clearTimeout: (id: number) => { timers.delete(id) },
  }
  ;(globalThis as any).requestAnimationFrame = (fn: () => void) => { fn(); return 0 }
  ;(globalThis as any).cancelAnimationFrame = () => {}
  return {
    runTimers() {
      for (const run of [...timers.values()]) run()
      timers.clear()
    },
    restore() {
      const restore = (key: string, value: any) => {
        if (value === undefined) delete (globalThis as any)[key]
        else (globalThis as any)[key] = value
      }
      restore('window', previous.window)
      restore('requestAnimationFrame', previous.raf)
      restore('cancelAnimationFrame', previous.cancel)
    },
  }
}

function sameDeps(left?: readonly unknown[], right?: readonly unknown[]) {
  return Boolean(left && right && left.length === right.length && left.every((value, index) => Object.is(value, right[index])))
}

/** 支持 state/ref/memo、依赖比较与 cleanup 的最小 React harness。 */
function createHookHarness() {
  const states: any[] = [], refs: any[] = []
  const memos: Array<{ deps?: readonly unknown[]; value: any }> = []
  const slots: Array<{ deps?: readonly unknown[]; cleanup?: () => void }> = []
  let hookIndex = 0, effectIndex = 0, dirty = false
  let pending: Array<{ slot: number; fn: () => any; deps?: readonly unknown[] }> = []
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
    useCallback(fn: any, deps?: readonly unknown[]) {
      const index = hookIndex++
      if (memos[index] && sameDeps(memos[index].deps, deps)) return memos[index].value
      memos[index] = { deps, value: fn }
      return fn
    },
    useMemo(factory: () => any, deps?: readonly unknown[]) {
      const index = hookIndex++
      if (memos[index] && sameDeps(memos[index].deps, deps)) return memos[index].value
      const value = factory()
      memos[index] = { deps, value }
      return value
    },
    useEffect(fn: () => any, deps?: readonly unknown[]) {
      const slot = effectIndex++
      if (!slots[slot]?.deps || !deps || !sameDeps(slots[slot].deps, deps)) pending.push({ slot, fn, deps })
    },
    useSyncExternalStore(_subscribe: any, getSnapshot: any) { hookIndex += 1; return getSnapshot() },
    Component: class {},
  }
  bindReact(React)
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
    cleanup() { for (const slot of slots) slot?.cleanup?.(); slots.length = 0 },
  }
}

function createSidebarHarness(options: { screen: any; visual: any; pdfPageCount: number }) {
  const states: any[] = [], refs: any[] = []
  const calls: Array<{ method: string; payload: any }> = []
  let effects: Array<() => void | (() => void)> = []
  let cleanups: Array<() => void> = []
  let hookIndex = 0
  const React = {
    createElement: () => null,
    useRef(initial: any) { const index = hookIndex++; refs[index] ??= { current: initial }; return refs[index] },
    useState(initial: any) {
      const index = hookIndex++
      if (!(index in states)) states[index] = typeof initial === 'function' ? initial() : initial
      return [states[index], (value: any) => { states[index] = typeof value === 'function' ? value(states[index]) : value }]
    },
    useCallback: (callback: any) => callback,
    useMemo: (factory: any) => factory(),
    useEffect(effect: () => void | (() => void)) { effects.push(effect) },
    Component: class {},
  }
  bindReact(React)
  const call = (async (method: string, payload: any) => {
    calls.push({ method, payload })
    return {}
  }) as any
  const intent: any = { token: 0, pending: false }
  const progressIntentRef = { current: intent }
  return {
    intent,
    progressCalls: () => calls.filter(entry => entry.method === 'progress'),
    render() {
      hookIndex = 0
      effects = []
      useSidebarProgress({
        call,
        screen: options.screen,
        mode: 'original',
        textPager: { pageStart: 1, pageEnd: 1, pageTotal: 1, chapterFraction: 0, layoutReady: true },
        visual: options.visual,
        pdfPageCount: options.pdfPageCount,
        epubPage: 0,
        epubPageCount: 1,
        epubMeasured: true,
        sessionId: 's1',
        activeChapterId: options.screen.content.chapterId,
        contentRef: { current: null },
        progressIntentRef,
      } as any)
    },
    flush() {
      const pending = effects
      effects = []
      for (const cleanup of cleanups) cleanup()
      cleanups = []
      for (const effect of pending) {
        const cleanup = effect()
        if (typeof cleanup === 'function') cleanups.push(cleanup)
      }
    },
  }
}

test('pdf_progress_percent_roundtrips_large_page_count', () => {
  for (const count of [406, 1001, 1500]) {
    for (const page of [1, 2, 3, 4, Math.floor(count / 2), count - 1, count]) {
      const percent = progressPercent(pdfPagePercent(page, count), true)
      assert.equal(pdfPageFromProgress(percent, count), page, `${count} 页 PDF 第 ${page} 页往返`)
    }
  }
  assert.equal(progressPercent(pdfPagePercent(3, 1500), false), 0.1, '非 PDF 进度保持 0.1% 精度')
})

test('sidebar_scan_pdf_progress_roundtrips_large_page_count', t => {
  const globals = installGlobals()
  t.after(() => globals.restore())
  const screen = scanScreen(1500, { chapterId: 'scan', chapterFraction: 0.001, percent: progressPercent(pdfPagePercent(1, 1500), true) })
  const harness = createSidebarHarness({ screen, visual: { kind: 'pdf', page: 3, scale: 1.5 }, pdfPageCount: 1500 })
  markSidebarProgressIntent(harness.intent, { bookId: 'b1', chapterId: 'scan', page: 3 })
  harness.render()
  harness.flush()
  globals.runTimers()
  const written = harness.progressCalls()
  assert.equal(written.length, 1)
  assert.equal(pdfPageFromProgress(written[0].payload.percent, 1500), 3, '1500 页第 3 页写回的百分比可还原第 3 页')

  const refreshedDetail = {
    ...screen.detail,
    progress: { chapterId: 'scan', chapterFraction: 0.001, percent: written[0].payload.percent },
  }
  const restored = visualForChapter(refreshedDetail, 'scan', false, refreshedDetail.progress)
  assert.equal(restored?.kind, 'pdf')
  assert.equal(restored?.kind === 'pdf' ? restored.page : 0, 3, '同书进度刷新恢复到第 3 页')
  assert.deepEqual(preserveSidebarVisual({ kind: 'pdf', page: 3, scale: 1.5 }, restored, false, true), { kind: 'pdf', page: 3, scale: 1.5 })
})

test('sidebar_progress_waits', async t => {
  const globals = installGlobals()
  t.after(() => globals.restore())
  const screen = scanScreen(1500, null)
  const options = { screen, visual: { kind: 'pdf', page: 500, scale: 1.5 }, pdfPageCount: 0 }
  const harness = createSidebarHarness(options)
  markSidebarProgressIntent(harness.intent, { bookId: 'b1', chapterId: 'scan', page: 500 })
  harness.render()
  harness.flush()
  globals.runTimers()
  assert.equal(harness.progressCalls().length, 0, '页数未就绪不写 100%')
  assert.equal(harness.intent.pending, true, '待写意图保留到页数就绪')
  options.pdfPageCount = 1500
  harness.render()
  harness.flush()
  globals.runTimers()
  await Promise.resolve()
  const written = harness.progressCalls()
  assert.equal(written.length, 1)
  assert.equal(written[0].payload.percent, progressPercent(pdfPagePercent(500, 1500), true))
  assert.equal(pdfPageFromProgress(written[0].payload.percent, 1500), 500)
  assert.equal(harness.intent.pending, false)
})

test('reader_progress_waits', t => {
  const globals = installGlobals()
  const harness = createHookHarness()
  t.after(() => { harness.cleanup(); globals.restore() })
  const calls: Array<{ method: string; payload: any }> = []
  const call = (async (method: string, payload: any) => {
    calls.push({ method, payload })
    return {}
  }) as any
  const options = {
    call, screen: scanScreen(1500, null), activeChapterId: 'scan', chapterIndex: 0, chapterTotal: 1,
    effectiveMode: 'paged', format: 'pdf', reflowMode: false,
    textPager: { layoutReady: true, pageStart: 1, pageEnd: 1, pageTotal: 1, chapterFraction: 0 },
    visual: { kind: 'pdf', page: 500, scale: 1.5 }, pdfPageCount: 0,
    epubPage: 0, epubPageCount: 1, epubMeasured: true, epubScrollFraction: 0,
    selection: null, activeSessionId: null, contentRef: { current: null }, progressSkipRef: { current: false },
  } as any
  harness.mount(() => useReadingProgress(options))
  globals.runTimers()
  assert.equal(calls.filter(entry => entry.method === 'progress').length, 0, '页数未就绪不写 100%')
  options.pdfPageCount = 1500
  harness.mount(() => useReadingProgress(options))
  globals.runTimers()
  const written = calls.filter(entry => entry.method === 'progress')
  assert.equal(written.length, 1)
  assert.equal(written[0].payload.percent, progressPercent(pdfPagePercent(500, 1500), true))
  assert.equal(pdfPageFromProgress(written[0].payload.percent, 1500), 500)
})

test('reader_pdf_progress_percent_roundtrips_large_page_count', t => {
  const globals = installGlobals()
  const harness = createHookHarness()
  t.after(() => { harness.cleanup(); globals.restore() })
  const calls: Array<{ method: string; payload: any }> = []
  const call = (async (method: string, payload: any) => {
    calls.push({ method, payload })
    return {}
  }) as any
  const screen = scanScreen(1500, null)
  const options = {
    call, screen, activeChapterId: 'scan', chapterIndex: 0, chapterTotal: 1,
    effectiveMode: 'paged', format: 'pdf', reflowMode: false,
    textPager: { layoutReady: true, pageStart: 1, pageEnd: 1, pageTotal: 1, chapterFraction: 0 },
    visual: { kind: 'pdf', page: 3, scale: 1.5 }, pdfPageCount: 1500,
    epubPage: 0, epubPageCount: 1, epubMeasured: true, epubScrollFraction: 0,
    selection: null, activeSessionId: null, contentRef: { current: null }, progressSkipRef: { current: false },
  } as any
  harness.mount(() => useReadingProgress(options))
  globals.runTimers()
  const written = calls.filter(entry => entry.method === 'progress')
  assert.equal(written.length, 1)
  assert.equal(written[0].payload.percent, progressPercent(pdfPagePercent(3, 1500), true))
  assert.equal(pdfPageFromProgress(written[0].payload.percent, 1500), 3)
})

function restoreProgressSetup(t: any) {
  const globals = installGlobals()
  const harness = createHookHarness()
  t.after(() => { harness.cleanup(); globals.restore() })
  const calls: Array<{ method: string; payload: any }> = []
  const call = (async (method: string, payload: any) => { calls.push({ method, payload }); return {} }) as any
  const progressSkipRef = { current: true }
  const options = {
    call, screen: scanScreen(1500, null), activeChapterId: 'scan', chapterIndex: 0, chapterTotal: 1,
    effectiveMode: 'paged', format: 'pdf', reflowMode: false,
    textPager: { layoutReady: true, pageStart: 1, pageEnd: 1, pageTotal: 1, chapterFraction: 0 },
    visual: { kind: 'pdf', page: 5, scale: 1.5 }, pdfPageCount: 0,
    epubPage: 0, epubPageCount: 1, epubMeasured: true, epubScrollFraction: 0,
    selection: null, activeSessionId: null, contentRef: { current: null }, progressSkipRef,
  } as any
  return { globals, harness, calls, progressSkipRef, options }
}

test('restore_skip_pdf', t => {
  const { globals, harness, calls, progressSkipRef, options } = restoreProgressSetup(t)
  harness.mount(() => useReadingProgress(options))
  globals.runTimers()
  assert.equal(progressSkipRef.current, true, '等待页数时不消耗恢复跳过标记')
  assert.equal(calls.filter(entry => entry.method === 'progress').length, 0)
  options.pdfPageCount = 1500
  harness.mount(() => useReadingProgress(options))
  globals.runTimers()
  assert.equal(calls.filter(entry => entry.method === 'progress').length, 0, '页数到达后跳过首次恢复写回')
  assert.equal(progressSkipRef.current, false, '恢复跳过标记只消费一次')
  options.visual = { ...options.visual, page: 6 }
  harness.mount(() => useReadingProgress(options))
  globals.runTimers()
  const written = calls.filter(entry => entry.method === 'progress')
  assert.equal(written.length, 1, '恢复跳过不影响后续导航')
  assert.equal(pdfPageFromProgress(written[0].payload.percent, 1500), 6)
})

test('progress_navigation_clears_skip', t => {
  const { globals, harness, calls, progressSkipRef, options } = restoreProgressSetup(t)
  harness.mount(() => useReadingProgress(options))
  globals.runTimers()
  options.visual = { ...options.visual, page: 120 }
  harness.mount(() => useReadingProgress(options))
  globals.runTimers()
  assert.equal(calls.filter(entry => entry.method === 'progress').length, 0, '页数未就绪仍等待不写')
  options.pdfPageCount = 1500
  harness.mount(() => useReadingProgress(options))
  globals.runTimers()
  const written = calls.filter(entry => entry.method === 'progress')
  assert.equal(written.length, 1, '页数到达后写回用户导航目标而不是跳过')
  assert.equal(written[0].payload.percent, progressPercent(pdfPagePercent(120, 1500), true))
  assert.equal(pdfPageFromProgress(written[0].payload.percent, 1500), 120)
  assert.equal(progressSkipRef.current, false)
})

test('restore_skip_rebinds_book', t => {
  const { globals, harness, calls, progressSkipRef, options } = restoreProgressSetup(t)
  options.screen = scanScreen(0, null, 'b1')
  harness.mount(() => useReadingProgress(options))
  globals.runTimers()
  assert.equal(progressSkipRef.current, true, 'A 等待页数时保留恢复跳过')
  assert.equal(calls.filter(entry => entry.method === 'progress').length, 0)

  options.screen = { kind: 'library' } as any
  options.activeChapterId = ''
  options.visual = null
  harness.mount(() => useReadingProgress(options))
  assert.equal(progressSkipRef.current, false, '离开阅读器清理恢复跳过')

  options.screen = scanScreen(0, null, 'b2')
  options.activeChapterId = 'scan'
  options.visual = { kind: 'pdf', page: 5, scale: 1.5 }
  progressSkipRef.current = true
  harness.mount(() => useReadingProgress(options))
  globals.runTimers()
  assert.equal(progressSkipRef.current, true, '新书等待页数时重新绑定恢复基线')
  assert.equal(calls.filter(entry => entry.method === 'progress').length, 0)

  options.pdfPageCount = 200
  harness.mount(() => useReadingProgress(options))
  globals.runTimers()
  assert.equal(progressSkipRef.current, false, '新书首次恢复跳过只消费一次')
  assert.equal(calls.filter(entry => entry.method === 'progress').length, 0, '不覆盖新书已保存进度')

  options.visual = { kind: 'pdf', page: 30, scale: 1.5 }
  harness.mount(() => useReadingProgress(options))
  globals.runTimers()
  const written = calls.filter(entry => entry.method === 'progress')
  assert.equal(written.length, 1, '恢复后用户导航正常写回')
  assert.equal(written[0].payload.bookId, 'b2')
  assert.equal(pdfPageFromProgress(written[0].payload.percent, 200), 30)
})
