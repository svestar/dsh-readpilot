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

/** 侧栏 PDF 跟随测试的窗口：可控的 400ms 定时器与基础浏览器全局。 */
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

test('sidebar_session_follow_ignores_stale_refresh_after_chapter_navigation', async t => {
  for (const afterWrite of [false, true]) {
    rememberReaderScreen({ kind: 'library' })
    const window = installSidebarWindow()
    const harness = createHarness()
    try {
      const progress = { chapterId: 'c1', chapterFraction: 0, percent: 0 }
      const base = baseCall(() => progress)
      let revision = 0
      let gate: Promise<void> | null = null
      let release!: () => void
      const call = (async (method: string, payload: any) => {
        if (method === 'sessionBook' && gate) await gate
        return base(method, payload)
      }) as any
      const hook = () => useSidebarReader({
        call, t: text, sessionId: 's1',
        useTabInfo: () => ({ tab: { contentId: '', navigation: { revision } } }),
      })
      let view = await loadReader(hook, harness)
      assert.equal(view.screen.kind === 'book' && view.screen.content.chapterId, 'c1')
      assert.equal(view.visual?.kind === 'pdf' ? view.visual.page : -1, 1)

      gate = new Promise<void>(resolve => { release = resolve })
      revision = 1
      view = harness.mount(hook)
      view.markUserNavigation({ bookId: 'b1', chapterId: 'c2' })
      assert.equal(await view.selectChapter('b1', 'c2'), true)
      await settle(); view = harness.mount(hook)
      assert.equal(view.screen.kind === 'book' && view.screen.content.chapterId, 'c2')
      assert.equal(view.visual?.kind === 'pdf' ? view.visual.page : -1, 30)

      if (afterWrite) {
        window.runTimers()
        await settle()
        view = harness.mount(hook)
        assert.equal(view.progressIntentRef.current.pending, false, '进度写入确认后可清待写意图')
      } else {
        assert.equal(view.progressIntentRef.current.pending, true)
      }
      release()
      for (let pass = 0; pass < 3; pass += 1) {
        await settle()
        view = harness.mount(hook)
      }
      assert.equal(view.screen.kind === 'book' && view.screen.content.chapterId, 'c2', `${afterWrite}: 旧刷新不得覆盖用户章节`)
      assert.equal(view.visual?.kind === 'pdf' ? view.visual.page : -1, 30, `${afterWrite}: 视觉页留在用户目标`)
      if (afterWrite) assert.equal(view.progressIntentRef.current.pending, false)
    } finally {
      harness.cleanup()
      window.restore()
    }
  }
})

test('sidebar_follow_stale_reject_keeps_navigation', async t => {
  rememberReaderScreen({ kind: 'library' })
  const window = installSidebarWindow()
  const harness = createHarness()
  try {
    const progress = { chapterId: 'c1', chapterFraction: 0, percent: 0 }
    const base = baseCall(() => progress)
    let revision = 0
    let rejectFollow: ((cause: Error) => void) | null = null
    const call = (async (method: string, payload: any) => {
      if (method === 'sessionBook' && rejectFollow) {
        return new Promise((_, reject) => { rejectFollow = reject })
      }
      return base(method, payload)
    }) as any
    const hook = () => useSidebarReader({
      call, t: text, sessionId: 's1',
      useTabInfo: () => ({ tab: { contentId: '', navigation: { revision } } }),
    })
    let view = await loadReader(hook, harness)
    assert.equal(view.screen.kind === 'book' && view.screen.content.chapterId, 'c1')

    rejectFollow = () => {}
    revision = 1
    harness.mount(hook)
    view = harness.mount(hook)
    view.markUserNavigation({ bookId: 'b1', chapterId: 'c2' })
    assert.equal(await view.selectChapter('b1', 'c2'), true)
    await settle(); view = harness.mount(hook)
    assert.equal(view.screen.kind === 'book' && view.screen.content.chapterId, 'c2')
    rejectFollow(new Error('offline'))
    await settle(); view = harness.mount(hook)
    assert.equal(view.error, '', '被取代的旧跟随失败不得覆盖已成功的导航')
    assert.equal(view.loading, false)
    assert.equal(view.screen.kind === 'book' && view.screen.content.chapterId, 'c2')
    assert.equal(view.visual?.kind === 'pdf' ? view.visual.page : -1, 30)
  } finally {
    harness.cleanup()
    window.restore()
  }
})

