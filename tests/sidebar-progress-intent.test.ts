import test from 'node:test'
import assert from 'node:assert/strict'
import { bindRuntime } from '../src/client/runtime.ts'
import { useSidebarProgress } from '../src/client/modules/sidebar/use-sidebar-progress.ts'
import {
  SIDEBAR_WHEEL_THRESHOLD,
  markSidebarProgressIntent,
  sidebarEpubTurnTarget,
  sidebarPdfTarget,
  sidebarTextTurnTarget,
  sidebarWheelTarget,
  wheelTurnDirection,
} from '../src/client/modules/sidebar/navigation.ts'

function bookScreen(bookId: string, format: 'txt' | 'pdf', chapters: string[], chapterId: string, progress: any = null) {
  return {
    kind: 'book',
    detail: {
      book: { id: bookId, title: bookId, format },
      supported: true,
      toc: chapters.map(id => ({ id, title: id, chars: 1 })),
      progress,
    },
    content: { chapterId, title: chapterId, blocks: [{ type: 'p', text: '正文' }] },
  } as any
}

function wheelState() {
  return { text: { accumulated: 0 }, pdf: { accumulated: 0 } }
}

const frameTarget = { closest: (selector: string) => selector === '.dsh-readpilot-page-frame' }
const tocTarget = { closest: (selector: string) => selector.includes('toc-layer') }

