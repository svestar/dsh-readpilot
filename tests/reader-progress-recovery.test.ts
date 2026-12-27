import test from 'node:test'
import assert from 'node:assert/strict'
import { READER_PALETTES } from '../src/client/lib/preferences.ts'
import { useReadingProgress } from '../src/client/modules/reader/use-reading-progress.ts'
import { useReaderPreferences } from '../src/client/modules/reader/use-reader-preferences.ts'
import { useReaderView } from '../src/client/modules/reader/use-reader-view.ts'
import { useReaderSync } from '../src/client/modules/reader/use-reader-sync.ts'
import { visualForChapter } from '../src/client/modules/reader/screen.ts'
import { useSidebarResource } from '../src/client/modules/sidebar/use-sidebar-resource.ts'
import { createHarness, settle } from './support/hook-harness.ts'

function installTimers() {
  const timers = new Map<number, () => void>()
  let id = 0
  const keys = ['window', 'document', 'requestAnimationFrame', 'cancelAnimationFrame']
  const previous = new Map(keys.map(key => [key, (globalThis as any)[key]]))
  ;(globalThis as any).window = {
    localStorage: { getItem: () => null, setItem() {} }, matchMedia: () => ({ matches: false }), innerWidth: 1400,
    addEventListener() {}, removeEventListener() {},
    getComputedStyle: () => ({ width: '800px', paddingLeft: '0', paddingRight: '0', paddingTop: '0', paddingBottom: '0' }),
    setTimeout: (fn: () => void) => { timers.set(++id, fn); return id },
    clearTimeout: (timer: number) => { timers.delete(timer) },
  }
  ;(globalThis as any).document = { addEventListener() {}, removeEventListener() {} }
  ;(globalThis as any).requestAnimationFrame = (fn: () => void) => { fn(); return 0 }
  ;(globalThis as any).cancelAnimationFrame = () => {}
  return {
    runTimers() { for (const run of [...timers.values()]) run(); timers.clear() },
    restore() {
      for (const [key, value] of previous) {
        if (value === undefined) delete (globalThis as any)[key]
        else (globalThis as any)[key] = value
      }
    },
  }
}

function detailOf(bookId: string, chapterIds: string[], progress: any = null) {
  return {
    book: { id: bookId, title: bookId, format: 'txt', mtimeMs: 1, contentKey: 'k' },
    supported: true,
    toc: chapterIds.map(id => ({ id, title: `${id}-title`, chars: 1 })),
    progress,
  }
}

function chapterOf(bookId: string, chapterId: string) {
  return {
    chapterId, title: `${chapterId}-title`,
    blocks: [{ type: 'p', text: `正文 ${bookId}/${chapterId}` }],
    locator: `${bookId}:${chapterId}:0`,
  }
}

function fakePrefs(warningCalls: string[]) {
  return {
    readingMode: 'scroll', reflowBooks: {}, setReadingMode: () => {}, reflowMode: false, reflowModeRef: { current: false },
    setBookReflow: () => {}, pageLayout: 'single', setPageLayout: () => {}, fontSize: 17, setFontSize: () => {},
    palette: READER_PALETTES.light, isTextFormat: true, textLayout: 'single', effectiveMode: 'scroll', format: 'txt',
    supportedFormat: 'txt', progressWarning: '', setProgressWarning: (value: string) => { warningCalls.push(value) },
  } as any
}

function readerProps(screen: any, setScreen: (next: any) => void, prefs: any, call: any) {
  return {
    call, t: (key: string) => key, runtime: {}, screen, setScreen,
    setBusy: () => {}, setError: () => {}, refresh: async () => {}, prefs, selection: null,
    setSelection: () => {}, setChatOpen: () => {}, setChatError: () => {}, activeSessionId: null,
  } as any
}

