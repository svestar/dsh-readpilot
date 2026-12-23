import test from 'node:test'
import assert from 'node:assert/strict'
import { PROGRESS_SYNC_EVENT, readProgressSync } from '../src/client/modules/reader/progress-sync.ts'
import { useReaderPreferences } from '../src/client/modules/reader/use-reader-preferences.ts'
import { useReaderSync } from '../src/client/modules/reader/use-reader-sync.ts'
import { useReaderView } from '../src/client/modules/reader/use-reader-view.ts'
import { createHarness, installGlobals, settle } from './support/hook-harness.ts'

test('progress_sync_reads_only_well_formed_sidebar_events', () => {
  const event = new CustomEvent(PROGRESS_SYNC_EVENT, {
    detail: { bookId: 'b1', chapterId: 'c1', chapterFraction: 0.4, origin: 'sidebar' },
  })
  assert.deepEqual(readProgressSync(event), {
    bookId: 'b1',
    chapterId: 'c1',
    chapterFraction: 0.4,
    origin: 'sidebar',
  })
  const invalid = new CustomEvent(PROGRESS_SYNC_EVENT, {
    detail: { bookId: 'b1', chapterId: 'c1', chapterFraction: Number.NaN, origin: 'sidebar' },
  })
  assert.equal(readProgressSync(invalid), null)
  const missing = new CustomEvent(PROGRESS_SYNC_EVENT, { detail: { origin: 'sidebar' } })
  assert.equal(readProgressSync(missing), null)
})

/** 锁定在回退章的主阅读器与跨面板进度同步组合，宿主/侧栏给出同章合法进度。 */
function lockedReaderModel(activePanelId: string | null) {
  const harness = createHarness()
  const globals = installGlobals()
  const listeners = new Map<string, Set<(event: any) => void>>()
  const win = (globalThis as any).window
  win.addEventListener = (type: string, fn: (event: any) => void) => {
    if (!listeners.has(type)) listeners.set(type, new Set())
    listeners.get(type)!.add(fn)
  }
  win.removeEventListener = (type: string, fn: (event: any) => void) => { listeners.get(type)?.delete(fn) }
  let screen: any = {
    kind: 'book',
    detail: {
      book: { id: 'b1', title: 'b1', format: 'txt', mtimeMs: 1, contentKey: 'k' }, supported: true,
      toc: [{ id: 'c001', title: 'c001', chars: 1 }, { id: 'c002', title: 'c002', chars: 1 }],
      progress: { chapterId: 'c999', chapterTitle: '旧章', chapterFraction: 0.6, chapterUnresolved: true },
    },
    content: { chapterId: 'c001', title: 'c001', blocks: [{ type: 'p', text: '正文' }], locator: 'b1:c001:0' },
  }
  const calls: string[] = []
  const call = (async (method: string, payload: any) => {
    calls.push(method)
    if (method === 'state') return { progress: { b1: { chapterId: 'c001', chapterFraction: 0.4 } } }
    if (method === 'chapter') return { chapterId: payload.chapterId, title: payload.chapterId, blocks: [], locator: `b1:${payload.chapterId}:0` }
    return {}
  }) as any
  const useModel = () => {
    const prefs = useReaderPreferences({ screen, t: (key: string) => key })
    const view = useReaderView({
      call, t: (key: string) => key, runtime: {}, screen,
      setScreen: (next: any) => { screen = typeof next === 'function' ? next(screen) : next },
      setBusy: () => {}, setError: () => {}, refresh: async () => {}, prefs, selection: null,
      setSelection: () => {}, setChatOpen: () => {}, setChatError: () => {}, activeSessionId: null,
    } as any)
    useReaderSync({
      runtime: { layout: { panelInfo: { subscribe: () => () => {}, getSnapshot: () => ({ activePanelId }) } } },
      call, screen, selectChapter: view.selectChapter, setReadingAnchor: view.setReadingAnchor,
      anchorTokenRef: view.anchorTokenRef, navigationTokenRef: view.navigationTokenRef, progressSkipRef: view.progressSkipRef,
      acceptHostProgress: view.acceptHostProgress,
    } as any)
    return { prefs, view }
  }
  return {
    harness, globals, calls, useModel,
    emit() {
      for (const fn of [...(listeners.get(PROGRESS_SYNC_EVENT) ?? [])]) {
        fn({ detail: { bookId: 'b1', chapterId: 'c001', chapterFraction: 0.5, origin: 'sidebar' } })
      }
    },
    screen: () => screen,
  }
}

