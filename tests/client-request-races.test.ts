import test from 'node:test'
import assert from 'node:assert/strict'
import { READER_PALETTES } from '../src/client/lib/preferences.ts'
import { useReaderView } from '../src/client/modules/reader/use-reader-view.ts'
import { useReaderState } from '../src/client/modules/reader/use-reader-state.ts'
import { useReaderPanel } from '../src/client/modules/reader/use-reader-panel.ts'
import { currentReaderScreen, rememberReaderScreen } from '../src/client/modules/reader/screen.ts'
import { useSidebarResource } from '../src/client/modules/sidebar/use-sidebar-resource.ts'
import { Library } from '../src/client/modules/library/LibraryView.ts'
import { createHarness, installGlobals, settle } from './support/hook-harness.ts'
import { collectNodes } from './support/search-runtime.ts'

function detailOf(bookId: string, chapterIds: string[]) {
  return {
    book: { id: bookId, title: bookId, format: 'txt', mtimeMs: 1, contentKey: 'k' },
    supported: true,
    toc: chapterIds.map(id => ({ id, title: `${id}-title`, chars: 1 })),
    progress: null,
  }
}

function chapterOf(bookId: string, chapterId: string) {
  return {
    chapterId, title: `${chapterId}-title`,
    blocks: [{ type: 'p', text: `正文 ${bookId}/${chapterId}` }],
    locator: `${bookId}:${chapterId}:0`,
  }
}

function bookScreen(bookId: string, chapterId: string) {
  return { kind: 'book', detail: detailOf(bookId, [chapterId]), content: chapterOf(bookId, chapterId) } as any
}

function snapshotOf(title: string) {
  return {
    settings: { libraryDir: 'E:/Books', workspaceId: 'w1' },
    books: [{ id: 'b1', title, format: 'txt', size: 1, mtimeMs: 1, progress: null }],
    tags: {}, status: {}, rating: {}, sessions: {},
  } as any
}

function fakePrefs(overrides: Record<string, unknown> = {}) {
  return {
    readingMode: 'scroll', reflowBooks: {}, setReadingMode: () => {}, reflowMode: false, reflowModeRef: { current: false },
    setBookReflow: () => {}, pageLayout: 'single', setPageLayout: () => {}, fontSize: 17, setFontSize: () => {},
    palette: READER_PALETTES.light, isTextFormat: true, textLayout: 'single', effectiveMode: 'scroll', format: 'txt',
    supportedFormat: 'txt', progressWarning: '', setProgressWarning: () => {}, ...overrides,
  } as any
}

function readerProps(screen: any, setScreen: (next: any) => void, overrides: Record<string, unknown> = {}) {
  return {
    call: (async () => ({})) as any, t: (key: string) => key, runtime: {}, screen, setScreen,
    setBusy: () => {}, setError: () => {}, refresh: async () => {}, prefs: fakePrefs(), selection: null,
    setSelection: () => {}, setChatOpen: () => {}, setChatError: () => {}, activeSessionId: null, ...overrides,
  } as any
}

test('reader_stale_chapter_response_is_discarded', async t => {
  const harness = createHarness()
  const globals = installGlobals()
  t.after(() => { harness.cleanup(); globals.restore() })
  let screen = bookScreen('b1', 'c1')
  const pending: Array<{ bookId: string; chapterId: string; resolve: (value: any) => void }> = []
  const calls: Array<{ method: string; payload: any }> = []
  const call = (async (method: string, payload: any) => {
    calls.push({ method, payload })
    if (method !== 'chapter') return {}
    return new Promise(resolve => { pending.push({ bookId: payload.bookId, chapterId: payload.chapterId, resolve }) })
  }) as any
  const useView = () => useReaderView(readerProps(screen, next => {
    screen = typeof next === 'function' ? next(screen) : next
  }, { call }))
  let view = harness.mount(useView)
  const stale = view.selectChapter('b1', 'c2')
  // 切到新书：openBook 完成后 screen 已经是新书。
  screen = bookScreen('b2', 'd1')
  view = harness.mount(useView)
  const fresh = view.selectChapter('b2', 'd2')
  await settle()
  for (const item of pending.filter(entry => entry.bookId === 'b2')) item.resolve(chapterOf('b2', item.chapterId))
  assert.equal(await fresh, true)
  for (const item of pending.filter(entry => entry.bookId === 'b1')) item.resolve(chapterOf('b1', item.chapterId))
  assert.equal(await stale, false, '旧书章节响应被丢弃')
  view = harness.mount(useView)
  assert.equal(screen.kind, 'book')
  assert.equal(screen.detail.book.id, 'b2')
  assert.equal(screen.content.chapterId, 'd2')
  assert.equal(screen.content.title, 'd2-title')
  assert.ok(!JSON.stringify(screen.content.blocks).includes('b1'), '旧书正文不混入新书页面')
  assert.equal(view.activeChapterId, 'd2')
  assert.equal(
    calls.some(entry => entry.method === 'progress' && entry.payload?.chapterId === 'c2'),
    false,
    '旧章响应不写阅读进度',
  )
})