/** BUG-357/359：标记未对应的进度即使 id 在目录中也回退提示；关闭提示保留跳过，设置变化才解锁。 */
test('unresolved_flag_warns_and_settings_change_unlocks_progress', async t => {
  const harness = createHarness()
  const globals = installTimers()
  t.after(() => { harness.cleanup(); globals.restore() })
  let screen: any = { kind: 'library' }
  const warnings: string[] = []
  const writes: any[] = []
  const pending = { chapterId: 'c002', chapterTitle: 'c002-title', chapterFraction: 0.6, chapterUnresolved: true }
  const call = (async (method: string, payload: any) => {
    if (method === 'open') return detailOf('b1', ['c001', 'c002'], pending)
    if (method === 'chapter') return chapterOf(payload.bookId, payload.chapterId)
    if (method === 'progress') { writes.push(payload); return {} }
    return {}
  }) as any
  const prefs = fakePrefs(warnings)
  const useView = () => useReaderView(readerProps(screen, next => {
    screen = typeof next === 'function' ? next(screen) : next
  }, prefs, call))
  let view = harness.mount(useView)
  await view.openBook({ id: 'b1', title: '书一', format: 'txt' } as any)
  view = harness.mount(useView)
  assert.equal(screen.content.chapterId, 'c001', '标记未对应时不被同 id 新章节认领')
  assert.equal(view.readingAnchor, null, '不套用旧章内比例')
  assert.equal(warnings[warnings.length - 1], 'progressChapterMissing', '提示进度无法还原')
  assert.equal(view.progressSkipRef.current, true, '未阅读前跳过自动保存')
  view.dismissProgressWarning()
  assert.equal(warnings[warnings.length - 1], '', '关闭提示清除警告')
  assert.equal(view.progressSkipRef.current, true, '关闭提示本身不立即覆盖旧进度')

  view = harness.mount(useView)
  await view.openBook({ id: 'b1', title: '书一', format: 'txt' } as any)
  view = harness.mount(useView)
  view.changeFontSize(21)
  view = harness.mount(useView)
  assert.equal(warnings[warnings.length - 1], '', '设置变化解锁并清除提示')
  assert.equal(view.progressSkipRef.current, false, '设置变化后允许保存新进度')
  globals.runTimers()
  assert.equal(writes.some(entry => entry.chapterId === 'c001'), true, '解锁后保存回退章进度')
})

/** BUG-362：EPUB 单页章测量完成导致的 fraction 0→1 不是用户阅读，不得解锁或写进度。 */
test('epub_measurement_does_not_unlock_locked_progress', t => {
  const harness = createHarness()
  const globals = installTimers()
  t.after(() => { harness.cleanup(); globals.restore() })
  const calls: Array<{ method: string; payload: any }> = []
  const unlocked: number[] = []
  const locked = { current: true }
  const screen = {
    kind: 'book' as const,
    detail: detailOf('b1', ['c001', 'c002']),
    content: chapterOf('b1', 'c001'),
  }
  const options = {
    call: (async (method: string, payload: any) => { calls.push({ method, payload }); return {} }) as any,
    screen, activeChapterId: 'c001', chapterIndex: 0, chapterTotal: 2, effectiveMode: 'paged',
    format: 'epub', reflowMode: false,
    textPager: { layoutReady: true, pageStart: 1, pageEnd: 1, pageTotal: 1, chapterFraction: 0 },
    visual: { kind: 'epub', href: 'ch1.xhtml' }, pdfPageCount: 0,
    epubPage: 0, epubPageCount: 1, epubMeasured: false, epubScrollFraction: 0, selection: null,
    activeSessionId: null, contentRef: { current: null }, progressSkipRef: { current: false },
    progressLocked: locked, onProgressUnlock: () => { unlocked.push(1); locked.current = false },
    progressPaused: true,
  } as any
  const useProgress = () => useReadingProgress(options)
  harness.mount(useProgress)
  options.epubMeasured = true
  harness.mount(useProgress)
  globals.runTimers()
  assert.equal(unlocked.length, 0, '测量完成不解锁')
  assert.equal(calls.filter(entry => entry.method === 'progress').length, 0, '测量完成不覆盖旧进度')
})