/** BUG-369：激活刷新读到同章合法宿主进度时，清除未对应锁、警告与本地旧标记。 */
test('host_progress_unlocks', async t => {
  const ctx = lockedReaderModel('dsh-readpilot')
  t.after(() => { ctx.harness.cleanup(); ctx.globals.restore() })
  let model = ctx.harness.mount(ctx.useModel)
  await settle()
  model = ctx.harness.mount(ctx.useModel)
  assert.ok(ctx.calls.includes('state'), '激活刷新读取宿主进度')
  assert.equal(model.prefs.progressWarning, '', '同章合法宿主进度清除未对应提示')
  assert.equal(model.view.progressSkipRef.current, false, '解除进度锁并消费跳过标记')
  assert.equal(model.view.readingAnchor?.chapterId, 'c001')
  assert.ok(Math.abs((model.view.readingAnchor?.fraction ?? 0) - 0.4) < 1e-6)
  assert.equal(ctx.calls.includes('chapter'), false, '同章合法进度不调用 selectChapter')
  assert.notEqual((ctx.screen().detail.progress as any)?.chapterUnresolved, true, '本地 detail 清掉旧未对应标记')
})

/** BUG-369：侧栏同步同章合法进度时，同样清除未对应锁、警告与本地旧标记。 */
test('sidebar_progress_unlocks', async t => {
  const ctx = lockedReaderModel(null)
  t.after(() => { ctx.harness.cleanup(); ctx.globals.restore() })
  let model = ctx.harness.mount(ctx.useModel)
  ctx.emit()
  await settle()
  model = ctx.harness.mount(ctx.useModel)
  assert.equal(model.prefs.progressWarning, '', '侧栏同章合法进度清除未对应提示')
  assert.equal(model.view.progressSkipRef.current, false, '解除进度锁并消费跳过标记')
  assert.equal(model.view.readingAnchor?.chapterId, 'c001')
  assert.ok(Math.abs((model.view.readingAnchor?.fraction ?? 0) - 0.5) < 1e-6)
  assert.equal(ctx.calls.includes('chapter'), false, '同章合法进度不调用 selectChapter')
  assert.notEqual((ctx.screen().detail.progress as any)?.chapterUnresolved, true, '本地 detail 清掉旧未对应标记')
})

/** 稳定回调（等价生产 React 的稳定 setter/useCallback）下的阅读器 + 同步组合。 */
function stableReaderModel(options: {
  initialScreen: any
  activePanelId: () => string | null
  call: (method: string, payload: any) => Promise<any>
  contentNode?: any
}) {
  let screen = options.initialScreen
  const tFn = (key: string) => key
  const setScreen = (next: any) => { screen = typeof next === 'function' ? next(screen) : next }
  const noop = () => {}
  const asyncNoop = async () => {}
  const setters = { setBusy: noop, setError: noop, setSelection: noop, setChatOpen: noop, setChatError: noop, refresh: asyncNoop }
  const useModel = () => {
    const prefs = useReaderPreferences({ screen, t: tFn })
    const view = useReaderView({
      call: options.call, t: tFn, runtime: {}, screen, setScreen, ...setters,
      prefs, selection: null, activeSessionId: null,
    } as any); if (options.contentNode) view.contentRef.current = options.contentNode
    useReaderSync({
      runtime: { layout: { panelInfo: { subscribe: () => () => {}, getSnapshot: () => ({ activePanelId: options.activePanelId() }) } } },
      call: options.call, screen, selectChapter: view.selectChapter, setReadingAnchor: view.setReadingAnchor,
      anchorTokenRef: view.anchorTokenRef, progressSkipRef: view.progressSkipRef,
      navigationTokenRef: (view as any).navigationTokenRef, acceptHostProgress: view.acceptHostProgress,
    } as any)
    return { prefs, view }
  }
  return { useModel, screen: () => screen }
}

