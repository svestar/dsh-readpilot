import test from 'node:test'
import assert from 'node:assert/strict'
import { bindRuntime } from '../src/client/runtime.ts'
import { PAGE_GAP, measurePageMetrics } from '../src/client/modules/reader/paging.ts'
import { READER_PALETTES } from '../src/client/lib/preferences.ts'
import { useEpubPaging } from '../src/client/modules/reader/use-epub-paging.ts'

const FRAME_WIDTH = 210
const FRAME_HEIGHT = 800
const SCROLL_WIDTH = 12710
const HREF = 'blob:epub'

function sameDeps(left?: any[], right?: any[]): boolean {
  return Boolean(left && right && left.length === right.length && left.every((value, index) => Object.is(value, right[index])))
}

interface HarnessOptions {
  chapterId?: string
  toc?: Array<{ id: string }>
  readingMode?: 'paged' | 'scroll'
  layout?: 'single' | 'double'
  contentScrollWidth?: number
  anchor?: any
  selectChapter?: (bookId: string, chapterId: string) => Promise<boolean>
}

/** 最小 React harness：只为让分页 hook 的 state、ref 与 effect 能跑起来。 */
function createHarness(options: HarnessOptions = {}) {
  const states: any[] = []
  const refs: any[] = []
  const memos: Array<{ deps?: any[]; value: any }> = []
  const effectSlots: Array<{ deps?: any[]; cleanup?: () => void }> = []
  let effects: Array<{ slot: number; fn: () => any; deps?: any[] }> = []
  let hookIndex = 0
  let effectIndex = 0
  let pager: any = null
  const state = {
    chapterId: options.chapterId ?? 'c1',
    toc: options.toc ?? [{ id: 'c1' }],
    readingMode: options.readingMode ?? 'paged',
    layout: options.layout ?? 'single',
    anchor: options.anchor ?? null,
    selectChapter: options.selectChapter ?? (async () => true),
  }
  const React = {
    createElement: (type: any, props: any, ...children: any[]) => ({ type, props: { ...(props ?? {}), children }, children }),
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
        if (!Object.is(next, states[index])) states[index] = next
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
      if (!effectSlots[slot]?.deps || !deps || !sameDeps(effectSlots[slot].deps, deps)) effects.push({ slot, fn, deps })
    },
    useSyncExternalStore: (_subscribe: any, getSnapshot: any) => { hookIndex += 1; return getSnapshot() },
    Component: class {},
  }
  bindRuntime((name: string) => {
    if (name === 'react') return React
    if (name === 'react-dom') return { createPortal: (node: any) => node }
    if (name === '@deepseek-ai/dsh-client-ui-primitives/client') return { Modal: 'Modal', Tooltip: 'Tooltip', Toast: 'Toast', MarkdownText: 'MarkdownText' }
    throw new Error(`unexpected require: ${name}`)
  })
  ;(globalThis as any).requestAnimationFrame = (callback: () => void) => { callback(); return 0 }
  ;(globalThis as any).cancelAnimationFrame = () => {}
  ;(globalThis as any).window = { matchMedia: () => ({ matches: false }) }

  const makeNode = (): any => {
    const node: any = {
      id: '',
      textContent: '',
      attributes: {} as Record<string, string>,
      children: [] as any[],
      parent: null,
      setAttribute(name: string, value: string) { node.attributes[name] = value },
      remove() {
        const parent = node.parent
        if (!parent) return
        const index = parent.children.indexOf(node)
        if (index >= 0) parent.children.splice(index, 1)
        node.parent = null
      },
    }
    return node
  }
  const appendChild = (parent: any, child: any) => {
    child.parent = parent
    parent.children.push(child)
  }
  const head = { children: [] as any[], appendChild: (child: any) => appendChild(head, child) }
  const body = { children: [] as any[], appendChild: (child: any) => appendChild(body, child) }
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
  const html: any = {
    clientWidth: FRAME_WIDTH,
    clientHeight: FRAME_HEIGHT,
    scrollHeight: 2000,
    scrollLeft: 0,
    scrollTop: 0,
  }
  const baseScrollWidth = options.contentScrollWidth ?? SCROLL_WIDTH
  Object.defineProperty(html, 'scrollWidth', {
    get() {
      if (state.layout !== 'double') return baseScrollWidth
      const columnWidth = (FRAME_WIDTH - PAGE_GAP) / 2
      return baseScrollWidth + (findNode('dsh-readpilot-paging-tail') ? columnWidth + PAGE_GAP : 0)
    },
  })
  const listeners = new Map<string, Set<() => void>>()
  const doc: any = {
    documentElement: html,
    readyState: 'complete',
    URL: HREF,
    head,
    body,
    images: [],
    defaultView: { getComputedStyle: () => ({ width: `${FRAME_WIDTH}px` }) },
    getElementById: findNode,
    querySelector: () => null,
    createElement: makeNode,
    addEventListener(type: string, fn: () => void) {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type)!.add(fn)
    },
    removeEventListener(type: string, fn: () => void) { listeners.get(type)?.delete(fn) },
  }
  const frame: any = {
    src: HREF,
    contentDocument: doc,
    clientWidth: FRAME_WIDTH,
    clientHeight: FRAME_HEIGHT,
  }

  const render = () => {
    hookIndex = 0
    effectIndex = 0
    effects = []
    pager = useEpubPaging({
      screen: {
        kind: 'book',
        content: { chapterId: state.chapterId, blocks: [] },
        detail: { book: { id: 'b1' }, toc: state.toc },
      } as any,
      visual: { kind: 'epub', href: HREF } as any,
      readingMode: state.readingMode,
      layout: state.layout,
      anchor: state.anchor,
      selectChapter: state.selectChapter,
      palette: READER_PALETTES.light,
      setSelection: () => {},
    })
    return pager
  }

  return {
    html,
    doc,
    get metrics() {
      return measurePageMetrics(FRAME_WIDTH, baseScrollWidth, state.layout, PAGE_GAP, state.layout === 'double' ? 1 : 0)
    },
    render,
    update(patch: Partial<HarnessOptions>) { Object.assign(state, patch) },
    emitScroll() { for (const listener of [...(listeners.get('scroll') ?? [])]) listener() },
    /** 把 iframe 交给 hook 的 ref，再运行 pending effect 直到状态稳定。 */
    measure() {
      render().epubFrameRef.current = frame
      for (let pass = 0; pass < 8; pass += 1) {
        render()
        if (effects.length === 0) break
        const list = effects
        effects = []
        for (const item of list) {
          effectSlots[item.slot]?.cleanup?.()
          const cleanup = item.fn()
          effectSlots[item.slot] = { deps: item.deps, cleanup: typeof cleanup === 'function' ? cleanup : undefined }
        }
      }
      return pager
    },
  }
}