/** BUG-362：真实滚动事件触发解锁，随后保存新位置。 */
test('scroll_user_action_unlocks_locked_progress', t => {
  const harness = createHarness()
  const globals = installTimers()
  t.after(() => { harness.cleanup(); globals.restore() })
  const listeners = new Map<string, Set<() => void>>()
  const node: any = {
    scrollTop: 0, scrollHeight: 1400, clientHeight: 400,
    getBoundingClientRect: () => ({ top: 0, bottom: 400, left: 0, right: 800 }),
    querySelectorAll: () => [],
    addEventListener(type: string, fn: () => void) {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type)!.add(fn)
    },
    removeEventListener(type: string, fn: () => void) { listeners.get(type)?.delete(fn) },
  }
  const emit = (type: string) => { for (const fn of [...(listeners.get(type) ?? [])]) fn() }
  const calls: Array<{ method: string; payload: any }> = []
  const unlocked: number[] = []
  const locked = { current: true }
  const screen = { kind: 'book' as const, detail: detailOf('b1', ['c001', 'c002']), content: chapterOf('b1', 'c001') }
  const options = {
    call: (async (method: string, payload: any) => { calls.push({ method, payload }); return {} }) as any,
    screen, activeChapterId: 'c001', chapterIndex: 0, chapterTotal: 2, effectiveMode: 'scroll',
    format: 'txt', reflowMode: false,
    textPager: { layoutReady: true, pageStart: 1, pageEnd: 1, pageTotal: 1, chapterFraction: 0 },
    visual: null, pdfPageCount: 0, epubPage: 0, epubPageCount: 1, epubMeasured: true, epubScrollFraction: 0,
    selection: null, activeSessionId: null, contentRef: { current: node }, progressSkipRef: { current: false },
    progressLocked: locked, onProgressUnlock: () => { unlocked.push(1); locked.current = false },
    onUserNavigate: () => { if (locked.current) { unlocked.push(1); locked.current = false } },
    progressPaused: true,
  } as any
  const useProgress = () => useReadingProgress(options)
  harness.mount(useProgress)
  node.scrollTop = 500
  emit('scroll')
  assert.equal(unlocked.length, 1, '滚动事件解锁')
  options.progressPaused = false
  harness.mount(useProgress)
  globals.runTimers()
  const progress = calls.filter(entry => entry.method === 'progress')
  assert.equal(progress.length, 1)
  assert.equal(progress[0].payload.chapterFraction, 0.5, '解锁后保存新位置')
})

/** BUG-361：主阅读器重挂从 screen 恢复未对应锁/提示，PDF 不按旧 percent 跳页。 */
test('remount_restores_unresolved_lock_and_ignores_pdf_percent', t => {
  const harness = createHarness()
  const globals = installTimers()
  t.after(() => { harness.cleanup(); globals.restore() })
  const detail = {
    book: { id: 'b1', title: 'b1', format: 'pdf', mtimeMs: 1, contentKey: 'k' },
    supported: true,
    toc: [{ id: 'c001', title: 'c001', chars: 1, page: 1 }, { id: 'c002', title: 'c002', chars: 1, page: 6 }],
    pageCount: 10,
    progress: { chapterId: 'c002', chapterTitle: 'c002', chapterFraction: 0.3, percent: 50, chapterUnresolved: true },
  }
  let screen: any = {
    kind: 'book', detail,
    content: { chapterId: 'c001', title: 'c001', blocks: [{ type: 'p', text: '正文正文' }], locator: 'b1:c001:0' },
  }
  const writes: any[] = []
  const call = (async (method: string, payload: any) => {
    if (method === 'progress') { writes.push(payload); return {} }
    if (method === 'pageView') return { width: 100, height: 100, pageCount: 10, textItems: [] }
    return {}
  }) as any
  const tFn = (key: string) => key
  const useModel = () => {
    const prefs = useReaderPreferences({ screen, t: tFn })
    return { prefs, view: useReaderView(readerProps(screen, next => {
      screen = typeof next === 'function' ? next(screen) : next
    }, prefs, call)) }
  }
  const model = harness.mount(useModel)
  assert.equal(model.prefs.progressWarning, 'progressChapterMissing', '重挂恢复提示')
  assert.equal(model.view.progressSkipRef.current, true, '重挂保持跳过自动保存')
  assert.equal(model.view.visual?.kind, 'pdf')
  assert.equal(model.view.visual.page, 1, '未对应的旧 percent 不恢复页码')
  assert.equal(visualForChapter(detail as any, 'c001', false, detail.progress as any)?.kind, 'pdf')
  globals.runTimers()
  assert.equal(writes.some(entry => entry.chapterId === 'c001'), false, '锁定期间不保存回退章进度')
})

