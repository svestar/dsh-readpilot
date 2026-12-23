import test from 'node:test'
import assert from 'node:assert/strict'
import { bindRuntime } from '../src/client/runtime.ts'
import { restoreReaderPdfPage, setReaderPdfPageRestore } from '../src/client/modules/reader/screen.ts'
import { useReaderSync } from '../src/client/modules/reader/use-reader-sync.ts'
import { useReadingProgress, useScrollFraction } from '../src/client/modules/reader/use-reading-progress.ts'
import { useReaderView } from '../src/client/modules/reader/use-reader-view.ts'
import { READER_PALETTES } from '../src/client/lib/preferences.ts'
/** 最小 React harness：只为让同步 hook 的 ref 与 effect 跑起来。 */
function createSyncHarness(progress: any, pageCount?: number) {
  const refs: any[] = [], calls: string[] = []
  let effects: Array<() => void | (() => void)> = []
  let hookIndex = 0
  const React = {
    createElement: () => null,
    useRef(initial: any) { const i = hookIndex++; refs[i] ??= { current: initial }; return refs[i] },
    useState: (initial: any) => [initial, () => {}],
    useCallback: (cb: any) => cb, useMemo: (factory: any) => factory(),
    useEffect(effect: () => void | (() => void)) { effects.push(effect) },
    useSyncExternalStore: (_s: any, getSnapshot: any) => getSnapshot(), Component: class {},
  }
  bindRuntime((name: string) => {
    if (name === 'react') return React
    if (name === 'react-dom') return { createPortal: (node: any) => node }
    if (name === '@deepseek-ai/dsh-client-ui-primitives/client') return { Modal: 'Modal', Tooltip: 'Tooltip', Toast: 'Toast', MarkdownText: 'MarkdownText' }
    throw new Error(`unexpected require: ${name}`)
  })
  const previousWindow = (globalThis as any).window
  ;(globalThis as any).window = { addEventListener() {}, removeEventListener() {}, localStorage: { getItem: () => null } }
  return {
    calls,
    /** 面板一挂载就是激活态，同步层会立刻按宿主进度刷新。 */
    async refresh() {
      hookIndex = 0; effects = []
      useReaderSync({
        runtime: { layout: { panelInfo: { subscribe: () => () => {}, getSnapshot: () => ({ activePanelId: 'dsh-readpilot' }) } } },
        call: async (endpoint: string) => {
          calls.push(endpoint)
          return endpoint === 'state' ? { progress: progress ? { b1: progress } : {} } : {}
        },
        screen: { kind: 'book', detail: { book: { id: 'b1' }, toc: [{ id: 'scan', page: 1 }], ...(pageCount ? { pageCount } : {}) }, content: { chapterId: 'scan', title: '扫描版', blocks: [] } },
        selectChapter: async () => true, setReadingAnchor: () => {}, anchorTokenRef: { current: 0 }, navigationTokenRef: { current: 0 }, progressSkipRef: { current: false },
      } as any)
      for (const effect of effects) effect()
      await new Promise(resolve => setImmediate(resolve))
    },
    restore() {
      if (previousWindow === undefined) delete (globalThis as any).window
      else (globalThis as any).window = previousWindow
    },
  }
}
test('reader_sync_restores_pdf_page_from_host_progress', async t => {
  const harness = createSyncHarness({ chapterId: 'scan', percent: 1 }, 406)
  let visual: any = { kind: 'pdf', page: 1, scale: 1.5 }
  const cleanup = setReaderPdfPageRestore('b1', (value: any) => {
    visual = typeof value === 'function' ? value(visual) : value
  })
  t.after(() => { cleanup(); harness.restore() })
  await harness.refresh()
  assert.deepEqual(visual, { kind: 'pdf', page: 5, scale: 1.5 })
  assert.deepEqual(harness.calls, ['state'], '激活刷新进度不重复调用完整 open')
  // 换书或注销入口后不再改动视觉页。
  restoreReaderPdfPage('b2', 9)
  cleanup()
  restoreReaderPdfPage('b1', 9)
  assert.deepEqual(visual, { kind: 'pdf', page: 5, scale: 1.5 })
})
test('reader_sync_keeps_chapter_page_without_page_count', async t => {
  const harness = createSyncHarness({ chapterId: 'scan', percent: 1 })
  let visual: any = { kind: 'pdf', page: 3, scale: 1.5 }
  const cleanup = setReaderPdfPageRestore('b1', (value: any) => {
    visual = typeof value === 'function' ? value(visual) : value
  })
  t.after(() => { cleanup(); harness.restore() })
  await harness.refresh()
  assert.deepEqual(visual, { kind: 'pdf', page: 3, scale: 1.5 })
})
function sameDeps(left?: any[], right?: any[]): boolean {
  return Boolean(left && right && left.length === right.length && left.every((value, index) => Object.is(value, right[index])))
}
/** 支持 state/ref/memo、依赖比较与 cleanup 的最小 React harness。 */
function createHookHarness() {
  const states: any[] = [], refs: any[] = []
  const memos: Array<{ deps?: any[]; value: any }> = []
  const slots: Array<{ deps?: any[]; cleanup?: () => void }> = []
  let hookIndex = 0, effectIndex = 0, stateWrites = 0, dirty = false
  let pending: Array<{ slot: number; fn: () => any; deps?: any[] }> = []
  const React = {
    createElement: () => null,
    useRef(initial: any) { const i = hookIndex++; refs[i] ??= { current: initial }; return refs[i] },
    useState(initial: any) {
      const i = hookIndex++
      if (!(i in states)) states[i] = typeof initial === 'function' ? initial() : initial
      return [states[i], (value: any) => {
        stateWrites += 1; const next = typeof value === 'function' ? value(states[i]) : value
        if (!Object.is(next, states[i])) { states[i] = next; dirty = true }
      }]
    },
    useCallback(fn: any, deps?: any[]) {
      const i = hookIndex++
      if (memos[i] && sameDeps(memos[i].deps, deps)) return memos[i].value
      memos[i] = { deps, value: fn }; return fn
    },
    useMemo(factory: () => any, deps?: any[]) {
      const i = hookIndex++
      if (memos[i] && sameDeps(memos[i].deps, deps)) return memos[i].value
      const value = factory(); memos[i] = { deps, value }; return value
    },
    useEffect(fn: () => any, deps?: any[]) {
      const slot = effectIndex++
      if (!slots[slot]?.deps || !deps || !sameDeps(slots[slot].deps, deps)) pending.push({ slot, fn, deps })
    },
    useSyncExternalStore(_s: any, getSnapshot: any) { hookIndex += 1; return getSnapshot() }, Component: class {},
  }
  bindRuntime((name: string) => {
    if (name === 'react') return React
    if (name === 'react-dom') return { createPortal: (node: any) => node }
    if (name === '@deepseek-ai/dsh-client-ui-primitives/client') return { Modal: 'Modal', Tooltip: 'Tooltip', Toast: 'Toast', MarkdownText: 'MarkdownText' }
    throw new Error(`unexpected require: ${name}`)
  })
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
    resetWrites() { stateWrites = 0 },
    writes() { return stateWrites },
    cleanup() { for (const slot of slots) slot?.cleanup?.(); slots.length = 0 },
  }
}
function installReaderGlobals() {
  const timers = new Map<number, () => void>()
  let timerId = 0
  const previous = { window: (globalThis as any).window, raf: (globalThis as any).requestAnimationFrame, cancel: (globalThis as any).cancelAnimationFrame }
  ;(globalThis as any).window = {
    localStorage: { getItem: () => null, setItem() {} }, matchMedia: () => ({ matches: false }), innerWidth: 1400,
    addEventListener() {}, removeEventListener() {},
    getComputedStyle: () => ({ width: '800px', paddingLeft: '0', paddingRight: '0', paddingTop: '0', paddingBottom: '0' }),
    setTimeout: (fn: () => void) => { timers.set(++timerId, fn); return timerId },
    clearTimeout: (id: number) => { timers.delete(id) },
  }
  ;(globalThis as any).requestAnimationFrame = (fn: () => void) => { fn(); return 0 }
  ;(globalThis as any).cancelAnimationFrame = () => {}
  return {
    runTimers() { for (const run of [...timers.values()]) run(); timers.clear() },
    restore() {
      const restore = (key: string, value: any) => { if (value === undefined) delete (globalThis as any)[key]; else (globalThis as any)[key] = value }
      restore('window', previous.window)
      restore('requestAnimationFrame', previous.raf)
      restore('cancelAnimationFrame', previous.cancel)
    },
  }
}
function setupProgress(t: any) {
  const harness = createHookHarness(), globals = installReaderGlobals()
  t.after(() => { harness.cleanup(); globals.restore() })
  return { harness, globals }
}
function fakeScroller(initial: { scrollTop?: number; scrollHeight: number; clientHeight: number }) {
  const listeners = new Map<string, Set<() => void>>()
  const node: any = {
    scrollTop: initial.scrollTop ?? 0, scrollHeight: initial.scrollHeight, clientHeight: initial.clientHeight, clientWidth: 800,
    isConnected: true, getBoundingClientRect: () => ({ top: 0, bottom: 0, left: 0, right: 0 }), querySelectorAll: () => [],
    addEventListener(type: string, listener: () => void) {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type)!.add(listener)
    },
    removeEventListener(type: string, listener: () => void) { listeners.get(type)?.delete(listener) },
  }
  return { node, emit(type: string) { for (const listener of [...(listeners.get(type) ?? [])]) listener() } }
}
const TOC = [{ id: 'c1', title: '一', page: 1 }, { id: 'c2', title: '二', page: 2 }]
function bookScreen(format: 'txt' | 'epub' | 'pdf', chapterId = 'c1', blocks = [{ type: 'p', text: 'a'.repeat(100) }]) {
  return {
    kind: 'book', detail: { book: { id: 'b1', format, title: '书', mtimeMs: 0 }, toc: TOC, pageCount: 10 },
    content: { chapterId, title: chapterId, blocks, locator: `b1:${chapterId}:0` },
  } as any
}
function fakePrefs(overrides: Record<string, unknown>) {
  return {
    readingMode: 'scroll', reflowBooks: {}, setReadingMode: () => {}, reflowMode: false, reflowModeRef: { current: false },
    setBookReflow: () => {}, pageLayout: 'single', setPageLayout: () => {}, fontSize: 17, setFontSize: () => {},
    palette: READER_PALETTES.light, isTextFormat: true, textLayout: 'single', effectiveMode: 'scroll', format: 'txt',
    supportedFormat: 'txt', progressWarning: '', setProgressWarning: () => {}, ...overrides,
  } as any
}
function readerViewProps(screen: any, prefs: any, setScreen: (next: any) => void, overrides: Record<string, unknown> = {}) {
  return {
    call: (async () => ({})) as any, t: (key: string) => key, runtime: {}, screen, setScreen, setBusy: () => {}, setError: () => {},
    refresh: async () => {}, prefs, selection: null, setSelection: () => {}, setChatOpen: () => {}, setChatError: () => {},
    activeSessionId: null, ...overrides,
  } as any
}
function progressOptions(overrides: Record<string, unknown>) {
  const calls: Array<{ method: string; payload: any }> = []
  const call = (async (method: string, payload: any) => { calls.push({ method, payload }); return {} }) as any
  return {
    calls,
    options: {
      call, screen: bookScreen('txt'), activeChapterId: 'c1', chapterIndex: 0, chapterTotal: 1, effectiveMode: 'scroll',
      format: 'txt', reflowMode: false, textPager: { layoutReady: true, pageStart: 1, pageEnd: 1, pageTotal: 1, chapterFraction: 0 },
      visual: null, pdfPageCount: 0, epubPage: 0, epubPageCount: 1, epubMeasured: true, epubScrollFraction: 0, selection: null,
      activeSessionId: null, contentRef: { current: null }, progressSkipRef: { current: false }, ...overrides,
    } as any,
  }
}
test('scroll_mode_reading_progress_tracks_scroll_fraction', t => {
  const { harness, globals } = setupProgress(t)
  const scroller = fakeScroller({ scrollHeight: 1400, clientHeight: 400 })
  const { calls, options } = progressOptions({ contentRef: { current: scroller.node } })
  const useProgress = () => useReadingProgress(options)
  harness.mount(useProgress)
  scroller.node.scrollTop = 500
  scroller.emit('scroll')
  harness.mount(useProgress)
  globals.runTimers()
  const progress = calls.filter(entry => entry.method === 'progress')
  assert.equal(progress.length, 1)
  assert.equal(progress[0].payload.chapterFraction, 0.5)
  // 测试目录含两章且字数权重相同，第一章一半对应全书 25%。
  assert.equal(progress[0].payload.percent, 25)
})
test('scroll_fraction_skips_unchanged_state_writes', t => {
  const { harness } = setupProgress(t)
  const scroller = fakeScroller({ scrollHeight: 1400, clientHeight: 400 })
  const useFraction = () => useScrollFraction({ current: scroller.node }, true, 'b1\u0000c1')
  assert.equal(harness.mount(useFraction), 0)
  harness.resetWrites()
  for (let index = 0; index < 4; index += 1) scroller.emit('scroll')
  assert.equal(harness.writes(), 0)
  scroller.node.scrollTop = 500
  scroller.emit('scroll')
  assert.equal(harness.writes(), 1)
  assert.equal(harness.mount(useFraction), 0.5)
})
test('scroll_progress_refreshes_when_scroll_height_changes', t => {
  const { harness, globals } = setupProgress(t)
  const observers: any[] = []
  const previousObserver = (globalThis as any).ResizeObserver
  t.after(() => {
    if (previousObserver === undefined) delete (globalThis as any).ResizeObserver
    else (globalThis as any).ResizeObserver = previousObserver
  })
  ;(globalThis as any).ResizeObserver = function (callback: () => void) {
    const observer = {
      targets: [] as any[], disconnected: false, callback,
      observe(target: any) { observer.targets.push(target) },
      disconnect() { observer.disconnected = true },
    }
    observers.push(observer)
    return observer
  }
  const scroller = fakeScroller({ scrollTop: 300, scrollHeight: 1000, clientHeight: 400 })
  const { calls, options } = progressOptions({ contentRef: { current: scroller.node } })
  const useProgress = () => useReadingProgress(options)
  harness.mount(useProgress)
  globals.runTimers()
  assert.equal(observers[0].targets[0], scroller.node)
  scroller.node.scrollHeight = 1900
  observers[0].callback()
  harness.mount(useProgress)
  globals.runTimers()
  const progress = calls.filter(entry => entry.method === 'progress')
  assert.deepEqual(progress.map(entry => entry.payload.chapterFraction), [0.5, 0.2])
  harness.cleanup()
  assert.equal(observers[0].disconnected, true)
})
test('scroll_fraction_throttles_continuous_scroll_writes', t => {
  const { harness } = setupProgress(t)
  const timers = new Map<number, () => void>()
  const frames: Array<() => void> = []
  let timerId = 0, now = 1000
  const previous = { window: (globalThis as any).window, raf: (globalThis as any).requestAnimationFrame, cancel: (globalThis as any).cancelAnimationFrame, now: Date.now }
  ;(globalThis as any).window = {
    localStorage: { getItem: () => null }, addEventListener() {}, removeEventListener() {},
    setTimeout: (fn: () => void) => { timers.set(++timerId, fn); return timerId },
    clearTimeout: (id: number) => { timers.delete(id) },
  }
  ;(globalThis as any).requestAnimationFrame = (fn: () => void) => { frames.push(fn); return frames.length }
  ;(globalThis as any).cancelAnimationFrame = () => {}
  Date.now = () => now
  t.after(() => {
    const restore = (key: string, value: any) => { if (value === undefined) delete (globalThis as any)[key]; else (globalThis as any)[key] = value }
    restore('window', previous.window)
    restore('requestAnimationFrame', previous.raf)
    restore('cancelAnimationFrame', previous.cancel)
    Date.now = previous.now
  })
  const scroller = fakeScroller({ scrollHeight: 1400, clientHeight: 400 })
  const useFraction = () => useScrollFraction({ current: scroller.node }, true, 'b1\u0000c1')
  assert.equal(harness.mount(useFraction), 0)
  harness.resetWrites()
  for (let index = 1; index <= 10; index += 1) {
    scroller.node.scrollTop = index * 30
    scroller.emit('scroll')
    for (const frame of frames.splice(0)) frame()
    now += 16
  }
  assert.equal(harness.writes(), 1, '连续滚动按间隔节流，不逐帧写状态')
  assert.equal(timers.size, 1, '只保留一个尾部更新定时器')
  now += 200
  for (const run of [...timers.values()]) run()
  timers.clear()
  assert.equal(harness.writes(), 2)
  assert.equal(harness.mount(useFraction), 0.3)
})
test('epub_paged_progress_saves_last_page_as_full_fraction', t => {
  const { harness, globals } = setupProgress(t)
  const { calls, options } = progressOptions({
    screen: bookScreen('epub'), effectiveMode: 'paged', format: 'epub',
    visual: { kind: 'epub', href: 'ch1.xhtml' }, epubPage: 4, epubPageCount: 5,
  })
  harness.mount(() => useReadingProgress(options))
  globals.runTimers()
  const progress = calls.filter(entry => entry.method === 'progress')
  assert.equal(progress.length, 1)
  assert.equal(progress[0].payload.chapterFraction, 1)
})
test('epub_paged_last_page_percent_matches_saved_fraction', t => {
  const { harness, globals } = setupProgress(t)
  const { calls, options } = progressOptions({
    screen: bookScreen('epub', 'c2'), activeChapterId: 'c2', chapterIndex: 1, chapterTotal: 2,
    effectiveMode: 'paged', format: 'epub', visual: { kind: 'epub', href: 'ch2.xhtml' }, epubPage: 4, epubPageCount: 5,
  })
  assert.equal(harness.mount(() => useReadingProgress(options)).readingPercent, 100)
  globals.runTimers()
  const progress = calls.filter(entry => entry.method === 'progress')
  assert.equal(progress[0].payload.chapterFraction, 1)
  assert.equal(progress[0].payload.percent, 100)
})
test('epub_single_page_last_chapter_reaches_book_end', t => {
  const { harness, globals } = setupProgress(t)
  const { calls, options } = progressOptions({
    screen: bookScreen('epub', 'c2'), activeChapterId: 'c2', chapterIndex: 1, chapterTotal: 2,
    effectiveMode: 'paged', format: 'epub', visual: { kind: 'epub', href: 'ch2.xhtml' }, epubPage: 0, epubPageCount: 1,
  })
  assert.equal(harness.mount(() => useReadingProgress(options)).readingPercent, 100)
  globals.runTimers()
  const progress = calls.filter(entry => entry.method === 'progress')
  assert.equal(progress[0].payload.chapterFraction, 1)
  assert.equal(progress[0].payload.percent, 100)
})
test('epub_scroll_progress_uses_iframe_scroll_fraction', t => {
  const { harness, globals } = setupProgress(t)
  const { calls, options } = progressOptions({
    screen: bookScreen('epub'), format: 'epub',
    visual: { kind: 'epub', href: 'ch1.xhtml' }, epubScrollFraction: 0.4,
  })
  harness.mount(() => useReadingProgress(options))
  globals.runTimers()
  const progress = calls.filter(entry => entry.method === 'progress')
  assert.equal(progress.length, 1)
  assert.equal(progress[0].payload.chapterFraction, 0.4)
})
test('pdf_reflow_anchor_uses_text_pager_fraction', t => {
  const { harness, globals } = setupProgress(t)
  const scroller = fakeScroller({ scrollHeight: 1000, clientHeight: 500 })
  let screen = bookScreen('pdf')
  const prefs = fakePrefs({ effectiveMode: 'paged', format: 'pdf', supportedFormat: 'pdf', reflowMode: true, reflowModeRef: { current: true } })
  const useView = () => useReaderView(readerViewProps(screen, prefs, next => {
    screen = typeof next === 'function' ? next(screen) : next
  }))
  const first = harness.mount(useView)
  first.contentRef.current = scroller.node
  first.setReadingAnchor({ chapterId: 'c1', fraction: 0.6, token: 99 })
  const anchor = harness.mount(useView).makeReadingAnchor()
  assert.equal(anchor.chapterId, 'c1')
  assert.ok(Math.abs(anchor.fraction - 0.6) < 1e-6)
  globals.runTimers()
  assert.equal(scroller.node.scrollTop, 0)
})
test('scroll_mode_chapter_switch_resets_content_scroll', async t => {
  const { harness } = setupProgress(t)
  const scroller = fakeScroller({ scrollTop: 420, scrollHeight: 1400, clientHeight: 400 })
  let screen = bookScreen('txt')
  const call = (async (method: string, payload: any) => (method === 'chapter'
    ? { chapterId: payload.chapterId, title: payload.chapterId, blocks: [{ type: 'p', text: 'next' }], locator: 'b1:c2:0' }
    : {})) as any
  const prefs = fakePrefs({ readingMode: 'scroll', effectiveMode: 'scroll' })
  const useView = () => useReaderView(readerViewProps(screen, prefs, next => {
    screen = typeof next === 'function' ? next(screen) : next
  }, { call }))
  const view = harness.mount(useView)
  view.contentRef.current = scroller.node
  assert.equal(await view.selectChapter('b1', 'c2'), true)
  harness.mount(useView)
  assert.equal(scroller.node.scrollTop, 0)
})
