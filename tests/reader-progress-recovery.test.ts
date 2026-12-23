import test from 'node:test'
import assert from 'node:assert/strict'
import { READER_PALETTES } from '../src/client/lib/preferences.ts'
import { useReadingProgress } from '../src/client/modules/reader/use-reading-progress.ts'
import { useReaderView } from '../src/client/modules/reader/use-reader-view.ts'
import { createHarness } from './support/hook-harness.ts'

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

/** BUG-359：锁定期内章节内比例真正变化（滚动/翻页）时解锁并写入新进度。 */
test('locked_progress_unlocks_after_chapter_fraction_changes', t => {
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
  const textPager = { layoutReady: true, pageStart: 1, pageEnd: 1, pageTotal: 2, chapterFraction: 0 }
  const options = {
    call: (async (method: string, payload: any) => { calls.push({ method, payload }); return {} }) as any,
    screen, activeChapterId: 'c001', chapterIndex: 0, chapterTotal: 2, effectiveMode: 'paged',
    format: 'txt', reflowMode: false, textPager, visual: null, pdfPageCount: 0,
    epubPage: 0, epubPageCount: 1, epubMeasured: true, epubScrollFraction: 0, selection: null,
    activeSessionId: null, contentRef: { current: null }, progressSkipRef: { current: false },
    progressLocked: locked, onProgressUnlock: () => { unlocked.push(1); locked.current = false },
    progressPaused: true,
  } as any
  const useProgress = () => useReadingProgress(options)
  harness.mount(useProgress)
  assert.equal(calls.length, 0, '锁定且位置未变时不自动保存')
  textPager.pageStart = 2; textPager.pageEnd = 2; textPager.chapterFraction = 0.5
  harness.mount(useProgress)
  assert.equal(unlocked.length, 1, '章节内比例变化解除锁')
  options.progressPaused = false
  harness.mount(useProgress)
  globals.runTimers()
  const progress = calls.filter(entry => entry.method === 'progress')
  assert.equal(progress.length, 1)
  assert.equal(progress[0].payload.chapterId, 'c001')
  assert.equal(progress[0].payload.chapterFraction, 0.5, '解锁后保存新位置')
})