test('sidebar_session_follow_keeps_pdf_page_while_progress_write_is_in_flight', async t => {
  rememberReaderScreen({ kind: 'library' })
  const window = installSidebarWindow()
  const harness = createHarness()
  t.after(() => { harness.cleanup(); window.restore() })
  try {
    const progress = { chapterId: 'c1', chapterFraction: 0, percent: 0 }
    const base = baseCall(() => progress)
    let revision = 0
    let started = false
    let rejectNext = false
    let finish!: (value: any) => void
    const call = (async (method: string, payload: any) => {
      if (method === 'progress') {
        started = true
        if (rejectNext) return Promise.reject(new Error('offline'))
        return new Promise(resolve => { finish = resolve })
      }
      return base(method, payload)
    }) as any
    const hook = () => useSidebarReader({
      call, t: text, sessionId: 's1',
      useTabInfo: () => ({ tab: { contentId: '', navigation: { revision } } }),
    })
    let view = await loadReader(hook, harness)
    view.goPdfPage(30)
    view = harness.mount(hook)
    await settle(); view = harness.mount(hook)
    assert.equal(view.screen.kind === 'book' && view.screen.content.chapterId, 'c2')
    assert.equal(view.visual?.kind === 'pdf' ? view.visual.page : -1, 30)
    assert.equal(view.progressIntentRef.current.target?.page, 30)
    window.runTimers()
    assert.equal(started, true)
    assert.equal(view.progressIntentRef.current.pending, true, '进度 RPC 在途时保留待写意图')

    revision = 1
    harness.mount(hook); await settle(); view = harness.mount(hook)
    assert.equal(view.screen.kind === 'book' && view.screen.content.chapterId, 'c2', '在途写入期间旧会话刷新不得覆盖用户页')
    assert.equal(view.visual?.kind === 'pdf' ? view.visual.page : -1, 30)
    assert.equal(view.progressIntentRef.current.pending, true)

    finish({ ok: true })
    await settle()
    view = harness.mount(hook)
    assert.equal(view.progressIntentRef.current.pending, false, 'RPC 确认成功后才清待写意图')
    assert.equal(view.screen.kind === 'book' && view.screen.content.chapterId, 'c2')
    assert.equal(view.visual?.kind === 'pdf' ? view.visual.page : -1, 30)

    rejectNext = true
    view.goPdfPage(40)
    view = harness.mount(hook); await settle(); view = harness.mount(hook)
    window.runTimers(); await settle(); view = harness.mount(hook)
    assert.equal(view.visual?.kind === 'pdf' ? view.visual.page : -1, 40)
    assert.equal(view.progressIntentRef.current.pending, false, '写入失败释放待写意图')

    rejectNext = false
    progress.chapterId = 'c2'
    progress.chapterFraction = 0.5
    progress.percent = 29
    revision = 2
    harness.mount(hook)
    for (let pass = 0; pass < 3; pass += 1) {
      await settle()
      view = harness.mount(hook)
    }
    assert.equal(view.screen.kind === 'book' && view.screen.content.chapterId, 'c2', '写入失败后同书跟随不被永久阻挡')
    assert.equal(view.visual?.kind === 'pdf' ? view.visual.page : -1, 30)
    assert.equal(view.progressIntentRef.current.pending, false)
  } catch (error) {
    harness.cleanup()
    window.restore()
    throw error
  }
})

