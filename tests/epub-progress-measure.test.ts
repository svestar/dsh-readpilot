import test from 'node:test'
import assert from 'node:assert/strict'
import { bindRuntime } from '../src/client/runtime.ts'
import { READER_PALETTES } from '../src/client/lib/preferences.ts'
import { anchorFractionOf, anchorPage, epubPagedFraction } from '../src/client/modules/reader/paging.ts'
import { useEpubPaging } from '../src/client/modules/reader/use-epub-paging.ts'
import { useReadingProgress } from '../src/client/modules/reader/use-reading-progress.ts'

function bindReact(React: any) {
  bindRuntime((name: string) => {
    if (name === 'react') return React
    if (name === 'react-dom') return { createPortal: (node: any) => node }
    if (name === '@deepseek-ai/dsh-client-ui-primitives/client') return { Modal: 'Modal', Tooltip: 'Tooltip', Toast: 'Toast', MarkdownText: 'MarkdownText' }
    throw new Error(`unexpected require: ${name}`)
  })
}

const sameDeps = (left?: readonly unknown[], right?: readonly unknown[]) =>
  Boolean(left && right && left.length === right.length && left.every((value, index) => Object.is(value, right[index])))

function installReaderGlobals() {
  const timers = new Map<number, () => void>()
  let timerId = 0
  const previous = { window: (globalThis as any).window, raf: (globalThis as any).requestAnimationFrame, cancel: (globalThis as any).cancelAnimationFrame }
  ;(globalThis as any).window = {
    localStorage: { getItem: () => null, setItem() {} }, matchMedia: () => ({ matches: false }), innerWidth: 1400,
    addEventListener() {}, removeEventListener() {},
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

/** 支持 state/ref/memo/effect 的最小 React harness，供阅读进度与 EPUB 分页 hook 使用。 */
function createHookHarness() {
  const states: any[] = [], refs: any[] = []
  const memos: Array<{ deps?: readonly unknown[]; value: any }> = []
  const slots: Array<{ deps?: readonly unknown[]; cleanup?: () => void }> = []
  let hookIndex = 0, effectIndex = 0, pending: Array<{ slot: number; fn: () => any; deps?: readonly unknown[] }> = []
  const React = {
    createElement: () => null,
    useRef(initial: any) { const index = hookIndex++; refs[index] ??= { current: initial }; return refs[index] },
    useState(initial: any) {
      const index = hookIndex++
      if (!(index in states)) states[index] = typeof initial === 'function' ? initial() : initial
      return [states[index], (value: any) => { states[index] = typeof value === 'function' ? value(states[index]) : value }]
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
    useSyncExternalStore: (_subscribe: any, getSnapshot: any) => { hookIndex += 1; return getSnapshot() },
    Component: class {},
  }
  bindReact(React)
  return {
    render<T>(hook: () => T, flushEffects = false): T {
      hookIndex = 0; effectIndex = 0; pending = []
      const result = hook()
      if (flushEffects) {
        const effects = pending
        pending = []
        for (const item of effects) {
          slots[item.slot]?.cleanup?.()
          const cleanup = item.fn()
          slots[item.slot] = { deps: item.deps, cleanup: typeof cleanup === 'function' ? cleanup : undefined }
        }
      }
      return result
    },
    cleanup() { for (const slot of slots) slot?.cleanup?.(); slots.length = 0 },
  }
}

function epubProgressOptions(overrides: Record<string, unknown> = {}) {
  const calls: Array<{ method: string; payload: any }> = []
  const call = (async (method: string, payload: any) => { calls.push({ method, payload }); return {} }) as any
  return {
    calls,
    options: {
      call,
      screen: {
        kind: 'book',
        detail: { book: { id: 'b1', format: 'epub', title: '书', mtimeMs: 0 }, toc: [{ id: 'c1', title: '一' }, { id: 'c2', title: '二' }], pageCount: 10 },
        content: { chapterId: 'c2', title: '二', blocks: [] },
      },
      activeChapterId: 'c2',
      chapterIndex: 1,
      chapterTotal: 2,
      effectiveMode: 'paged',
      format: 'epub',
      reflowMode: false,
      textPager: { layoutReady: true, pageStart: 1, pageEnd: 1, pageTotal: 1, chapterFraction: 0 },
      visual: { kind: 'epub', href: 'ch2.xhtml' },
      pdfPageCount: 0,
      epubPage: 0,
      epubPageCount: 1,
      epubMeasured: false,
      epubScrollFraction: 0,
      selection: null,
      activeSessionId: null,
      contentRef: { current: null },
      progressSkipRef: { current: false },
      ...overrides,
    } as any,
  }
}

test('epub_unmeasured_anchor_starts_chapter', () => {
  const base = { mode: 'paged' as const, text: false, textPageCount: 0, textFraction: 0, scroller: null, epub: true, epubPage: 0, epubPageCount: 1, epubScrollFraction: 0 }
  assert.equal(epubPagedFraction(0, 1, false), 0)
  assert.equal(epubPagedFraction(0, 1, true), 1)
  assert.equal(epubPagedFraction(2, 5, false), 0)
  assert.equal(epubPagedFraction(2, 5, true), 0.5)
  assert.equal(anchorFractionOf({ ...base, epubMeasured: false }), 0)
  assert.equal(anchorPage(0, 8), 0)
  assert.equal(anchorFractionOf({ ...base, epubMeasured: true }), 1)
  assert.equal(anchorPage(1, 8), 7)
})

test('epub_unmeasured_no_progress', t => {
  const harness = createHookHarness()
  const globals = installReaderGlobals()
  t.after(() => { harness.cleanup(); globals.restore() })
  const { calls, options } = epubProgressOptions()
  const useProgress = () => useReadingProgress(options)
  const unmeasured = harness.render(useProgress, true)
  globals.runTimers()
  assert.equal(unmeasured.chapterFraction, 0)
  assert.equal(unmeasured.readingPercent, 50, '未测量按章首比例，不当作章末 100%')
  assert.equal(calls.filter(entry => entry.method === 'progress').length, 0, '未测量不写回章末进度')

  options.epubMeasured = true
  const measured = harness.render(useProgress, true)
  globals.runTimers()
  assert.equal(measured.readingPercent, 100, '已测量单页末章仍为 100%')
  const progress = calls.filter(entry => entry.method === 'progress')
  assert.equal(progress.length, 1)
  assert.equal(progress[0].payload.chapterFraction, 1)
  assert.equal(progress[0].payload.percent, 100)
})

function createPagingHarness(harness: ReturnType<typeof createHookHarness>) {
  const frameWidth = 210
  const html: any = { clientWidth: frameWidth, clientHeight: 800, scrollWidth: 2100, scrollLeft: 0, scrollTop: 0 }
  const makeNode = (): any => {
    const node: any = {
      id: '', textContent: '', attributes: {} as Record<string, string>, children: [] as any[], parent: null as any,
      setAttribute(name: string, value: string) { node.attributes[name] = value },
      remove() { const parent = node.parent; if (!parent) return; const index = parent.children.indexOf(node); if (index >= 0) parent.children.splice(index, 1) },
    }
    return node
  }
  const append = (parent: any, child: any) => { child.parent = parent; parent.children.push(child) }
  const head = { children: [] as any[], appendChild: (child: any) => append(head, child) }
  const body = { children: [] as any[], appendChild: (child: any) => append(body, child) }
  const findNode = (id: string): any => {
    const visit = (nodes: any[]): any => {
      for (const node of nodes) {
        if (node.id === id) return node
        const nested = visit(node.children)
        if (nested) return nested
      }
      return null
    }
    return visit(head.children) ?? visit(body.children)
  }
  const state = { bookId: 'b1', chapterId: 'c1', href: 'blob:epub1' }
  const source = () => `${state.bookId}:${state.href}`
  const doc: any = {
    documentElement: html, readyState: 'complete', URL: source(), head, body, images: [],
    defaultView: { getComputedStyle: () => ({ width: `${frameWidth}px` }) },
    getElementById: findNode, querySelector: () => null, createElement: makeNode,
    addEventListener() {}, removeEventListener() {},
  }
  const frame: any = { src: source(), contentDocument: doc, clientWidth: frameWidth, clientHeight: 800 }
  let pager: any = null
  const render = () => {
    frame.src = source()
    pager = harness.render(() => useEpubPaging({
      screen: {
        kind: 'book',
        content: { chapterId: state.chapterId, blocks: [] },
        detail: { book: { id: state.bookId }, toc: [{ id: 'c1' }, { id: 'c2' }] },
      } as any,
      bookId: state.bookId,
      visual: { kind: 'epub', href: state.href } as any,
      readingMode: 'paged',
      layout: 'single',
      anchor: null,
      selectChapter: async () => true,
      palette: READER_PALETTES.light,
      setSelection: () => {},
    }), true)
    return pager
  }
  return { doc, frame, state, render }
}

test('epub_paging_measured_resets', t => {
  const globals = installReaderGlobals()
  t.after(() => globals.restore())
  const harness = createHookHarness()
  const { doc, frame, state, render } = createPagingHarness(harness)
  const before = render()
  assert.equal(before.epubMeasured, false, '测量前标记未测量')
  before.epubFrameRef.current = frame
  before.onEpubLoad({ currentTarget: frame })
  render()
  const ready = render()
  assert.equal(ready.epubMeasured, true, '测量后标记已测量')
  assert.ok(ready.epubPageCount > 1)

  state.chapterId = 'c2'
  state.href = 'blob:epub2'
  render()
  const switched = render()
  assert.equal(switched.epubMeasured, false, '切章重置为未测量')
  assert.equal(switched.epubPageCount, 1)

  doc.URL = `${state.bookId}:${state.href}`
  switched.onEpubLoad({ currentTarget: frame })
  render()
  const remeasured = render()
  assert.equal(remeasured.epubMeasured, true, '新章节测量后恢复已测量')
})

test('epub_paging_book_switch_resets_measurement', t => {
  const globals = installReaderGlobals()
  t.after(() => globals.restore())
  const harness = createHookHarness()
  const { doc, frame, state, render } = createPagingHarness(harness)
  render()
  const initial = render()
  initial.epubFrameRef.current = frame
  initial.onEpubLoad({ currentTarget: frame })
  render()
  const measured = render()
  assert.equal(measured.epubMeasured, true)
  assert.ok(measured.epubPageCount > 1)
  measured.goToEpubPage(2)
  const onPage = render()
  assert.ok(onPage.epubPage > 0, '切书前停在第 2 页')

  // 另一本书的起始章节 id 与 href 完全相同，也必须按书重置测量状态与页码。
  state.bookId = 'b2'
  render()
  const switched = render()
  assert.equal(switched.epubMeasured, false, '同章节 id/href 切书也重置为未测量')
  assert.equal(switched.epubPage, 0)
  assert.equal(switched.epubPageCount, 1)

  doc.URL = `${state.bookId}:${state.href}`
  switched.onEpubLoad({ currentTarget: frame })
  render()
  const remeasured = render()
  assert.equal(remeasured.epubMeasured, true, '新书测量后恢复已测量')
})
