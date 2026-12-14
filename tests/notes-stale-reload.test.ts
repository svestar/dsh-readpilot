import test from 'node:test'
import assert from 'node:assert/strict'
import { useNotes } from '../src/client/modules/notes/use-notes.ts'
import { bindSearchRuntime } from './support/search-runtime.ts'

test('stale_notes_reload_does_not_replace_the_current_book', async () => {
  const host = globalThis as any
  const previousWindow = host.window
  host.window = { addEventListener() {}, removeEventListener() {} }
  try {
    const runtime = bindSearchRuntime()
    const calls: string[] = []
    const call = async (endpoint: string) => {
      calls.push(endpoint)
      return endpoint === 'notes.list' ? { notes: [] } : {}
    }
    const common = {
      call,
      t: (key: string) => key,
      activeChapterId: 'c1',
      visual: null,
      pageView: null,
      pageViews: [],
      palette: {},
      fontSize: 14,
      paged: false,
      layout: 'single',
      contentRef: { current: null },
      epubFrameRef: { current: null },
      epubReady: 0,
      selection: null,
      setSelection: () => {},
      selectChapter: async () => true,
    } as any
    const screenA = {
      kind: 'book',
      detail: { book: { id: 'book-a' } },
      content: { chapterId: 'c1', title: 'A', blocks: [] },
    } as any
    const screenB = {
      kind: 'book',
      detail: { book: { id: 'book-b' } },
      content: { chapterId: 'c1', title: 'B', blocks: [] },
    } as any

    const first = runtime.render(() => useNotes({ ...common, screen: screenA, activeBookId: 'book-a' }))
    runtime.render(() => useNotes({ ...common, screen: screenB, activeBookId: 'book-b' }))
    calls.length = 0
    await first.loadNotes()
    assert.deepEqual(calls, [], '旧书反馈闭包不应重新请求并覆盖当前书笔记')
  } finally {
    if (previousWindow === undefined) delete host.window
    else host.window = previousWindow
  }
})