test('epub_jump_lands_on_the_requested_page', () => {
  const harness = createHarness()
  const pager = harness.measure()
  assert.equal(pager.epubPageCount, harness.metrics.pageCount)
  pager.goToEpubPage(20)
  assert.equal(harness.render().epubPage, 19)
  assert.equal(harness.html.scrollLeft, 19 * harness.metrics.stride)
})

test('epub_step_still_turns_one_page', () => {
  const harness = createHarness()
  const pager = harness.measure()
  pager.goToEpubPage(20)
  harness.render().goEpubPage(-1)
  assert.equal(harness.render().epubPage, 18)
  assert.equal(harness.html.scrollLeft, 18 * harness.metrics.stride)
})

test('epub_double_last_page_uses_start_column', () => {
  const columnWidth = (FRAME_WIDTH - PAGE_GAP) / 2
  const harness = createHarness({
    layout: 'double',
    contentScrollWidth: 3 * columnWidth + 2 * PAGE_GAP,
  })
  const pager = harness.measure()
  const stride = 2 * (columnWidth + PAGE_GAP)
  assert.equal(pager.epubPageCount, 2)
  assert.equal(pager.epubPageTotal, 3)
  assert.equal(pager.epubPageStart, 1)
  assert.equal(pager.epubPageEnd, 2)
  assert.ok(harness.doc.getElementById('dsh-readpilot-paging-tail'))
  pager.goToEpubPage(2)
  const last = harness.render()
  assert.equal(last.epubPage, 1)
  assert.equal(last.epubPageStart, 3)
  assert.equal(last.epubPageEnd, 3)
  assert.equal(harness.html.scrollLeft, stride)
  assert.ok(harness.html.scrollLeft + harness.html.clientWidth <= harness.html.scrollWidth)

  const single = createHarness()
  single.measure()
  assert.equal(single.doc.getElementById('dsh-readpilot-paging-tail'), null)
})

test('epub_chapter_turn_failure_ignores_stale_request', async () => {
  const pending: Array<(ok: boolean) => void> = []
  const selectChapter = () => new Promise<boolean>(resolve => { pending.push(resolve) })
  const harness = createHarness({ toc: [{ id: 'c1' }, { id: 'c2' }, { id: 'c3' }], selectChapter })
  const pager = harness.measure()
  pager.goToEpubPage(harness.metrics.pageCount)
  harness.render().goEpubPage(1)
  assert.equal(pending.length, 1)
  harness.update({ chapterId: 'c3' })
  const moved = harness.measure()
  assert.equal(moved.epubPage, 0)
  pending[0](false)
  await new Promise(resolve => setImmediate(resolve))
  const after = harness.render()
  assert.equal(after.epubPage, 0)
  after.goEpubPage(1)
  assert.equal(harness.render().epubPage, 1)
})