test('failed_chapter_jump_keeps_unresolved_progress_locked', async t => {
  const harness = createHarness()
  const globals = installTimers()
  t.after(() => { harness.cleanup(); globals.restore() })
  const currentScreen: any = { kind: 'book', detail: detailOf('b1', ['c001', 'c002'], {
    chapterId: 'c002', chapterTitle: 'c002-title', chapterUnresolved: true, chapterFraction: 0.6,
  }), content: chapterOf('b1', 'c001') }
  const prefs = fakePrefs([])
  const call = (async (method: string): Promise<any> => {
    if (method === 'chapter') throw new Error('offline')
    return {}
  }) as any
  const view = harness.mount(() => useReaderView(readerProps(currentScreen, () => {}, prefs, call)), { initialState: true })
  const start = view.navigationTokenRef.current
  assert.equal(await view.selectChapter('b1', 'c001'), false)
  assert.equal(view.navigationTokenRef.current, start)
  assert.equal(view.progressSkipRef.current, true, '失败分支保留首章写入保护')
})

/** BUG-366：挂载后 useReaderSync 激活刷新读到未对应进度，不得越过进度锁恢复旧章/比例/PDF 页码。 */
test('sync_ignores_unresolved_host_progress', async t => {
  const harness = createHarness()
  const globals = installTimers()
  t.after(() => { harness.cleanup(); globals.restore() })
  const detail = {
    book: { id: 'b1', title: 'b1', format: 'pdf', mtimeMs: 1, contentKey: 'k' },
    supported: true,
    toc: [{ id: 'c001', title: 'c001', chars: 1, page: 1 }, { id: 'c002', title: 'c002', chars: 1, page: 6 }],
    pageCount: 10,
    progress: { chapterId: 'c002', chapterTitle: 'c002', chapterFraction: 0.3, percent: 50, chapterUnresolved: true },
  }
  let screen: any = {
    kind: 'book', detail,
    content: { chapterId: 'c001', title: 'c001', blocks: [{ type: 'p', text: '正文正文' }], locator: 'b1:c001:0' },
  }
  const calls: Array<{ method: string; payload: any }> = []
  const call = (async (method: string, payload: any) => {
    calls.push({ method, payload })
    if (method === 'state') return { progress: { b1: detail.progress } }
    if (method === 'chapter') return chapterOf('b1', 'c002')
    return {}
  }) as any
  const tFn = (key: string) => key
  const useModel = () => {
    const prefs = useReaderPreferences({ screen, t: tFn })
    const view = useReaderView(readerProps(screen, next => {
      screen = typeof next === 'function' ? next(screen) : next
    }, prefs, call))
    useReaderSync({
      runtime: { layout: { panelInfo: { subscribe: () => () => {}, getSnapshot: () => ({ activePanelId: 'dsh-readpilot' }) } } },
      call,
      screen,
      selectChapter: view.selectChapter,
      setReadingAnchor: view.setReadingAnchor,
      anchorTokenRef: view.anchorTokenRef,
      navigationTokenRef: view.navigationTokenRef,
      progressSkipRef: view.progressSkipRef,
    })
    return { prefs, view }
  }
  let model = harness.mount(useModel)
  await settle()
  model = harness.mount(useModel)
  assert.deepEqual(calls.filter(entry => entry.method === 'state').length > 0, true, '挂载激活读取宿主进度')
  assert.equal(model.prefs.progressWarning, 'progressChapterMissing', '保留未对应提示')
  assert.equal(model.view.progressSkipRef.current, true, '保留进度锁与跳过')
  assert.equal(model.view.readingAnchor, null, '不套用旧章内比例')
  assert.equal(calls.some(entry => entry.method === 'chapter' && entry.payload?.chapterId === 'c002'), false, '不切到旧章')
  assert.equal(model.view.visual?.kind, 'pdf')
  assert.equal(model.view.visual.page, 1, '不按旧 percent 恢复页码')
  assert.equal(screen.content.chapterId, 'c001', '内容仍停在回退首章')
})