/** BUG-354：旧进度的章节在新目录不存在时保留记录并提示，不套用旧比例也不自动覆盖。 */
test('missing_progress_chapter_warns_and_does_not_overwrite', async t => {
  const harness = createHarness()
  const globals = installGlobals()
  t.after(() => { harness.cleanup(); globals.restore() })
  let screen: any = { kind: 'library' }
  const warnings: string[] = []
  const writes: any[] = []
  const call = (async (method: string, payload: any) => {
    if (method === 'open') {
      return {
        ...detailOf('b1', ['c001', 'c002']),
        progress: { chapterId: 'c003', chapterTitle: '第二章', chapterFraction: 0.6, percent: 80 },
      }
    }
    if (method === 'chapter') return chapterOf(payload.bookId, payload.chapterId)
    if (method === 'progress') { writes.push(payload); return {} }
    return {}
  }) as any
  const prefs = fakePrefs({ progressWarning: '', setProgressWarning: (value: string) => { if (value) warnings.push(value) } })
  const useView = () => useReaderView(readerProps(screen, next => {
    screen = typeof next === 'function' ? next(screen) : next
  }, { call, prefs }))
  const view = harness.mount(useView)
  await view.openBook({ id: 'b1', title: '书一', format: 'txt' } as any)
  harness.mount(useView)
  assert.equal(screen.content.chapterId, 'c001', '章节缺失时回退目录首项')
  assert.equal(view.readingAnchor, null, '不把旧章内比例套到首章')
  assert.deepEqual(warnings, ['progressChapterMissing'], '提示进度无法还原')
  harness.mount(useView)
  await new Promise(resolve => setTimeout(resolve, 400))
  assert.equal(writes.some(entry => entry.chapterId === 'c001'), false, '用户导航前不覆盖旧进度')
})

test('reader_latest_open_wins', async t => {
  const harness = createHarness()
  const globals = installGlobals()
  t.after(() => { harness.cleanup(); globals.restore() })
  let screen: any = { kind: 'library' }
  const opened = new Map<string, (value: any) => void>()
  const busy: boolean[] = []
  const failures: string[] = []
  const call = (async (method: string, payload: any) => {
    if (method === 'open') return new Promise(resolve => { opened.set(payload.bookId, resolve) })
    if (method === 'chapter') return chapterOf(payload.bookId, payload.chapterId)
    return {}
  }) as any
  const useView = () => useReaderView(readerProps(screen, next => {
    screen = typeof next === 'function' ? next(screen) : next
  }, { call, setBusy: (value: boolean) => { busy.push(value) }, setError: (value: string) => { if (value) failures.push(value) } }))
  let view = harness.mount(useView)
  const first = view.openBook({ id: 'b1', title: '书一', format: 'txt' } as any)
  view = harness.mount(useView)
  const second = view.openBook({ id: 'b2', title: '书二', format: 'txt' } as any)
  await settle()
  opened.get('b2')!(detailOf('b2', ['d1']))
  await settle()
  assert.equal(await second, undefined)
  view = harness.mount(useView)
  assert.equal(screen.detail.book.id, 'b2')
  opened.get('b1')!(detailOf('b1', ['c1']))
  await settle()
  await first
  view = harness.mount(useView)
  assert.equal(screen.kind, 'book')
  assert.equal(screen.detail.book.id, 'b2', '迟到的 open 不覆盖后打开的书')
  assert.equal(screen.content.chapterId, 'd1')
  assert.deepEqual(failures, [])
  assert.deepEqual(busy, [true, true, false], '迟到响应不改 busy')
})

