import test from 'node:test'
import assert from 'node:assert/strict'
import { READER_PALETTES } from '../src/client/lib/preferences.ts'
import { useReaderView } from '../src/client/modules/reader/use-reader-view.ts'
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

/** BUG-389：关闭未对应提示只收起告警，不解除进度锁；普通依赖变化仍不得覆盖旧记录。 */
test('dismiss_progress_warning_keeps_lock_across_ordinary_dependency_changes', async t => {
  const harness = createHarness()
  const globals = installTimers()
  t.after(() => { harness.cleanup(); globals.restore() })
  let screen: any = { kind: 'library' }
  let progressPaused = false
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
  const useView = () => useReaderView({
    call, t: (key: string) => key, runtime: {}, screen, setScreen: (next: any) => {
      screen = typeof next === 'function' ? next(screen) : next
    },
    setBusy: () => {}, setError: () => {}, refresh: async () => {}, prefs, selection: null,
    setSelection: () => {}, setChatOpen: () => {}, setChatError: () => {}, activeSessionId: null, progressPaused,
  } as any)

  let view = harness.mount(useView)
  await view.openBook({ id: 'b1', title: '书一', format: 'txt' } as any)
  view = harness.mount(useView)
  assert.equal(screen.content.chapterId, 'c001', '未对应进度回退首章')
  assert.equal(warnings[warnings.length - 1], 'progressChapterMissing', '打开时显示未对应提示')
  assert.equal(view.progressSkipRef.current, true, '未阅读前跳过自动保存')

  view.dismissProgressWarning()
  assert.equal(warnings[warnings.length - 1], '', '关闭提示清除告警')
  assert.equal(view.progressSkipRef.current, true, '关闭提示保留恢复跳过')
  view = harness.mount(useView)
  await settle()

  // 翻译状态等普通依赖变化不是用户设置或滚动，不能解除未对应进度锁。
  progressPaused = true
  view = harness.mount(useView)
  progressPaused = false
  view = harness.mount(useView)
  globals.runTimers()
  await settle()
  assert.equal(
    writes.some(entry => entry.chapterId === 'c001'),
    false,
    '关闭提示后普通依赖变化不得以回退首章写回受保护的未对应记录',
  )

  view.changeFontSize(21)
  view = harness.mount(useView)
  globals.runTimers()
  await settle()
  assert.equal(warnings[warnings.length - 1], '', '设置变化解锁并清除告警')
  assert.equal(view.progressSkipRef.current, false, '设置变化后允许保存新进度')
  assert.equal(writes.some(entry => entry.chapterId === 'c001'), true, '真正设置动作解锁后保存新进度')

  view = harness.mount(useView)
  await view.selectChapter('b1', 'c002')
  view.backToLibrary()
  assert.equal(screen.kind, 'library')
  assert.equal(warnings[warnings.length - 1], '', '离开阅读器清除进度提示')
})

test('scroll_after_failed_unresolved_chapter_jump_unlocks_for_current_position', async t => {
  const harness = createHarness()
  const globals = installTimers()
  let sc: any = { kind: 'book', detail: detailOf('b1', ['c001'], {
    chapterId: 'old', chapterTitle: 'old-title', chapterUnresolved: true, chapterFraction: 0.4,
  }), content: chapterOf('b1', 'c001') }
  const scrollListeners: Array<() => void> = []
  const node: any = {
    scrollTop: 0, scrollHeight: 1000, clientHeight: 100,
    getBoundingClientRect: () => ({ top: 0, bottom: 400, left: 0, right: 800 }), querySelectorAll: () => [],
    addEventListener(type: string, fn: () => void) { if (type === 'scroll') scrollListeners.push(fn) },
    removeEventListener(type: string, fn: () => void) { if (type === 'scroll') scrollListeners.splice(scrollListeners.indexOf(fn), 1) },
  }
  const previousObserver = (globalThis as any).ResizeObserver
  ;(globalThis as any).ResizeObserver = class { observe() {} disconnect() {} }
  ;(globalThis.window as any).getComputedStyle = () => ({ width: '800px', paddingLeft: '0', paddingRight: '0' })
  ;(globalThis.window as any).localStorage = { getItem: (key: string) => key === 'dsh-readpilot.reading-mode' ? 'scroll' : null, setItem() {} }
  t.after(() => {
    harness.cleanup(); globals.restore()
    if (previousObserver === undefined) delete (globalThis as any).ResizeObserver
    else (globalThis as any).ResizeObserver = previousObserver
  })
  const call = (async (method: string) => {
    if (method === 'chapter') throw new Error('offline')
    return {}
  }) as any
  const warningEvents: string[] = []
  const prefs = { ...fakePrefs(warningEvents), readingMode: 'scroll' }
  const useModel = () => {
    const value = useReaderView({
      call, t: (key: string) => key, runtime: {}, screen: sc, prefs, progressPaused: true,
      setScreen: (next: any) => { if (typeof next === 'function') next(sc); /* 仅断言视图内部进度保护 */ },
      setBusy: () => {}, setError: () => {}, refresh: async () => {}, selection: null,
      setSelection: () => {}, setChatOpen: () => {}, setChatError: () => {}, activeSessionId: null,
    } as any)
    Object.defineProperty(value.contentRef, 'current', { get: () => node })
    return value
  }
  const view = harness.mount(useModel, { initialState: true })
  assert.equal(view.progressSkipRef.current, true)
  assert.equal(await view.selectChapter('b1', 'c001'), false)
  node.scrollTop = 450
  for (const listener of scrollListeners.slice()) listener()
  await settle()
  assert.equal(warningEvents.length > 0, true)
})