/** BUG-367：解锁并保存后清理本地 detail 的未对应状态，面板重挂不再按陈旧缓存重新上锁。 */
test('unlock_clears_unresolved_detail_on_remount', async t => {
  const harness = createHarness()
  const globals = installTimers()
  t.after(() => { harness.cleanup(); globals.restore() })
  let screen: any = { kind: 'library' }
  const writes: any[] = []
  const call = (async (method: string, payload: any) => {
    if (method === 'open') {
      return detailOf('b1', ['c001', 'c002'], {
        chapterId: 'c999', chapterTitle: '旧章', chapterFraction: 0.6, chapterUnresolved: true,
      })
    }
    if (method === 'chapter') return chapterOf(payload.bookId, payload.chapterId)
    if (method === 'progress') { writes.push(payload); return {} }
    return {}
  }) as any
  const tFn = (key: string) => key
  const useModel = () => {
    const prefs = useReaderPreferences({ screen, t: tFn })
    const view = useReaderView(readerProps(screen, next => {
      screen = typeof next === 'function' ? next(screen) : next
    }, prefs, call))
    return { prefs, view }
  }
  let model = harness.mount(useModel)
  await model.view.openBook({ id: 'b1', title: '书一', format: 'txt' } as any)
  model = harness.mount(useModel)
  assert.equal(model.prefs.progressWarning, 'progressChapterMissing', '打开未对应进度时提示')
  model.view.changeFontSize(21)
  model = harness.mount(useModel)
  assert.equal(model.prefs.progressWarning, '', '设置变化解锁并清除提示')
  globals.runTimers()
  assert.equal(writes.some(entry => entry.chapterId === 'c001'), true, '解锁后保存回退章新进度')
  assert.notEqual((screen.detail.progress as any)?.chapterUnresolved, true, '本地 detail 不再保留未对应进度')
  const remountHarness = createHarness()
  try {
    const remounted = remountHarness.mount(useModel)
    assert.equal(remounted.prefs.progressWarning, '', '重挂不再按陈旧 detail 重新提示')
    assert.equal(remounted.view.progressSkipRef.current, false, '重挂后不因陈旧标记重新上锁')
    assert.equal(remounted.view.readingAnchor, null, '重挂不恢复旧未对应位置')
  } finally {
    remountHarness.cleanup()
  }
})

/** BUG-363：侧栏对标记未对应与缺失章节都回退首项提示且不套旧比例。 */
test('sidebar_ignores_unresolved_or_missing_progress_chapter', async t => {
  const harness = createHarness()
  const globals = installTimers()
  t.after(() => { harness.cleanup(); globals.restore() })
  const sessions: Record<string, any> = {
    s1: { bookId: 'b1', title: '书1', format: 'txt', progress: { chapterId: 'c002', chapterUnresolved: true, chapterFraction: 0.6 } },
    s2: { bookId: 'b1', title: '书1', format: 'txt', progress: { chapterId: 'c999', chapterFraction: 0.6 } },
  }
  const detail = detailOf('b1', ['c001', 'c002'])
  let currentSession = 's1'
  const call = (async (method: string, payload: any) => {
    if (method === 'sessionBook') return sessions[payload.sessionId] ?? null
    if (method === 'open') return { ...detail, progress: sessions[currentSession]?.progress ?? null }
    if (method === 'chapter') return chapterOf(payload.bookId, payload.chapterId)
    if (method === 'readingProgress') return sessions[payload.bookId]?.progress ?? null
    return {}
  }) as any
  const render = (sessionId: string) => {
    currentSession = sessionId
    return harness.mount(() => useSidebarResource({
      call, t: (key: string) => key, sessionId,
      useTabInfo: () => ({ tab: { contentId: '', navigation: { revision: 0 } } }),
    }))
  }
  for (const sessionId of ['s1', 's2']) {
    let view = render(sessionId)
    await settle()
    view = render(sessionId)
    assert.equal((view.screen as any).content.chapterId, 'c001', `${sessionId} 回退首项`)
    assert.equal(view.anchor, null, `${sessionId} 不套旧 chapterFraction`)
    assert.equal(view.progressWarning, 'progressChapterMissing', `${sessionId} 显示提示`)
  }
})