test('reader_open_after_back_to_library_is_discarded', async t => {
  const harness = createHarness()
  const globals = installGlobals()
  t.after(() => { harness.cleanup(); globals.restore() })
  let screen: any = { kind: 'library' }
  const opened = new Map<string, (value: any) => void>()
  const call = (async (method: string, payload: any) => {
    if (method === 'open') return new Promise(resolve => { opened.set(payload.bookId, resolve) })
    if (method === 'chapter') return chapterOf(payload.bookId, payload.chapterId)
    return {}
  }) as any
  const useView = () => useReaderView(readerProps(screen, next => {
    screen = typeof next === 'function' ? next(screen) : next
  }, { call }))
  const view = harness.mount(useView)
  const opening = view.openBook({ id: 'b1', title: '书一', format: 'txt' } as any)
  view.backToLibrary()
  assert.equal(screen.kind, 'library')
  opened.get('b1')!(detailOf('b1', ['c1']))
  await settle()
  await opening
  harness.mount(useView)
  assert.equal(screen.kind, 'library', '离开阅读器后迟到的 open 不覆盖书库页')
})

test('reader_unmounted_open_is_discarded', async t => {
  const harness = createHarness()
  const globals = installGlobals()
  t.after(() => { harness.cleanup(); globals.restore() })
  rememberReaderScreen({ kind: 'library' })
  let screen: any = { kind: 'library' }
  const opened: Array<(value: any) => void> = []
  const busy: boolean[] = []
  const failures: string[] = []
  const call = (async (method: string, payload: any) => {
    if (method === 'open') return new Promise(resolve => { opened.push(resolve) })
    if (method === 'chapter') return chapterOf(payload.bookId, payload.chapterId)
    return {}
  }) as any
  const setScreen = (next: any) => {
    const value = typeof next === 'function' ? next(screen) : next
    rememberReaderScreen(value)
    screen = value
  }
  const useView = () => useReaderView(readerProps(screen, setScreen, {
    call,
    setBusy: (value: boolean) => { busy.push(value) },
    setError: (value: string) => { if (value) failures.push(value) },
  }))
  const view = harness.mount(useView)
  const opening = view.openBook({ id: 'b1', title: '书一', format: 'txt' } as any)
  harness.cleanup()
  opened[0](detailOf('b1', ['c1']))
  await settle()
  await opening
  assert.deepEqual(currentReaderScreen(), { kind: 'library' }, '卸载后迟到的 open 不改全局当前屏缓存')
  assert.equal(screen.kind, 'library', '卸载后迟到响应不切屏')
  assert.deepEqual(busy, [true], '卸载后迟到响应不改 busy')
  assert.deepEqual(failures, [], '卸载后迟到响应不报错')
})

test('sidebar_stale_chapter_response_is_discarded', async t => {
  const harness = createHarness()
  const globals = installGlobals()
  t.after(() => { harness.cleanup(); globals.restore() })
  const sessions: Record<string, any> = {
    s1: { bookId: 'b1', title: '书一', format: 'txt', progress: { chapterId: 'c1', chapterFraction: 0 } },
    s2: { bookId: 'b2', title: '书二', format: 'txt', progress: { chapterId: 'd1', chapterFraction: 0 } },
  }
  const details: Record<string, any> = { b1: detailOf('b1', ['c1', 'c2']), b2: detailOf('b2', ['d1']) }
  const gate: Array<{ resolve: (value: any) => void }> = []
  let holdOldBook = false
  const call = (async (method: string, payload: any) => {
    if (method === 'sessionBook') return sessions[payload.sessionId] ?? null
    if (method === 'open') return details[payload.bookId]
    if (method === 'chapter') {
      if (holdOldBook && payload.bookId === 'b1') {
        return new Promise(resolve => { gate.push({ resolve }) })
      }
      return chapterOf(payload.bookId, payload.chapterId)
    }
    return {}
  }) as any
  const render = (sessionId: string) => harness.mount(() => useSidebarResource({
    call, t: (key: string) => key, sessionId,
    useTabInfo: () => ({ tab: { contentId: '', navigation: { revision: 0 } } }),
  }))
  let view = render('s1')
  await settle()
  view = render('s1')
  assert.equal(view.screen.kind, 'book')
  assert.equal((view.screen as any).detail.book.id, 'b1')
  holdOldBook = true
  const stale = view.selectChapter('b1', 'c2')
  view = render('s2')
  await settle()
  view = render('s2')
  assert.equal((view.screen as any).detail.book.id, 'b2')
  gate[0].resolve(chapterOf('b1', 'c2'))
  assert.equal(await stale, false, '换书后旧章节响应被丢弃')
  view = render('s2')
  assert.equal((view.screen as any).content.chapterId, 'd1')
  assert.ok(!JSON.stringify((view.screen as any).content).includes('c2'), '旧书章节不混入新书')
})

