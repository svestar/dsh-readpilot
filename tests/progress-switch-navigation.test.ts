import test from 'node:test'
import assert from 'node:assert/strict'
import { useReaderPreferences } from '../src/client/modules/reader/use-reader-preferences.ts'
import { useReaderSync } from '../src/client/modules/reader/use-reader-sync.ts'
import { useReaderView } from '../src/client/modules/reader/use-reader-view.ts'
import { createHarness, installGlobals, settle } from './support/hook-harness.ts'

function detailOf(format: 'txt' | 'pdf') {
  if (format === 'pdf') {
    return {
      book: { id: 'b1', title: 'b1', format: 'pdf', mtimeMs: 1, contentKey: 'k' },
      supported: true,
      toc: [{ id: 'c001', title: 'c001', chars: 1, page: 1 }, { id: 'c002', title: 'c002', chars: 1, page: 6 }],
      pageCount: 10, progress: null,
    }
  }
  return {
    book: { id: 'b1', title: 'b1', format: 'txt', mtimeMs: 1, contentKey: 'k' },
    supported: true,
    toc: [{ id: 'c001', title: 'c001', chars: 1 }, { id: 'c002', title: 'c002', chars: 1 }],
    progress: null,
  }
}

function chapterOf(chapterId: string) {
  return {
    chapterId, title: chapterId, blocks: [{ type: 'p', text: chapterId }], locator: `b1:${chapterId}:0`,
  }
}

/** 激活刷新等待切章时，`call` 可由测试逐段放行，并在等待期间注入同章导航。 */
function readerModel(options: {
  format: 'txt' | 'pdf'
  call: (method: string, payload: any) => Promise<any>
  contentNode?: any
}) {
  let screen: any = {
    kind: 'book', detail: detailOf(options.format), content: chapterOf('c001'),
  }
  const tFn = (key: string) => key
  const noop = () => {}
  const asyncNoop = async () => {}
  const setters = { setBusy: noop, setError: noop, setSelection: noop, setChatOpen: noop, setChatError: noop, refresh: asyncNoop }
  const setScreen = (next: any) => { screen = typeof next === 'function' ? next(screen) : next }
  const useModel = () => {
    const prefs = useReaderPreferences({ screen, t: tFn })
    const view = useReaderView({
      call: options.call, t: tFn, runtime: {}, screen, setScreen,
      ...setters, prefs, selection: null, activeSessionId: null,
    } as any)
    if (options.contentNode) view.contentRef.current = options.contentNode
    useReaderSync({
      runtime: { layout: { panelInfo: { subscribe: () => () => {}, getSnapshot: () => ({ activePanelId: 'dsh-readpilot' }) } } },
      call: options.call, screen, selectChapter: view.selectChapter, setReadingAnchor: view.setReadingAnchor,
      anchorTokenRef: view.anchorTokenRef, navigationTokenRef: view.navigationTokenRef,
      progressSkipRef: view.progressSkipRef, acceptHostProgress: view.acceptHostProgress,
    } as any)
    return { prefs, view }
  }
  return { useModel, screen: () => screen }
}

/** 记录可手动推进的定时器；回调执行后由测试重新 mount 让 effect 落下新状态。 */
function timedGlobals() {
  const globals = installGlobals()
  const timers = new Map<number, { fn: () => void; at: number }>()
  let now = 0
  let id = 0
  const win = (globalThis as any).window
  win.setTimeout = (fn: () => void, delay = 0) => { timers.set(++id, { fn, at: now + delay }); return id }
  win.clearTimeout = (timer: number) => { timers.delete(timer) }
  return {
    restore: globals.restore,
    runNext() {
      let next: [number, { fn: () => void; at: number }] | null = null
      for (const entry of timers) {
        if (!next || entry[1].at < next[1].at) next = entry
      }
      if (!next) return false
      timers.delete(next[0])
      now = next[1].at
      next[1].fn()
      return true
    },
  }
}

