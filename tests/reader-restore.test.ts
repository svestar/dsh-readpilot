import test from 'node:test'
import assert from 'node:assert/strict'
import { bindRuntime } from '../src/client/runtime.ts'
import {
  restoreReaderPdfPage,
  setReaderPdfPageRestore,
} from '../src/client/modules/reader/screen.ts'
import { useReaderSync } from '../src/client/modules/reader/use-reader-sync.ts'

/** 最小 React harness：只为让同步 hook 的 ref 与 effect 跑起来。 */
function createSyncHarness(openResult: any) {
  const refs: any[] = []
  let effects: Array<() => void | (() => void)> = []
  let hookIndex = 0
  const React = {
    createElement: () => null,
    useRef(initial: any) {
      const index = hookIndex++
      refs[index] ??= { current: initial }
      return refs[index]
    },
    useState: (initial: any) => [initial, () => {}],
    useCallback: (callback: any) => callback,
    useMemo: (factory: any) => factory(),
    useEffect(effect: () => void | (() => void)) { effects.push(effect) },
    useSyncExternalStore: (_subscribe: any, getSnapshot: any) => getSnapshot(),
    Component: class {},
  }
  bindRuntime((name: string) => {
    if (name === 'react') return React
    if (name === 'react-dom') return { createPortal: (node: any) => node }
    if (name === '@deepseek-ai/dsh-client-ui-primitives/client') return { Modal: 'Modal', Tooltip: 'Tooltip', Toast: 'Toast', MarkdownText: 'MarkdownText' }
    throw new Error(`unexpected require: ${name}`)
  })
  const previousWindow = (globalThis as any).window
  ;(globalThis as any).window = { addEventListener() {}, removeEventListener() {}, localStorage: { getItem: () => null } }
  return {
    /** 面板一挂载就是激活态，同步层会立刻按宿主进度刷新。 */
    async refresh() {
      hookIndex = 0
      effects = []
      useReaderSync({
        runtime: { layout: { panelInfo: { subscribe: () => () => {}, getSnapshot: () => ({ activePanelId: 'dsh-readpilot' }) } } },
        call: async (endpoint: string) => (endpoint === 'open' ? openResult : {}),
        screen: {
          kind: 'book',
          detail: { book: { id: 'b1' }, toc: [{ id: 'scan', page: 1 }] },
          content: { chapterId: 'scan', title: '扫描版', blocks: [] },
        },
        selectChapter: async () => true,
        setReadingAnchor: () => {},
        anchorTokenRef: { current: 0 },
        progressSkipRef: { current: false },
      } as any)
      for (const effect of effects) effect()
      await new Promise(resolve => setImmediate(resolve))
    },
    restore() {
      if (previousWindow === undefined) delete (globalThis as any).window
      else (globalThis as any).window = previousWindow
    },
  }
}

test('reader_sync_restores_pdf_page_from_host_progress', async () => {
  const harness = createSyncHarness({ progress: { chapterId: 'scan', percent: 1 }, pageCount: 406 })
  let visual: any = { kind: 'pdf', page: 1, scale: 1.5 }
  const cleanup = setReaderPdfPageRestore('b1', (value: any) => {
    visual = typeof value === 'function' ? value(visual) : value
  })
  try {
    await harness.refresh()
    assert.deepEqual(visual, { kind: 'pdf', page: 5, scale: 1.5 })
    // 换书或注销入口后不再改动视觉页。
    restoreReaderPdfPage('b2', 9)
    cleanup()
    restoreReaderPdfPage('b1', 9)
    assert.deepEqual(visual, { kind: 'pdf', page: 5, scale: 1.5 })
  } finally {
    harness.restore()
  }
})

test('reader_sync_keeps_chapter_page_without_page_count', async () => {
  const harness = createSyncHarness({ progress: { chapterId: 'scan', percent: 1 } })
  let visual: any = { kind: 'pdf', page: 3, scale: 1.5 }
  const cleanup = setReaderPdfPageRestore('b1', (value: any) => {
    visual = typeof value === 'function' ? value(visual) : value
  })
  try {
    await harness.refresh()
    assert.deepEqual(visual, { kind: 'pdf', page: 3, scale: 1.5 })
  } finally {
    cleanup()
    harness.restore()
  }
})