function stableSync(t: any) {
  const harness = createHarness({ stableSetters: true }), globals = installGlobals()
  t.after(() => { harness.cleanup(); globals.restore() })
  return { harness, globals }
}

/** BUG-372：书库挂载后打开书，再由未激活切到激活，仍按当前书请求并还原宿主进度。 */
test('activation_refresh_after_opening_book_uses_current_screen', async t => {
  const { harness } = stableSync(t)
  let activePanelId: string | null = null
  const calls: string[] = []
  const call = (async (method: string, payload: any) => {
    calls.push(method)
    if (method === 'state') return { progress: { b1: { chapterId: 'c001', chapterFraction: 0.4 } } }
    if (method === 'open') return {
      book: { id: 'b1', title: 'b1', format: 'txt', mtimeMs: 1, contentKey: 'k' }, supported: true,
      toc: [{ id: 'c001', title: 'c001', chars: 1 }, { id: 'c002', title: 'c002', chars: 1 }], progress: { chapterId: 'c001', chapterFraction: 0.2 },
    }
    if (method === 'chapter') return { chapterId: payload.chapterId, title: payload.chapterId, blocks: [{ type: 'p', text: '正文' }], locator: `b1:${payload.chapterId}:0` }
    return {}
  }) as any
  const model = stableReaderModel({ initialScreen: { kind: 'library' }, activePanelId: () => activePanelId, call })
  let mounted = harness.mount(model.useModel)
  await mounted.view.openBook({ id: 'b1', title: 'b1', format: 'txt' } as any)
  mounted = harness.mount(model.useModel)
  await settle()
  assert.equal(model.screen().kind, 'book')
  assert.equal(calls.includes('state'), false, '未激活不请求 state')
  activePanelId = 'dsh-readpilot'
  harness.mount(model.useModel)
  await settle()
  mounted = harness.mount(model.useModel)
  assert.ok(calls.includes('state'), '激活后按当前书请求宿主进度')
  assert.equal(mounted.view.readingAnchor?.chapterId, 'c001')
  assert.ok(Math.abs((mounted.view.readingAnchor?.fraction ?? 0) - 0.4) < 1e-6, '套用宿主进度')
})

/** BUG-373：state 请求在途时用户同书换章，迟到的旧章响应不得把用户拉回。 */
test('late_state_does_not_revert_same_book_navigation', async t => {
  const { harness } = stableSync(t)
  let releaseState!: (value: any) => void
  const chapterRequests: string[] = []
  const call = (async (method: string, payload: any) => {
    if (method === 'state') return new Promise(resolve => { releaseState = resolve })
    if (method === 'chapter') {
      chapterRequests.push(payload.chapterId)
      return { chapterId: payload.chapterId, title: payload.chapterId, blocks: [{ type: 'p', text: payload.chapterId }], locator: `b1:${payload.chapterId}:0` }
    } return {}
  }) as any
  const model = stableReaderModel({
    initialScreen: {
      kind: 'book',
      detail: {
        book: { id: 'b1', title: 'b1', format: 'txt', mtimeMs: 1, contentKey: 'k' }, supported: true,
        toc: [{ id: 'c001', title: 'c001', chars: 1 }, { id: 'c002', title: 'c002', chars: 1 }], progress: null,
      },
      content: { chapterId: 'c001', title: 'c001', blocks: [{ type: 'p', text: '一' }], locator: 'b1:c001:0' },
    }, activePanelId: () => 'dsh-readpilot', call,
  })
  let mounted = harness.mount(model.useModel)
  await settle()
  assert.equal(typeof releaseState, 'function', '激活后发起 state 请求')
  mounted.view.goChapter(1)
  await settle()
  mounted = harness.mount(model.useModel)
  assert.deepEqual(chapterRequests, ['c002'], '用户已切到下一章')
  assert.equal(model.screen().content.chapterId, 'c002')
  releaseState({ progress: { b1: { chapterId: 'c001', chapterFraction: 0.2 } } })
  await settle()
  mounted = harness.mount(model.useModel)
  assert.equal(model.screen().content.chapterId, 'c002', '迟到 state 不把用户拉回旧章')
  assert.deepEqual(chapterRequests, ['c002'], '迟到响应不重新请求旧章')
  assert.notEqual(mounted.view.readingAnchor?.chapterId, 'c001', '不套用旧章锚点')
  assert.equal(mounted.view.progressSkipRef.current, false, '不恢复跳过标记抑制用户位置写回')
})

