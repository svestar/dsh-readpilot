import test from 'node:test'
import assert from 'node:assert/strict'
import { bindRuntime } from '../src/client/runtime.ts'
import { READER_PALETTES } from '../src/client/lib/preferences.ts'
import { useReaderView } from '../src/client/modules/reader/use-reader-view.ts'
import { useReaderState } from '../src/client/modules/reader/use-reader-state.ts'
import { currentReaderScreen, rememberReaderScreen } from '../src/client/modules/reader/screen.ts'
import { useSidebarResource } from '../src/client/modules/sidebar/use-sidebar-resource.ts'
import { Library } from '../src/client/modules/library/LibraryView.ts'
import { collectNodes } from './support/search-runtime.ts'

const settle = async (rounds = 8) => {
  for (let index = 0; index < rounds; index += 1) await new Promise(resolve => setImmediate(resolve))
}

function sameDeps(left?: any[], right?: any[]): boolean {
  return Boolean(left && right && left.length === right.length && left.every((value, index) => Object.is(value, right[index])))
}

/** 最小 React 替身：`mount` 跑 hook（带 ref/state/effect 依赖），`render` 展开视图组件。 */
function createHarness() {
  const states: any[] = [], refs: any[] = []
  const memos: Array<{ deps?: any[]; value: any }> = []
  const slots: Array<{ deps?: any[]; cleanup?: () => void }> = []
  let hookIndex = 0, effectIndex = 0, dirty = false
  let pending: Array<{ slot: number; fn: () => any; deps?: any[] }> = []
  const hookReact = {
    createElement: () => null,
    useRef(initial: any) { const index = hookIndex++; refs[index] ??= { current: initial }; return refs[index] },
    useState(initial: any) {
      const index = hookIndex++
      if (!(index in states)) states[index] = typeof initial === 'function' ? initial() : initial
      return [states[index], (value: any) => {
        const next = typeof value === 'function' ? value(states[index]) : value
        if (!Object.is(next, states[index])) { states[index] = next; dirty = true }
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
      const value = factory(); memos[index] = { deps, value }; return value
    },
    useEffect(fn: () => any, deps?: any[]) {
      const slot = effectIndex++
      if (!slots[slot]?.deps || !deps || !sameDeps(slots[slot].deps, deps)) pending.push({ slot, fn, deps })
    },
    useSyncExternalStore(_subscribe: any, getSnapshot: any) { hookIndex += 1; return getSnapshot() },
    Component: class {},
  }
  const viewReact = {
    createElement(type: any, props: any, ...children: any[]) {
      return { type, props: { ...(props ?? {}), children }, children }
    },
    useState(initial: any) { return [typeof initial === 'function' ? initial() : initial, () => {}] },
    useRef() { return { current: null } },
    useCallback(fn: any) { return fn },
    useMemo(factory: () => any) { return factory() },
    useEffect() {},
    useSyncExternalStore(_subscribe: any, getSnapshot: any) { return getSnapshot() },
    Component: class {},
  }
  const bind = (react: any) => bindRuntime((name: string) => {
    if (name === 'react') return react
    if (name === 'react-dom') return { createPortal: (node: any) => node }
    if (name === '@deepseek-ai/dsh-client-ui-primitives/client') return { Modal: 'Modal', Tooltip: 'Tooltip', Toast: 'Toast', MarkdownText: 'MarkdownText' }
    throw new Error(`unexpected require: ${name}`)
  })
  return {
    mount<T>(useHook: () => T): T {
      bind(hookReact)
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
    render<T>(component: () => T): T { bind(viewReact); return component() },
    cleanup() { for (const slot of slots) slot?.cleanup?.(); slots.length = 0 },
  }
}

function installGlobals() {
  const timers = new Map<number, () => void>()
  let timerId = 0
  const keys = ['window', 'document', 'requestAnimationFrame', 'cancelAnimationFrame']
  const previous = new Map(keys.map(key => [key, (globalThis as any)[key]]))
  const restore = () => {
    for (const [key, value] of previous) {
      if (value === undefined) delete (globalThis as any)[key]
      else (globalThis as any)[key] = value
    }
  }
  ;(globalThis as any).window = {
    localStorage: { getItem: () => null, setItem() {} }, matchMedia: () => ({ matches: false }), innerWidth: 1400,
    addEventListener() {}, removeEventListener() {},
    getComputedStyle: () => ({ width: '800px', paddingLeft: '0', paddingRight: '0', paddingTop: '0', paddingBottom: '0' }),
    setTimeout: (fn: () => void) => { timers.set(++timerId, fn); return timerId },
    clearTimeout: (id: number) => { timers.delete(id) },
  }
  ;(globalThis as any).document = { addEventListener() {}, removeEventListener() {} }
  ;(globalThis as any).requestAnimationFrame = (fn: () => void) => { fn(); return 0 }
  ;(globalThis as any).cancelAnimationFrame = () => {}
  return { restore }
}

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
    supportedFormat: 'txt', ...overrides,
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