test('reader_refresh_uses_rescan_endpoint', async t => {
  const harness = createHarness()
  const globals = installGlobals()
  t.after(() => { harness.cleanup(); globals.restore() })
  rememberReaderScreen({ kind: 'library' })
  const calls: string[] = []
  const call = (async (method: string) => {
    calls.push(method)
    return snapshotOf(method === 'rescan' ? '重扫后' : '初始')
  }) as any
  const tFn = (key: string) => key
  let model = harness.mount(() => useReaderState({ call, t: tFn }))
  await settle()
  model = harness.mount(() => useReaderState({ call, t: tFn }))
  assert.deepEqual(calls, ['state'], '挂载只读 state')
  assert.equal(model.snapshot?.books[0].title, '初始')
  const tree = harness.render(() => Library({
    t: tFn, snapshot: model.snapshot!, busy: false, onOpen() {}, onRefresh: model.rescan,
    onSetTags: async () => [], onSetStatus: async () => null, onSetRating: async () => null, onDeleteDuplicate: async () => {},
  }))
  const rescanButton = collectNodes(tree).find(node => node.props?.className === 'dsh-readpilot-secondary' && typeof node.props?.onClick === 'function')
  assert.ok(rescanButton, '书库顶部有重新扫描按钮')
  rescanButton.props.onClick()
  await settle()
  assert.deepEqual(calls, ['state', 'rescan'], '手动刷新调用宿主 rescan 而不是 state')
  model = harness.mount(() => useReaderState({ call, t: tFn }))
  assert.equal(model.snapshot?.books[0].title, '重扫后', 'rescan 返回的快照被采用')
})

test('library_open_disabled_while_opening', t => {
  const harness = createHarness()
  const globals = installGlobals()
  t.after(() => { harness.cleanup(); globals.restore() })
  const openButton = (busy: boolean) => {
    const tree = harness.render(() => Library({
      t: (key: string) => key, snapshot: snapshotOf('书'), busy, onOpen() {}, onRefresh() {},
      onSetTags: async () => [], onSetStatus: async () => null, onSetRating: async () => null, onDeleteDuplicate: async () => {},
    }))
    return collectNodes(tree).find(node => node.props?.className === 'dsh-readpilot-book-open')!
  }
  assert.equal(openButton(false).props.disabled, false)
  assert.equal(openButton(true).props.disabled, true, '打开中禁用书籍按钮')
})

/** 面板挂载：`configure` 由测试持住 resolve，其余端点返回最小可用结果。 */
function panelRace(configureRequests: Array<(value: any) => void>) {
  const call = (async (method: string) => {
    if (method === 'configure') return new Promise(resolve => { configureRequests.push(resolve) })
    if (method === 'state') return snapshotOf('初始')
    if (method === 'readerActions') return { actions: [] }
    return undefined
  }) as any
  return () => useReaderPanel({ call, t: (key: string) => key, runtime: { uiWorkspace: {} } })
}

test('reader_unmounted_configure_is_discarded', async t => {
  const harness = createHarness()
  const globals = installGlobals()
  t.after(() => { harness.cleanup(); globals.restore() })
  rememberReaderScreen({ kind: 'setup' })
  const configuring: Array<(value: any) => void> = []
  const usePanel = panelRace(configuring)
  const model = harness.mount(usePanel)
  const requested = model.configure('E:/Books')
  harness.cleanup()
  configuring[0](snapshotOf('新书库'))
  await settle()
  await requested
  assert.deepEqual(currentReaderScreen(), { kind: 'setup' }, '卸载后迟到的 configure 不改全局当前屏缓存')
  assert.equal(harness.mount(usePanel).screen.kind, 'setup', '卸载后迟到的 configure 不切屏')
})

test('reader_configure_switches_to_library', async t => {
  const harness = createHarness()
  const globals = installGlobals()
  t.after(() => { harness.cleanup(); globals.restore() })
  rememberReaderScreen({ kind: 'setup' })
  const configuring: Array<(value: any) => void> = []
  const usePanel = panelRace(configuring)
  const model = harness.mount(usePanel)
  const requested = model.configure('E:/Books')
  configuring[0](snapshotOf('新书库'))
  await settle()
  await requested
  assert.deepEqual(currentReaderScreen(), { kind: 'library' }, '配置成功后切到书库')
  const next = harness.mount(usePanel)
  assert.equal(next.screen.kind, 'library')
  assert.equal(next.snapshot?.books[0].title, '新书库', '配置返回的快照被采用')
  assert.equal(next.error, '', '配置成功不报错')
})