/** BUG-374：同章翻页不改变 screen，迟到 state 仍不得把 PDF 页拉回旧位置。 */
test('late_state_keeps_same_chapter_pdf_page', async t => {
  const { harness } = stableSync(t)
  let releaseState!: (value: any) => void
  const call = (async (method: string) => method === 'state' ? new Promise(resolve => { releaseState = resolve }) : {}) as any
  const model = stableReaderModel({
    initialScreen: {
      kind: 'book', detail: {
        book: { id: 'b1', title: 'b1', format: 'pdf', mtimeMs: 1, contentKey: 'k' }, supported: true,
        toc: [{ id: 'c001', title: 'c001', chars: 1, page: 1 }, { id: 'c002', title: 'c002', chars: 1, page: 6 }], pageCount: 10, progress: { chapterId: 'c001', chapterFraction: 0.1 },
      }, content: { chapterId: 'c001', title: 'c001', blocks: [], locator: 'b1:c001:0' },
    }, activePanelId: () => 'dsh-readpilot', call,
  })
  let mounted = harness.mount(model.useModel)
  await settle()
  assert.equal(typeof releaseState, 'function', '激活后发起 state 请求')
  mounted = harness.mount(model.useModel)
  mounted.view.goPdfPage(2)
  mounted = harness.mount(model.useModel)
  assert.equal(mounted.view.visual?.kind, 'pdf')
  assert.equal(mounted.view.visual.page, 2, '用户同章翻到第 2 页')
  releaseState({ progress: { b1: { chapterId: 'c001', chapterFraction: 0.5, percent: 50 } } })
  await settle()
  mounted = harness.mount(model.useModel)
  assert.equal(mounted.view.visual?.kind, 'pdf')
  assert.equal(mounted.view.visual.page, 2, '迟到 state 不把同章 PDF 页拉回')
  assert.equal(mounted.view.readingAnchor, null, '迟到 state 不覆盖同章锚点')
})