/** 侧栏进度 hook 的最小 React harness：手动控制 effect 刷新与定时器。 */
function createProgressHarness(initial: {
  screen: any
  mode?: 'text' | 'original'
  visual?: any
  pdfPageCount?: number
  chapterFraction?: number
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
      if (!effectSlots[slot]?.deps || !deps || !sameDeps(effectSlots[slot].deps, deps)) effects.push({ slot, fn, deps })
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
    mode: initial.mode ?? 'text',
    visual: initial.visual ?? null,
    pdfPageCount: initial.pdfPageCount ?? 0,
    textPager: { page: 0, pageCount: 2, pageStart: 1, pageEnd: 1, pageTotal: 1, chapterFraction: initial.chapterFraction ?? 0, layoutReady: true },
  }
  const intent: any = { token: 0, pending: false }
  const progressIntentRef = { current: intent }
  return {
    state,
    intent,
    progressIntentRef,
    progressCalls: () => calls.filter(entry => entry.method === 'progress'),
    mark(target?: any) { markSidebarProgressIntent(intent, target) },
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
        epubPage: 0,
        epubPageCount: 1,
        epubMeasured: true,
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

test('sidebar_wheel_without_page_change_keeps_pending_progress', async () => {
  const screen = bookScreen('b1', 'txt', ['c1', 'c2'], 'c1')
  const pager = { page: 0, pageCount: 2, layoutReady: true }
  const input = { screen, mode: 'text' as const, visual: null, textPager: pager, pageCount: 0 }
  assert.equal(sidebarWheelTarget({ ...input, event: { deltaY: 80, ctrlKey: true, target: frameTarget }, wheels: wheelState() }), null, 'ctrl+滚轮不翻页')
  assert.equal(sidebarWheelTarget({ ...input, event: { deltaY: SIDEBAR_WHEEL_THRESHOLD - 1, target: frameTarget }, wheels: wheelState() }), null, '阈值内滚轮不翻页')
  assert.equal(sidebarWheelTarget({ ...input, event: { deltaY: 60, target: tocTarget }, wheels: wheelState() }), null, '目录滚轮不翻页')
  const singleChapter = bookScreen('b1', 'txt', ['c1'], 'c1')
  assert.equal(sidebarWheelTarget({
    ...input,
    screen: singleChapter,
    textPager: { page: 1, pageCount: 2, layoutReady: true },
    event: { deltaY: 60, target: frameTarget },
    wheels: wheelState(),
  }), null, '书末边界滚轮不翻页')

  const harness = createProgressHarness({ screen, mode: 'text', chapterFraction: 0.2 })
  harness.render()
  harness.flush()
  harness.runTimers()
  harness.mark({ bookId: 'b1', chapterId: 'c1' })
  harness.state.textPager = { ...harness.state.textPager, chapterFraction: 0.4 }
  harness.render()
  harness.flush()
  const token = harness.intent.token
  const blocked = sidebarWheelTarget({ ...input, event: { deltaY: 10, target: frameTarget }, wheels: wheelState() })
  assert.equal(blocked, null)
  if (blocked) markSidebarProgressIntent(harness.intent, blocked)
  assert.equal(harness.intent.token, token, '无实际翻页的滚轮不递增意图 token')
  harness.runTimers()
  await Promise.resolve()
  const written = harness.progressCalls()
  assert.equal(written.length, 1, '原定时器仍按原计划提交待写进度')
  assert.equal(written[0].payload.chapterId, 'c1')
  assert.equal(written[0].payload.chapterFraction, 0.4)
  assert.equal(harness.intent.pending, false)
})

test('sidebar_wheel_page_turn_marks_navigation', () => {
  const screen = bookScreen('b1', 'txt', ['c1', 'c2'], 'c1')
  const wheels = wheelState()
  assert.equal(wheelTurnDirection(wheels.text, { deltaY: 20 }), null)
  assert.equal(wheelTurnDirection(wheels.text, { deltaY: 20 }), 1)
  assert.deepEqual(sidebarWheelTarget({
    event: { deltaY: 60, target: frameTarget }, screen, mode: 'text', visual: null,
    textPager: { page: 0, pageCount: 2, layoutReady: true }, pageCount: 0, wheels: wheelState(),
  }), { bookId: 'b1', chapterId: 'c1' })
  assert.deepEqual(sidebarTextTurnTarget(screen, { page: 1, pageCount: 2, layoutReady: true }, 1), {
    bookId: 'b1', chapterId: 'c2', chapterFraction: 0,
  })
  assert.equal(sidebarTextTurnTarget(singleChapterScreen(), { page: 1, pageCount: 2, layoutReady: true }, 1), null)

  const pdfScreen = {
    kind: 'book',
    detail: { book: { id: 'b1', format: 'pdf', title: '扫描书' }, supported: true, toc: [{ id: 'scan', title: '扫描书', page: 1 }], pageCount: 1500 },
    content: { chapterId: 'scan', title: '扫描书', blocks: [] },
  } as any
  assert.deepEqual(sidebarPdfTarget(pdfScreen, 3, 1, 1500), { bookId: 'b1', chapterId: 'scan', page: 4 })
  assert.equal(sidebarPdfTarget(pdfScreen, 1500, 1, 1500), null)
  assert.equal(sidebarPdfTarget(pdfScreen, 1, -1, 1500), null)
  assert.deepEqual(sidebarPdfTarget(pdfScreen, 1, 1, 0), { bookId: 'b1', chapterId: 'scan', page: 2 }, '页数未知时仍按位移计算目标页')

  const epubScreen = {
    kind: 'book',
    detail: { book: { id: 'b1', format: 'epub', title: '书' }, supported: true, toc: [{ id: 'c1', title: '一' }, { id: 'c2', title: '二' }] },
    content: { chapterId: 'c1', title: '一', blocks: [] },
  } as any
  assert.equal(sidebarEpubTurnTarget(epubScreen, { page: 0, pageCount: 1, measured: false }, 1), null)
  assert.deepEqual(sidebarEpubTurnTarget(epubScreen, { page: 0, pageCount: 1, measured: true }, 1), { bookId: 'b1', chapterId: 'c2' })
  assert.equal(sidebarEpubTurnTarget(epubScreen, { page: 0, pageCount: 1, measured: true }, -1), null)

  const harness = createProgressHarness({ screen, mode: 'text', chapterFraction: 0.2 })
  harness.render()
  harness.flush()
  harness.runTimers()
  const target = sidebarWheelTarget({
    event: { deltaY: 60, target: frameTarget }, screen, mode: 'text', visual: null,
    textPager: { page: 0, pageCount: 2, layoutReady: true }, pageCount: 0, wheels: wheelState(),
  })
  assert.ok(target)
  harness.mark(target)
  harness.state.textPager = { ...harness.state.textPager, chapterFraction: 0.5 }
  harness.render()
  harness.flush()
  harness.runTimers()
  const written = harness.progressCalls()
  assert.equal(written.length, 1)
  assert.equal(written[0].payload.chapterId, 'c1')
  assert.equal(written[0].payload.chapterFraction, 0.5)
})

test('sidebar_turn_unknown_chapter', () => {
  const screen = bookScreen('b1', 'txt', ['c1', 'c2'], 'missing')
  assert.equal(sidebarTextTurnTarget(screen, { page: 1, pageCount: 2, layoutReady: true }, 1), null, '章节不在目录且位于末页时无下一章')
  assert.equal(sidebarTextTurnTarget(screen, { page: 0, pageCount: 2, layoutReady: true }, -1), null, '章节不在目录且位于首页时无上一章')
  assert.deepEqual(sidebarTextTurnTarget(screen, { page: 0, pageCount: 2, layoutReady: true }, 1), {
    bookId: 'b1', chapterId: 'missing',
  })
})

test('sidebar_wheel_pending', async () => {
  const screen = bookScreen('b1', 'txt', ['c1', 'c2'], 'c1')
  const harness = createProgressHarness({ screen, mode: 'text', chapterFraction: 0.2 })
  let view = harness.render()
  harness.flush()
  harness.runTimers()
  harness.mark({ bookId: 'b1', chapterId: 'c1' })
  harness.state.textPager = { ...harness.state.textPager, chapterFraction: 0.4 }
  view = harness.render()
  harness.flush()
  const token = harness.intent.token
  view.onSidebarWheel({ deltaY: 10, target: frameTarget })
  view.onSidebarWheel({ deltaY: 80, ctrlKey: true, target: frameTarget })
  view.onSidebarWheel({ deltaY: 60, target: tocTarget })
  assert.equal(harness.intent.token, token, '无实际翻页的滚轮不递增意图 token')
  assert.equal(harness.intent.pending, true)
  harness.runTimers()
  await Promise.resolve()
  const written = harness.progressCalls()
  assert.equal(written.length, 1, '原定时器仍按原计划提交待写进度')
  assert.equal(written[0].payload.chapterId, 'c1')
  assert.equal(written[0].payload.chapterFraction, 0.4)
  assert.equal(harness.intent.pending, false)
})

test('sidebar_wheel_marks', () => {
  const boundary = createProgressHarness({ screen: bookScreen('b1', 'txt', ['c1'], 'c1'), mode: 'text' })
  boundary.state.textPager = { ...boundary.state.textPager, page: 1 }
  const boundaryView = boundary.render()
  boundary.flush()
  boundaryView.onSidebarWheel({ deltaY: 60, target: frameTarget })
  assert.equal(boundary.intent.pending, false, '书末边界滚轮不标记意图')

  const screen = bookScreen('b1', 'txt', ['c1', 'c2'], 'c1')
  const harness = createProgressHarness({ screen, mode: 'text', chapterFraction: 0.2 })
  let view = harness.render()
  harness.flush()
  harness.runTimers()
  const before = harness.intent.token
  view.onSidebarWheel({ deltaY: 60, target: frameTarget })
  assert.equal(harness.intent.token, before + 1)
  assert.equal(harness.intent.pending, true)
  assert.deepEqual(harness.intent.target, { bookId: 'b1', chapterId: 'c1' })
  harness.state.textPager = { ...harness.state.textPager, chapterFraction: 0.5 }
  view = harness.render()
  harness.flush()
  harness.runTimers()
  const written = harness.progressCalls()
  assert.equal(written.length, 1)
  assert.equal(written[0].payload.chapterId, 'c1')
  assert.equal(written[0].payload.chapterFraction, 0.5)
})

test('sidebar_wheel_resets', () => {
  const visualTarget = { closest: (selector: string) => selector === '.dsh-readpilot-visual' }
  const text = createProgressHarness({ screen: bookScreen('book-a', 'txt', ['c1', 'c2'], 'c1'), mode: 'text' })
  let textView = text.render()
  text.flush()
  text.runTimers()
  textView.onSidebarWheel({ deltaY: 30, target: frameTarget })
  text.state.screen = bookScreen('book-b', 'txt', ['c1', 'c2'], 'c1')
  textView = text.render()
  text.flush()
  textView.onSidebarWheel({ deltaY: 30, target: frameTarget })
  assert.equal(text.intent.pending, false, '同章节 id 换书后不沿用上一本滚轮累计')
  assert.equal(text.intent.token, 0)

  const pdfScreen = (bookId: string) => ({
    kind: 'book',
    detail: { book: { id: bookId, title: bookId, format: 'pdf' }, supported: true, toc: [{ id: 'scan', title: '扫描书', page: 1 }], pageCount: 400, progress: null },
    content: { chapterId: 'scan', title: '扫描书', blocks: [] },
  }) as any
  const pdf = createProgressHarness({
    screen: pdfScreen('pdf-a'), mode: 'original', visual: { kind: 'pdf', page: 1, scale: 1.5 }, pdfPageCount: 400,
  })
  let pdfView = pdf.render()
  pdf.flush()
  pdf.runTimers()
  pdfView.onSidebarWheel({ deltaY: 25, target: visualTarget })
  pdf.state.screen = pdfScreen('pdf-b')
  pdfView = pdf.render()
  pdf.flush()
  pdfView.onSidebarWheel({ deltaY: 25, target: visualTarget })
  assert.equal(pdf.intent.pending, false, '同章节与页数的 PDF 换书后不沿用滚轮累计')
  assert.equal(pdf.intent.token, 0)
})

function singleChapterScreen() {
  return bookScreen('b1', 'txt', ['c1'], 'c1')
}

test('sidebar_target_chapter_ignores_stale_render', async () => {
  const harness = createProgressHarness({ screen: bookScreen('b1', 'txt', ['c1', 'c2'], 'c1'), mode: 'text', chapterFraction: 0.2 })
  harness.render()
  harness.flush()
  harness.runTimers()
  harness.mark({ bookId: 'b1', chapterId: 'c2', chapterFraction: 0 })
  harness.render()
  harness.flush()
  harness.runTimers()
  assert.equal(harness.progressCalls().length, 0, '旧章节渲染不提交目标进度')
  assert.equal(harness.intent.pending, true, '旧渲染不清除待写意图')

  harness.state.screen = bookScreen('b1', 'txt', ['c1', 'c2'], 'c1')
  harness.render()
  harness.flush()
  harness.runTimers()
  assert.equal(harness.progressCalls().length, 0, '被动刷新回旧章仍不提交')

  harness.state.screen = bookScreen('b1', 'txt', ['c1', 'c2'], 'c2')
  harness.state.textPager = { ...harness.state.textPager, chapterFraction: 0 }
  harness.render()
  harness.flush()
  harness.runTimers()
  await Promise.resolve()
  const written = harness.progressCalls()
  assert.equal(written.length, 1)
  assert.equal(written[0].payload.chapterId, 'c2')
  assert.equal(written[0].payload.chapterFraction, 0)
  assert.equal(harness.intent.pending, false)
})

test('sidebar_target_waits_for_book_render_and_clears_on_switch', async () => {
  const harness = createProgressHarness({ screen: bookScreen('b1', 'txt', ['c1', 'c2'], 'c1'), mode: 'text', chapterFraction: 0.2 })
  harness.render()
  harness.flush()
  harness.runTimers()
  harness.mark({ bookId: 'b2', chapterId: 'd1' })
  harness.render()
  harness.flush()
  harness.runTimers()
  assert.equal(harness.progressCalls().length, 0, '目标书未渲染前旧书不盲目提交')
  assert.equal(harness.intent.pending, true)

  harness.state.screen = bookScreen('b2', 'txt', ['d1'], 'd1')
  harness.state.textPager = { ...harness.state.textPager, chapterFraction: 0 }
  harness.render()
  harness.flush()
  harness.runTimers()
  await Promise.resolve()
  let written = harness.progressCalls()
  assert.equal(written.length, 1)
  assert.equal(written[0].payload.bookId, 'b2')
  assert.equal(written[0].payload.chapterId, 'd1')
  assert.equal(harness.intent.pending, false)

  harness.mark({ bookId: 'b2', chapterId: 'd2' })
  harness.state.screen = bookScreen('b3', 'txt', ['e1'], 'e1')
  harness.render()
  harness.flush()
  harness.runTimers()
  written = harness.progressCalls()
  assert.equal(written.length, 1, '离开旧书后不把旧意图写到新书')
  assert.equal(harness.intent.pending, false, '换书明确丢弃旧意图')
  assert.equal(harness.intent.target, undefined)
})