test('sidebar_failed_jump_allows_follow', async t => {
  rememberReaderScreen({ kind: 'library' })
  const window = installSidebarWindow()
  const harness = createHarness()
  t.after(() => { harness.cleanup(); window.restore() })
  try {
    const progress = { chapterId: 'c1', chapterFraction: 0, percent: 0 }
    const base = baseCall(() => progress)
    let failChapter = false
    const call = (async (method: string, payload: any) => {
      if (method === 'chapter' && failChapter) throw new Error('offline')
      return base(method, payload)
    }) as any
    let revision = 0
    const hook = () => useSidebarReader({
      call, t: text, sessionId: 's1',
      useTabInfo: () => ({ tab: { contentId: '', navigation: { revision } } }),
    })
    let view = await loadReader(hook, harness)
    assert.equal(view.screen.kind === 'book' && view.screen.content.chapterId, 'c1')

    failChapter = true
    view.markUserNavigation({ bookId: 'b1', chapterId: 'c2' })
    assert.equal(await view.selectChapter('b1', 'c2'), false)
    assert.equal(view.progressIntentRef.current.pending, false, '章节导航失败释放待写意图')
    failChapter = false
    progress.chapterId = 'c2'
    progress.chapterFraction = 0.5
    progress.percent = 29
    revision = 1
    harness.mount(hook)
    for (let pass = 0; pass < 3; pass += 1) {
      await settle()
      view = harness.mount(hook)
    }
    assert.equal(view.error, '')
    assert.equal(view.screen.kind === 'book' && view.screen.content.chapterId, 'c2', '章节导航失败后同书跟随不被永久阻挡')
    assert.equal(view.visual?.kind === 'pdf' ? view.visual.page : -1, 30)
  } catch (error) {
    harness.cleanup()
    window.restore()
    throw error
  }
})

test('sidebar_session_follow_pdf_moves_visual_to_new_book_progress', async t => {
  rememberReaderScreen({ kind: 'library' })
  const window = installSidebarWindow()
  const harness = createHarness()
  t.after(() => { harness.cleanup(); window.restore() })
  const first = { chapterId: 'c1', chapterFraction: 0, percent: 0 }
  const second = { chapterId: 'c2', chapterFraction: 0.5, percent: 29 }
  const base = baseCall(() => first)
  const secondDetail = {
    ...detail(second),
    book: { id: 'b2', title: 'PDF 乙', format: 'pdf', mtimeMs: 1, contentKey: 'k2' },
  }
  let sessionId = 's1'
  const call = (async (method: string, payload: any) => {
    if (method === 'sessionBook') return sessionId === 's1'
      ? { bookId: 'b1', title: 'PDF 书', format: 'pdf', progress: first }
      : { bookId: 'b2', title: 'PDF 乙', format: 'pdf', progress: second }
    if (method === 'open' && payload.bookId === 'b2') return secondDetail
    if (method === 'readingProgress') return payload.bookId === 'b2' ? second : first
    return base(method, payload)
  }) as any
  const hook = () => useSidebarReader({
    call, t: text, sessionId,
    useTabInfo: () => ({ tab: { contentId: '', navigation: { revision: 0 } } }),
  })
  let view = await loadReader(hook, harness)
  assert.equal(view.screen.kind === 'book' && view.screen.detail.book.id, 'b1')
  assert.equal(view.visual?.kind === 'pdf' ? view.visual.page : -1, 1)

  sessionId = 's2'
  harness.mount(hook)
  for (let pass = 0; pass < 3; pass += 1) {
    await settle()
    view = harness.mount(hook)
  }
  assert.equal(view.screen.kind === 'book' && view.screen.detail.book.id, 'b2')
  assert.equal(view.screen.kind === 'book' && view.screen.content.chapterId, 'c2')
  assert.equal(view.visual?.kind === 'pdf' ? view.visual.page : -1, 30, '跨书跟随按新书进度定位')
})