/** BUG-375：await selectChapter 期间用户新导航，旧切章失败后不得恢复旧 PDF 页或拉回旧章。 */
test('late_switch_failure_keeps_user_position', async t => {
  const { harness } = stableSync(t)
  let releaseState!: (value: any) => void
  let releaseRestoreChapter!: (value: any) => void
  let restoreChapterServed = false
  const chapterRequests: string[] = []
  const chapterOf = (id: string) => ({
    chapterId: id, title: id, blocks: [{ type: 'p', text: id }], locator: `b1:${id}:0`,
  })
  const call = (async (method: string, payload: any) => {
    if (method === 'state') return new Promise(resolve => { releaseState = resolve })
    if (method === 'chapter') {
      chapterRequests.push(payload.chapterId)
      if (payload.chapterId === 'c002' && !restoreChapterServed) {
        restoreChapterServed = true
        return new Promise(resolve => { releaseRestoreChapter = resolve })
      }
      return chapterOf(payload.chapterId)
    } return {}
  }) as any
  const model = stableReaderModel({
    initialScreen: {
      kind: 'book', detail: {
        book: { id: 'b1', title: 'b1', format: 'pdf', mtimeMs: 1, contentKey: 'k' }, supported: true,
        toc: [{ id: 'c001', title: 'c001', chars: 1, page: 1 }, { id: 'c002', title: 'c002', chars: 1, page: 4 }, { id: 'c003', title: 'c003', chars: 1, page: 8 }], pageCount: 10, progress: null,
      }, content: { chapterId: 'c001', title: 'c001', blocks: [], locator: 'b1:c001:0' },
    }, activePanelId: () => 'dsh-readpilot', call,
  })
  let mounted = harness.mount(model.useModel)
  await settle()
  releaseState({ progress: { b1: { chapterId: 'c002', chapterFraction: 0.4, percent: 30 } } })
  await settle()
  assert.deepEqual(chapterRequests, ['c002'], '激活刷新开始切到宿主进度章节')
  assert.equal(typeof releaseRestoreChapter, 'function')
  await mounted.view.selectChapter('b1', 'c003')
  mounted = harness.mount(model.useModel)
  await settle()
  assert.equal(model.screen().content.chapterId, 'c003', '用户已先切到 c003')
  mounted = harness.mount(model.useModel)
  assert.equal(mounted.view.visual?.kind, 'pdf')
  assert.equal(mounted.view.visual.page, 8, '用户位于 c003 的 PDF 页')
  releaseRestoreChapter(chapterOf('c002'))
  await settle()
  mounted = harness.mount(model.useModel)
  await settle()
  mounted = harness.mount(model.useModel)
  assert.equal(model.screen().content.chapterId, 'c003', '旧切章失败后不把用户拉回 c002')
  assert.deepEqual(chapterRequests, ['c002', 'c003'], '不因旧页码恢复重新请求 c002')
  assert.equal(mounted.view.visual?.kind, 'pdf')
  assert.equal(mounted.view.visual.page, 8, '不恢复旧 PDF 页')
  assert.notEqual(mounted.view.readingAnchor?.chapterId, 'c002', '不套用旧章节锚点')
  assert.equal(mounted.view.progressSkipRef.current, false, '不保留跳过标记')
})