test('epub_chapter_turn_failure_restores_state', async () => {
  const forward = createHarness({ toc: [{ id: 'c1' }, { id: 'c2' }], selectChapter: async () => false })
  const pager = forward.measure()
  const last = forward.metrics.pageCount - 1
  pager.goToEpubPage(forward.metrics.pageCount)
  assert.equal(forward.render().epubPage, last)
  forward.render().goEpubPage(1)
  await new Promise(resolve => setImmediate(resolve))
  const restored = forward.render()
  assert.equal(restored.epubPage, last)
  restored.goEpubPage(-1)
  assert.equal(forward.render().epubPage, last - 1)

  const backward = createHarness({
    chapterId: 'c2',
    toc: [{ id: 'c1' }, { id: 'c2' }],
    selectChapter: async () => false,
  })
  const backwardPager = backward.measure()
  assert.equal(backwardPager.epubPage, 0)
  backwardPager.goEpubPage(-1)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(backward.render().epubPage, 0)
  backward.update({ chapterId: 'c1' })
  assert.equal(backward.measure().epubPage, 0)
})

test('epub_scroll_mode_tracks_and_restores_fraction', () => {
  const tracked = createHarness({ readingMode: 'scroll' })
  tracked.html.scrollHeight = 2000
  tracked.html.clientHeight = 800
  tracked.html.scrollTop = 600
  const pager = tracked.measure()
  assert.equal(pager.epubScrollFraction, 0.5)
  tracked.html.scrollTop = 1200
  tracked.emitScroll()
  assert.equal(tracked.render().epubScrollFraction, 1)

  const restored = createHarness({
    readingMode: 'scroll',
    anchor: { chapterId: 'c1', fraction: 0.25, token: 1 },
  })
  restored.html.scrollHeight = 2000
  restored.html.clientHeight = 800
  const restoredPager = restored.measure()
  assert.equal(restored.html.scrollTop, 300)
  assert.equal(restoredPager.epubScrollFraction, 0.25)
})

test('epub_frame_error_retry', () => {
  const harness = createHarness()
  const pager = harness.measure()
  const frame = pager.epubFrameRef.current
  const errorNode = {
    getAttribute: (name: string) => ({
      'data-code': 'epub-version-busy',
      'data-message': 'EPUB 版本正在读取，请稍后重试',
      'data-retryable': 'true',
    } as Record<string, string>)[name] ?? null,
  }
  harness.doc.querySelector = (selector: string) => selector === '[data-dsh-readpilot-media-error]' ? errorNode : null
  pager.onEpubLoad({ currentTarget: frame })
  let view = harness.render()
  assert.deepEqual(view.epubError, { code: 'epub-version-busy', message: 'EPUB 版本正在读取，请稍后重试', retryable: true })
  assert.equal(view.epubMeasured, false, '错误文档不进入分页测量')
  view.retryEpub()
  view = harness.render()
  assert.equal(view.epubError, null)
  assert.equal(view.epubRetryKey, 1, '重试递增加载 key')
  harness.doc.querySelector = () => null
  view.onEpubLoad({ currentTarget: frame })
  view = harness.measure()
  assert.equal(view.epubError, null)
  assert.equal(view.epubMeasured, true, '重试加载成功后恢复测量')
})

test('epub_retry_guard', () => {
  const harness = createHarness()
  const pager = harness.measure()
  const frame = pager.epubFrameRef.current
  const errorNode = {
    getAttribute: (name: string) => ({
      'data-code': 'invalid-epub',
      'data-message': 'EPUB 文件格式无效',
      'data-retryable': 'false',
    } as Record<string, string>)[name] ?? null,
  }
  harness.doc.querySelector = (selector: string) => selector === '[data-dsh-readpilot-media-error]' ? errorNode : null
  pager.onEpubLoad({ currentTarget: frame })
  let view = harness.render()
  const expected = { code: 'invalid-epub', message: 'EPUB 文件格式无效', retryable: false }
  assert.deepEqual(view.epubError, expected)
  view.retryEpub()
  view = harness.render()
  assert.deepEqual(view.epubError, expected, '不可重试错误不因 retryEpub 清除')
  assert.equal(view.epubRetryKey, 0, '不可重试错误不递增加载 key')
})

test('epub_unmarked_500', () => {
  const harness = createHarness()
  const pager = harness.measure()
  const frame = pager.epubFrameRef.current
  harness.doc.querySelector = () => null
  harness.doc.body = { children: [{ localName: 'pre' }], textContent: '插件内部错误' }
  pager.onEpubLoad({ currentTarget: frame })
  let view = harness.render()
  const expected = { code: 'media-error', message: '插件内部错误', retryable: false }
  assert.deepEqual(view.epubError, expected)
  assert.equal(view.epubMeasured, false, '旧 500 错误页不进入分页测量')
  view.retryEpub()
  view = harness.render()
  assert.deepEqual(view.epubError, expected, '未标记旧 500 错误页按不可重试处理')
  assert.equal(view.epubRetryKey, 0)
})
