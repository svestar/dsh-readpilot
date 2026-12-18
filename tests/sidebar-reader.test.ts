import test from 'node:test'
import assert from 'node:assert/strict'
import { parseHTML } from 'linkedom'
import { bindRuntime } from '../src/client/runtime.ts'
import { useSidebarProgress } from '../src/client/modules/sidebar/use-sidebar-progress.ts'
import { consumePendingBlock, preserveSidebarVisual, prefillCompanionQuote, chapterFractionForOffset, sidebarModeFor, tocUsesPages } from '../src/client/modules/sidebar/navigation.ts'
import { reflowEnabledFor } from '../src/client/lib/preferences.ts'
import { offsetInChapter } from '../src/client/modules/reader/anchor.ts'

test('sidebar_pdf_visual_keeps_current_page_when_chapter_updates', () => {
  const current = { kind: 'pdf' as const, page: 2, scale: 1.5 }
  const chapterStart = { kind: 'pdf' as const, page: 1, scale: 1.5 }
  assert.deepEqual(preserveSidebarVisual(current, chapterStart, false), current)
  assert.deepEqual(preserveSidebarVisual(current, chapterStart, true), chapterStart)
})

test('sidebar_epub_visual_keeps_same_href_and_follows_chapter_change', () => {
  const current = { kind: 'epub' as const, href: 'ch1.xhtml' }
  assert.deepEqual(preserveSidebarVisual(current, { kind: 'epub', href: 'ch1.xhtml' }, false), current)
  assert.deepEqual(preserveSidebarVisual(current, { kind: 'epub', href: 'ch2.xhtml' }, false), { kind: 'epub', href: 'ch2.xhtml' })
})

test('sidebar_toc_uses_pages_for_pdf_original', () => {
  assert.equal(tocUsesPages('pdf', 'original', false), true)
  assert.equal(tocUsesPages('pdf', 'original', true), true)
  assert.equal(tocUsesPages('pdf', 'text', false), false)
  assert.equal(tocUsesPages('epub', 'original', false), false)
  assert.equal(tocUsesPages('txt', 'text', false), false)
})

test('sidebar_mode_follows_the_main_reader_default', () => {
  assert.equal(sidebarModeFor(reflowEnabledFor({}, 'b1', 'pdf'), false), 'original', 'PDF 默认原版')
  assert.equal(sidebarModeFor(reflowEnabledFor({}, 'b1', 'epub'), false), 'original', 'EPUB 默认原版')
  assert.equal(sidebarModeFor(reflowEnabledFor({}, 'b1', 'md'), false), 'text', 'TXT/Markdown 默认重排')
  assert.equal(sidebarModeFor(reflowEnabledFor({ b1: true }, 'b1', 'pdf'), false), 'text', '主阅读器切过重排就跟随')
  assert.equal(sidebarModeFor(true, true), 'original', '扫描版只能原版')
})

test('sidebar_chapter_offset_maps_to_reading_fraction', () => {
  const blocks = [{ text: 'abcd' }, { text: 'ef' }]
  assert.equal(chapterFractionForOffset(blocks, 3), 3 / 8)
  assert.equal(chapterFractionForOffset(blocks, -5), 0)
  assert.equal(chapterFractionForOffset(blocks, 50), 1)
  assert.equal(chapterFractionForOffset(blocks, null), null)
  assert.equal(chapterFractionForOffset([], 1), null)
})

test('sidebar_offset_fraction_uses_joined_chapter_text_length', () => {
  const blocks = [{ text: 'abcd' }, { text: 'ef' }]
  // offsetInChapter 计入块间 \n\n：第二块起点是 6，整章长度是 8。
  assert.equal(offsetInChapter(blocks, 1, 0), 6)
  assert.equal(chapterFractionForOffset(blocks, 6), 0.75)
  assert.equal(chapterFractionForOffset(blocks, 8), 1)
})

/** 最小 React harness：只为让侧栏进度 hook 的 state、ref 与 effect 跑起来。 */
function createSidebarProgressHarness(options: { screen?: any; visual?: any; epubPage?: number; epubPageCount?: number } = {}) {
  const states: any[] = []
  const refs: any[] = []
  const timers = new Map<number, () => void>()
  const calls: Array<{ method: string; payload: any }> = []
  let effects: Array<() => void | (() => void)> = []
  let cleanups: Array<() => void> = []
  let hookIndex = 0
  let timerId = 0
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
        states[index] = typeof value === 'function' ? value(states[index]) : value
      }]
    },
    useCallback: (callback: any) => callback,
    useMemo: (factory: any) => factory(),
    useEffect(effect: () => void | (() => void)) { effects.push(effect) },
    useSyncExternalStore: (_subscribe: any, getSnapshot: any) => getSnapshot(),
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
  const userMovedRef = { current: false }
  const textPager = { pageStart: 1, pageEnd: 1, pageTotal: 1, chapterFraction: 0, layoutReady: true } as any
  const screen = options.screen ?? {
    kind: 'book',
    detail: { book: { id: 'b1', format: 'pdf', title: '书' }, toc: [{ id: 'scan', title: '书', page: 1 }] },
    content: { chapterId: 'scan', title: '书', blocks: [] },
  } as any

  return {
    userMovedRef,
    progressCalls: () => calls.filter(entry => entry.method === 'progress'),
    render(page: number) {
      hookIndex = 0
      effects = []
      return useSidebarProgress({
        call,
        screen,
        mode: 'original',
        textPager,
        visual: options.visual ?? { kind: 'pdf', page, scale: 1.5 },
        pdfPageCount: 406,
        epubPage: options.epubPage ?? 0,
        epubPageCount: options.epubPageCount ?? 1,
        sessionId: 's1',
        activeChapterId: screen.content.chapterId,
        contentRef: { current: null },
        userMovedRef,
      })
    },
    /** 先跑上一轮的清理，再按声明顺序跑新 effect。 */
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
    runTimers() {
      for (const callback of [...timers.values()]) callback()
      timers.clear()
    },
  }
}

