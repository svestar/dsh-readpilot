import test from 'node:test'
import assert from 'node:assert/strict'
import { bindRuntime } from '../src/client/runtime.ts'
import { measurePageMetrics } from '../src/client/modules/reader/paging.ts'
import { READER_PALETTES } from '../src/client/lib/preferences.ts'
import { useEpubPaging } from '../src/client/modules/reader/use-epub-paging.ts'

const FRAME_WIDTH = 210
const FRAME_HEIGHT = 800
const SCROLL_WIDTH = 12710
const HREF = 'blob:epub'

/** 最小 React harness：只为让分页 hook 的 state、ref 与 effect 能跑起来。 */
function createHarness() {
  const states: any[] = []
  const refs: any[] = []
  let effects: Array<() => void> = []
  let hookIndex = 0
  const React = {
    createElement: (type: any, props: any, ...children: any[]) => ({ type, props: { ...(props ?? {}), children }, children }),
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
    useEffect(effect: () => void) { effects.push(effect) },
    useSyncExternalStore: (_subscribe: any, getSnapshot: any) => getSnapshot(),
    Component: class {},
  }
  bindRuntime((name: string) => {
    if (name === 'react') return React
    if (name === 'react-dom') return { createPortal: (node: any) => node }
    if (name === '@deepseek-ai/dsh-client-ui-primitives/client') return { Modal: 'Modal', Tooltip: 'Tooltip', Toast: 'Toast', MarkdownText: 'MarkdownText' }
    throw new Error(`unexpected require: ${name}`)
  })
  ;(globalThis as any).requestAnimationFrame = (callback: () => void) => { callback(); return 0 }
  ;(globalThis as any).cancelAnimationFrame = () => {}
  ;(globalThis as any).window = { matchMedia: () => ({ matches: false }) }

  const style = { id: '', textContent: '', setAttribute() {} }
  const html: any = { scrollWidth: SCROLL_WIDTH, clientWidth: FRAME_WIDTH, clientHeight: FRAME_HEIGHT, scrollLeft: 0 }
  const doc: any = {
    documentElement: html,
    readyState: 'complete',
    URL: HREF,
    head: { appendChild() {} },
    images: [],
    defaultView: { getComputedStyle: () => ({ width: `${FRAME_WIDTH}px` }) },
    getElementById: () => null,
    querySelector: () => null,
    createElement: () => style,
    addEventListener() {},
    removeEventListener() {},
  }
  const frame: any = {
    src: HREF,
    contentDocument: doc,
    clientWidth: FRAME_WIDTH,
    clientHeight: FRAME_HEIGHT,
  }

  const render = () => {
    hookIndex = 0
    effects = []
    return useEpubPaging({
      screen: {
        kind: 'book',
        content: { chapterId: 'c1', blocks: [] },
        detail: { book: { id: 'b1' }, toc: [{ id: 'c1' }] },
      } as any,
      visual: { kind: 'epub', href: HREF } as any,
      readingMode: 'paged',
      layout: 'single',
      anchor: null,
      selectChapter: async () => true,
      palette: READER_PALETTES.light,
      setSelection: () => {},
    })
  }

  return {
    render,
    html,
    metrics: measurePageMetrics(FRAME_WIDTH, SCROLL_WIDTH, 'single'),
    /** 把 iframe 交给 hook 的 ref，再按声明顺序跑一遍 effect 完成测量。 */
    measure() {
      const pager = render()
      pager.epubFrameRef.current = frame
      for (const effect of effects) effect()
      return render()
    },
  }
}

test('epub_jump_lands_on_the_requested_page', () => {
  const harness = createHarness()
  const pager = harness.measure()
  assert.equal(pager.epubPageCount, harness.metrics.pageCount)
  pager.goToEpubPage(20)
  assert.equal(harness.render().epubPage, 19)
  assert.equal(harness.html.scrollLeft, 19 * harness.metrics.stride)
})

test('epub_step_still_turns_one_page', () => {
  const harness = createHarness()
  const pager = harness.measure()
  pager.goToEpubPage(20)
  harness.render().goEpubPage(-1)
  assert.equal(harness.render().epubPage, 18)
  assert.equal(harness.html.scrollLeft, 18 * harness.metrics.stride)
})