/** BUG-374：同章滚动不改变 screen，迟到 state 仍不得覆盖用户滚动后的锚点。 */
test('late_state_keeps_scroll_anchor', async t => {
  const { harness } = stableSync(t)
  let releaseState!: (value: any) => void
  const call = (async (method: string) => method === 'state' ? new Promise(resolve => { releaseState = resolve }) : {}) as any
  const listeners: Array<() => void> = []
  const node: any = {
    scrollTop: 0, scrollHeight: 1400, clientHeight: 400, clientWidth: 800, getBoundingClientRect: () => ({ top: 0, bottom: 0, left: 0, right: 0 }), querySelectorAll: () => [],
    addEventListener(type: string, fn: () => void) { if (type === 'scroll') listeners.push(fn) }, removeEventListener() {},
  }
  const model = stableReaderModel({
    initialScreen: {
      kind: 'book', detail: {
        book: { id: 'b1', title: 'b1', format: 'txt', mtimeMs: 1, contentKey: 'k' }, supported: true,
        toc: [{ id: 'c001', title: 'c001', chars: 1 }, { id: 'c002', title: 'c002', chars: 1 }], progress: null,
      }, content: { chapterId: 'c001', title: 'c001', blocks: [{ type: 'p', text: '一二三四' }], locator: 'b1:c001:0' },
    }, activePanelId: () => 'dsh-readpilot', call, contentNode: node,
  })
  let mounted = harness.mount(model.useModel)
  await settle()
  assert.equal(typeof releaseState, 'function', '激活后发起 state 请求')
  mounted.view.changeFlow('scroll')
  mounted = harness.mount(model.useModel)
  await settle()
  mounted = harness.mount(model.useModel)
  assert.ok(listeners.length > 0, '滚动模式挂载滚动监听')
  node.scrollTop = 500
  for (const listener of listeners) listener()
  releaseState({ progress: { b1: { chapterId: 'c001', chapterFraction: 0.5 } } })
  await settle()
  mounted = harness.mount(model.useModel)
  assert.ok((mounted.view.readingAnchor?.fraction ?? 0) < 0.1, '滚动后迟到 state 不套用旧锚点')
})
/** BUG-371：旧书 b1 的迟到 state 响应不得清掉已切到 b2 的未对应锁、警告与旧标记。 */
test('late_state_keeps_lock', async t => {
  const harness = createHarness()
  const globals = installGlobals()
  t.after(() => { harness.cleanup(); globals.restore() })
  let activePanelId: string | null = null
  let screen: any = {
    kind: 'book',
    detail: {
      book: { id: 'b1', title: 'b1', format: 'txt', mtimeMs: 1, contentKey: 'k' }, supported: true,
      toc: [{ id: 'c001', title: 'c001', chars: 1 }, { id: 'c002', title: 'c002', chars: 1 }], progress: null,
    },
    content: { chapterId: 'c001', title: 'c001', blocks: [{ type: 'p', text: 'b1' }], locator: 'b1:c001:0' },
  }
  let releaseState!: (value: any) => void
  let stateRequested = false
  const call = (async (method: string, payload: any) => {
    if (method === 'state') {
      stateRequested = true
      return new Promise(resolve => { releaseState = resolve })
    }
    if (method === 'open') {
      return {
        book: { id: payload.bookId, title: payload.bookId, format: 'txt', mtimeMs: 1, contentKey: 'k' }, supported: true,
        toc: [{ id: 'c001', title: 'c001', chars: 1 }, { id: 'c002', title: 'c002', chars: 1 }],
        progress: { chapterId: 'c999', chapterTitle: '旧章', chapterFraction: 0.6, chapterUnresolved: true },
      }
    }
    if (method === 'chapter') {
      return { chapterId: payload.chapterId, title: payload.chapterId, blocks: [{ type: 'p', text: 'b2' }], locator: `${payload.bookId}:${payload.chapterId}:0` }
    }
    return {}
  }) as any
  const useModel = () => {
    const prefs = useReaderPreferences({ screen, t: (key: string) => key })
    const view = useReaderView({
      call, t: (key: string) => key, runtime: {}, screen,
      setScreen: (next: any) => { screen = typeof next === 'function' ? next(screen) : next },
      setBusy: () => {}, setError: () => {}, refresh: async () => {}, prefs, selection: null,
      setSelection: () => {}, setChatOpen: () => {}, setChatError: () => {}, activeSessionId: null,
    } as any)
    useReaderSync({
      runtime: { layout: { panelInfo: { subscribe: () => () => {}, getSnapshot: () => ({ activePanelId }) } } },
      call, screen, selectChapter: view.selectChapter, setReadingAnchor: view.setReadingAnchor,
      anchorTokenRef: view.anchorTokenRef, navigationTokenRef: view.navigationTokenRef, progressSkipRef: view.progressSkipRef,
      acceptHostProgress: view.acceptHostProgress,
    } as any)
    return { prefs, view }
  }
  let model = harness.mount(useModel)
  activePanelId = 'dsh-readpilot'
  model = harness.mount(useModel)
  assert.equal(stateRequested, true, 'b1 激活发起 state 请求')
  await model.view.openBook({ id: 'b2', title: 'b2', format: 'txt' } as any)
  model = harness.mount(useModel)
  assert.equal(screen.detail.book.id, 'b2')
  assert.equal(model.prefs.progressWarning, 'progressChapterMissing', 'b2 恢复未对应提示')
  releaseState({ progress: { b1: { chapterId: 'c001', chapterFraction: 0.4 } } })
  await settle()
  model = harness.mount(useModel)
  assert.equal(screen.detail.book.id, 'b2', '仍停在 b2')
  assert.equal(model.prefs.progressWarning, 'progressChapterMissing', 'b1 迟到响应不清 b2 未对应警告')
  assert.equal(model.view.progressSkipRef.current, true, 'b2 保持进度锁')
  assert.equal((screen.detail.progress as any)?.chapterUnresolved, true, 'b2 detail 保留未对应进度')
})