test('sidebar_progress_writes_only_after_user_navigation', () => {
  const harness = createSidebarProgressHarness()
  harness.render(1)
  harness.flush()
  harness.runTimers()
  assert.equal(harness.progressCalls().length, 0)

  // 打开后视觉页与页数陆续落定，没有用户操作就不写进度。
  harness.render(5)
  harness.flush()
  harness.runTimers()
  assert.equal(harness.progressCalls().length, 0)

  harness.userMovedRef.current = true
  harness.render(6)
  harness.flush()
  harness.runTimers()
  const written = harness.progressCalls()
  assert.equal(written.length, 1)
  assert.equal(written[0].payload.chapterId, 'scan')
  assert.equal(written[0].payload.percent, 1.2)
  // 标记消费后，布局再次落定也不会补写。
  assert.equal(harness.userMovedRef.current, false)
  harness.render(7)
  harness.flush()
  harness.runTimers()
  assert.equal(harness.progressCalls().length, 1)
})

test('sidebar_epub_last_page_percent_reaches_book_end', () => {
  const screen = {
    kind: 'book',
    detail: { book: { id: 'b1', format: 'epub', title: '书' }, toc: [{ id: 'c1', title: '一' }, { id: 'c2', title: '二' }] },
    content: { chapterId: 'c2', title: '二', blocks: [] },
  } as any
  const harness = createSidebarProgressHarness({
    screen,
    visual: { kind: 'epub', href: 'ch2.xhtml' },
    epubPage: 4,
    epubPageCount: 5,
  })
  harness.userMovedRef.current = true
  const progress = harness.render(0)
  harness.flush()
  harness.runTimers()
  assert.equal(progress.readingPercent, 100)
  const written = harness.progressCalls()
  assert.equal(written.length, 1)
  assert.equal(written[0].payload.chapterFraction, 1)
  assert.equal(written[0].payload.percent, 100)
})

test('sidebar_pending_block_jumps_with_rendered_text_fraction', () => {
  const { document } = parseHTML(
    '<html><body><div data-block-index="0"><p>abcdefghij</p></div></body></html>',
  )
  const calls: Array<[number, number]> = []
  const consumed = consumePendingBlock(
    { blockIndex: 0, blockOffset: 4 },
    document.body as unknown as Element,
    (blockIndex, fraction) => calls.push([blockIndex, fraction]),
  )
  assert.equal(consumed, true)
  assert.deepEqual(calls, [[0, 0.4]])
})

test('sidebar_pending_block_waits_until_the_block_exists', () => {
  const { document } = parseHTML('<html><body><div data-block-index="1"></div></body></html>')
  let called = false
  assert.equal(consumePendingBlock(
    { blockIndex: 0, blockOffset: 4 },
    document.body as unknown as Element,
    () => { called = true },
  ), false)
  assert.equal(called, false)
  assert.equal(consumePendingBlock(null, document.body as unknown as Element, () => { called = true }), false)
})

test('sidebar_companion_quote_uses_native_quote_insertion', () => {
  const quotes: string[] = []
  const drafts: string[] = []
  const inserted = prefillCompanionQuote({
    insertQuote(text) { quotes.push(text); return true },
    setDraft(text) { drafts.push(text) },
  }, 'a\nb')
  assert.equal(inserted, true)
  assert.deepEqual(quotes, ['a\nb'])
  assert.deepEqual(drafts, [])
})

test('sidebar_companion_quote_falls_back_to_the_draft', () => {
  const drafts: string[] = []
  const inserted = prefillCompanionQuote({
    insertQuote() { return false },
    setDraft(text) { drafts.push(text) },
  }, 'a\nb')
  assert.equal(inserted, true)
  assert.deepEqual(drafts, ['> a\n> b\n\n'])
})

test('sidebar_companion_quote_tolerates_a_throwing_composer', () => {
  const drafts: string[] = []
  const inserted = prefillCompanionQuote({
    insertQuote() { throw new Error('busy') },
    setDraft(text) { drafts.push(text) },
  }, 'quote')
  assert.equal(inserted, true)
  assert.deepEqual(drafts, ['> quote\n\n'])
})

test('sidebar_companion_quote_requires_text_and_actions', () => {
  assert.equal(prefillCompanionQuote({ setDraft() {} }, '   '), false)
  assert.equal(prefillCompanionQuote(null, 'quote'), false)
  assert.equal(prefillCompanionQuote({}, 'quote'), false)
})