/** BUG-376：激活刷新等待切章时同章翻页，切章成功后仍按宿主进度恢复锚点与 PDF 页码。 */
test('activation_refresh_switch_survives_same_chapter_page', async t => {
  const harness = createHarness({ stableSetters: true })
  const timers = timedGlobals()
  t.after(() => { harness.cleanup(); timers.restore() })

  let releaseState!: (value: any) => void
  let releaseChapter!: (value: any) => void
  let chapterServed = false
  const call = (async (method: string, payload: any) => {
    if (method === 'state') return new Promise(resolve => { releaseState = resolve })
    if (method === 'chapter') {
      if (payload.chapterId === 'c002' && !chapterServed) {
        chapterServed = true
        return new Promise(resolve => { releaseChapter = resolve })
      }
      return chapterOf(payload.chapterId)
    }
    return {}
  }) as any
  const model = readerModel({ format: 'pdf', call })
  let mounted = harness.mount(model.useModel)
  await settle()
  assert.equal(typeof releaseState, 'function', '激活后发起 state 请求')
  releaseState({ progress: { b1: { chapterId: 'c002', chapterFraction: 0.4, percent: 30 } } })
  await settle()
  assert.equal(typeof releaseChapter, 'function', '刷新正在等待切到宿主进度章节')

  mounted.view.goPdfPage(2)
  mounted = harness.mount(model.useModel)
  assert.equal(mounted.view.visual?.kind, 'pdf')
  assert.equal(mounted.view.visual.page, 2, '用户在 c001 同章翻到第 2 页')
  releaseChapter(chapterOf('c002'))
  await settle()
  for (let index = 0; index < 3; index += 1) mounted = harness.mount(model.useModel)

  assert.equal(model.screen().content.chapterId, 'c002', '切章成功')
  assert.equal(mounted.view.readingAnchor?.chapterId, 'c002', '不因等待期间的同章翻页丢弃宿主锚点')
  assert.ok(Math.abs((mounted.view.readingAnchor?.fraction ?? -1) - 0.4) < 1e-6, '恢复宿主章内比例')
  assert.equal(mounted.view.visual?.kind, 'pdf')
  assert.equal(mounted.view.visual.page, 4, '恢复宿主百分比对应的 PDF 页')
  assert.equal(mounted.view.progressSkipRef.current, false)
})

/** BUG-376：等待切章时同章滚动，切章成功后恢复宿主锚点，自动保存不得以章首覆盖。 */
test('activation_refresh_switch_survives_same_chapter_scroll', async t => {
  const harness = createHarness({ stableSetters: true })
  const timers = timedGlobals()
  t.after(() => { harness.cleanup(); timers.restore() })

  const listeners = new Set<() => void>()
  const node: any = {
    scrollTop: 0, scrollHeight: 1400, clientHeight: 400, scrollWidth: 800,
    getBoundingClientRect: () => ({ top: 0, bottom: 400, left: 0, right: 800 }),
    querySelectorAll: () => [],
    addEventListener(type: string, fn: () => void) { if (type === 'scroll') listeners.add(fn) },
    removeEventListener(type: string, fn: () => void) { if (type === 'scroll') listeners.delete(fn) },
  }
  const scrollTo = (value: number) => {
    node.scrollTop = value
    for (const listener of [...listeners]) listener()
  }
  let releaseState!: (value: any) => void
  let releaseChapter!: (value: any) => void
  let chapterServed = false
  const writes: any[] = []
  const call = (async (method: string, payload: any) => {
    if (method === 'state') return new Promise(resolve => { releaseState = resolve })
    if (method === 'chapter') {
      if (payload.chapterId === 'c002' && !chapterServed) {
        chapterServed = true
        return new Promise(resolve => { releaseChapter = resolve })
      }
      return chapterOf(payload.chapterId)
    }
    if (method === 'progress') { writes.push(payload); return {} }
    return {}
  }) as any
  const model = readerModel({ format: 'txt', call, contentNode: node })
  let mounted = harness.mount(model.useModel)
  mounted.view.changeFlow('scroll')
  mounted = harness.mount(model.useModel)
  await settle()
  assert.equal(typeof releaseState, 'function', '激活后发起 state 请求')
  releaseState({ progress: { b1: { chapterId: 'c002', chapterFraction: 0.4 } } })
  await settle()
  assert.equal(typeof releaseChapter, 'function', '刷新正在等待切到宿主进度章节')

  scrollTo(500)
  mounted = harness.mount(model.useModel)
  assert.ok(listeners.size > 0, '滚动模式挂载滚动监听')
  releaseChapter(chapterOf('c002'))
  await settle()
  for (let index = 0; index < 3; index += 1) mounted = harness.mount(model.useModel)

  assert.equal(model.screen().content.chapterId, 'c002', '切章成功')
  assert.equal(mounted.view.readingAnchor?.chapterId, 'c002', '不因等待期间的同章滚动丢弃宿主锚点')
  assert.ok(Math.abs((mounted.view.readingAnchor?.fraction ?? -1) - 0.4) < 1e-6, '恢复宿主章内比例')

  // 滚动锚点恢复（50ms）写回 scrollTop，浏览器随即派发滚动事件读到宿主比例，再保存。
  assert.equal(timers.runNext(), true, '锚点恢复定时器')
  mounted = harness.mount(model.useModel)
  assert.equal(node.scrollTop, 400, '按宿主比例设置滚动位置')
  scrollTo(node.scrollTop)
  mounted = harness.mount(model.useModel)
  while (timers.runNext()) mounted = harness.mount(model.useModel)
  const saved = writes.filter(entry => entry.chapterId === 'c002')
  assert.ok(saved.length > 0, '自动保存目标章进度')
  assert.equal(saved.some(entry => entry.chapterFraction === 0), false, '不得以章首进度覆盖宿主进度')
  assert.ok(saved.some(entry => Math.abs(entry.chapterFraction - 0.4) < 1e-6), '保存恢复后的宿主比例')
})
