import test from 'node:test'
import assert from 'node:assert/strict'
import { createHarness, installGlobals, settle } from './support/hook-harness.ts'
import { useSidebarReader } from '../src/client/modules/sidebar/use-sidebar-reader.ts'
import { rememberReaderScreen } from '../src/client/modules/reader/screen.ts'

const text = (key: string) => key

const detail = (progress: any) => ({
  book: { id: 'b1', title: 'PDF 书', format: 'pdf', mtimeMs: 1, contentKey: 'k' },
  supported: true,
  toc: [
    { id: 'c1', title: '一', chars: 1, page: 1 },
    { id: 'c2', title: '二', chars: 1, page: 30 },
  ],
  pageCount: 100,
  progress,
})

/** 侧栏跟随测试的窗口：可控的 400ms 定时器与基础浏览器全局。 */
function installSidebarWindow() {
  const globals = installGlobals()
  const timers = new Map<number, () => void>()
  let timerId = 0
  const win = (globalThis as any).window
  win.setTimeout = (callback: () => void) => {
    timers.set(++timerId, callback)
    return timerId
  }
  win.clearTimeout = (timer: number) => { timers.delete(timer) }
  win.dispatchEvent = () => true
  win.getSelection = () => null
  ;(globalThis as any).document.visibilityState = 'visible'
  ;(globalThis as any).document.getSelection = () => null
  ;(globalThis as any).ResizeObserver = class { observe() {} disconnect() {} }
  return {
    runTimers() {
      const current = [...timers.values()]
      timers.clear()
      for (const callback of current) callback()
    },
    restore: globals.restore,
  }
}

function baseCall(progress: () => any) {
  return (async (method: string, payload: any) => {
    if (method === 'sessionBook') return { bookId: 'b1', title: 'PDF 书', format: 'pdf', progress: progress() }
    if (method === 'open') return detail(progress())
    if (method === 'readingProgress') return progress()
    if (method === 'chapter') return { chapterId: payload.chapterId, title: payload.chapterId, blocks: [{ type: 'p', text: '正文' }] }
    if (method === 'pageView') return { width: 500, height: 700, pageCount: 100, textItems: [] }
    if (method === 'readerActions') return { actions: [] }
    if (method === 'readerReceipts') return { receipts: [] }
    if (method === 'notes.list') return { notes: [] }
    return {}
  }) as any
}

async function loadReader(hook: () => any, harness: ReturnType<typeof createHarness>) {
  harness.mount(hook); await settle(); harness.mount(hook); await settle()
  return harness.mount(hook)
}

test('sidebar_follow_cleared_pending', async () => {
  for (const failWrite of [false, true]) {
    for (const rejectFollow of [false, true]) {
      rememberReaderScreen({ kind: 'library' })
      const window = installSidebarWindow()
      const harness = createHarness()
      try {
        const progress = { chapterId: 'c1', chapterFraction: 0, percent: 0 }
        const base = baseCall(() => progress)
        let revision = 0
        let gate: { resolve: (value: any) => void; reject: (cause: Error) => void } | null = null
        const call = (async (method: string, payload: any) => {
          if (method === 'progress' && failWrite) throw new Error('offline')
          if (method === 'sessionBook' && gate) {
            return new Promise((resolve, reject) => { gate!.resolve = resolve; gate!.reject = reject })
          }
          return base(method, payload)
        }) as any
        const hook = () => useSidebarReader({
          call, t: text, sessionId: 's1',
          useTabInfo: () => ({ tab: { contentId: '', navigation: { revision } } }),
        })
        let view = await loadReader(hook, harness)
        assert.equal(view.screen.kind === 'book' && view.screen.content.chapterId, 'c1')

        view.markUserNavigation({ bookId: 'b1', chapterId: 'c2' })
        assert.equal(await view.selectChapter('b1', 'c2'), true)
        await settle(); view = harness.mount(hook)
        assert.equal(view.progressIntentRef.current.pending, true)

        gate = { resolve() {}, reject() {} }
        revision = 1
        harness.mount(hook)
        window.runTimers(); await settle()
        view = harness.mount(hook)
        assert.equal(view.progressIntentRef.current.pending, false, '写入成功或失败后 pending 已清除')
        if (rejectFollow) gate.reject(new Error('offline'))
        else gate.resolve({ bookId: 'b1', title: 'PDF 书', format: 'pdf', progress })
        for (let pass = 0; pass < 3; pass += 1) {
          await settle(); view = harness.mount(hook)
        }
        assert.equal(view.error, '', `${failWrite}/${rejectFollow}: 旧跟随不得覆盖导航`)
        assert.equal(view.screen.kind === 'book' && view.screen.content.chapterId, 'c2')
        assert.equal(view.visual?.kind === 'pdf' ? view.visual.page : -1, 30)
      } finally {
        harness.cleanup()
        window.restore()
      }
    }
  }
})

test('sidebar_cross_book_pending_error', async () => {
  for (const failAt of ['sessionBook', 'open'] as const) {
    rememberReaderScreen({ kind: 'library' })
    const window = installSidebarWindow()
    const harness = createHarness()
    try {
      const progress = { chapterId: 'c1', chapterFraction: 0, percent: 0 }
      const base = baseCall(() => progress)
      let sessionId = 's1'
      const call = (async (method: string, payload: any) => {
        if (method === 'sessionBook' && sessionId === 's2') {
          if (failAt === 'sessionBook') throw new Error('offline')
          return { bookId: 'b2', title: 'PDF 乙', format: 'pdf', progress }
        }
        if (method === 'open' && payload.bookId === 'b2' && failAt === 'open') throw new Error('offline')
        return base(method, payload)
      }) as any
      const hook = () => useSidebarReader({
        call, t: text, sessionId,
        useTabInfo: () => ({ tab: { contentId: '', navigation: { revision: 0 } } }),
      })
      let view = await loadReader(hook, harness)
      view.markUserNavigation({ bookId: 'b1', chapterId: 'c2' })
      assert.equal(view.progressIntentRef.current.pending, true)

      sessionId = 's2'
      harness.mount(hook); await settle(); view = harness.mount(hook)
      assert.equal(view.error, 'loadFailed：offline', `${failAt}: 旧书 pending 不得吞掉新书错误`)
      assert.equal(view.book?.bookId, 'b1', '新书加载失败不得先提交标题')
      assert.equal(view.screen.kind === 'book' && view.screen.detail.book.id, 'b1')
      assert.equal(view.progressIntentRef.current.pending, true)
    } finally {
      harness.cleanup()
      window.restore()
    }
  }
})

test('sidebar_follow_inflight_chapter', async t => {
  rememberReaderScreen({ kind: 'library' })
  const window = installSidebarWindow()
  const harness = createHarness()
  t.after(() => { harness.cleanup(); window.restore() })
  try {
    const progress = { chapterId: 'c1', chapterFraction: 0, percent: 0 }
    const base = baseCall(() => progress)
    let revision = 0
    let holdChapter = false
    let resolveChapter!: (value: any) => void
    const call = (async (method: string, payload: any) => {
      if (method === 'chapter' && holdChapter) return new Promise(resolve => { resolveChapter = resolve })
      return base(method, payload)
    }) as any
    const hook = () => useSidebarReader({
      call, t: text, sessionId: 's1',
      useTabInfo: () => ({ tab: { contentId: '', navigation: { revision } } }),
    })
    let view = await loadReader(hook, harness)
    assert.equal(view.screen.kind === 'book' && view.screen.content.chapterId, 'c1')

    view.markUserNavigation({ bookId: 'b1', chapterId: 'c2' })
    holdChapter = true
    const userSelect = view.selectChapter('b1', 'c2')
    holdChapter = false
    revision = 1
    harness.mount(hook); await settle(); view = harness.mount(hook)
    resolveChapter({ chapterId: 'c2', title: 'c2', blocks: [{ type: 'p', text: '正文' }] })
    assert.equal(await userSelect, true, 'follow 重跑不得作废在途用户章节请求')
    await settle(); view = harness.mount(hook)
    assert.equal(view.screen.kind === 'book' && view.screen.content.chapterId, 'c2')
    assert.equal(view.visual?.kind === 'pdf' ? view.visual.page : -1, 30)
    window.runTimers(); await settle(); view = harness.mount(hook)
    assert.equal(view.progressIntentRef.current.pending, false)
  } catch (error) {
    harness.cleanup()
    window.restore()
    throw error
  }
})
