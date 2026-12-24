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

/** BUG-380：切书后到达的旧章响应不能重新打开旧书选区编辑器，更不能写进新书。 */
test('stale_open_note_editor_is_discarded_after_switching_book', async () => {
  const host = globalThis as any
  const previousWindow = host.window
  const previousRaf = host.requestAnimationFrame
  host.window = {
    addEventListener() {}, removeEventListener() {},
    getSelection: () => ({ removeAllRanges() {} }),
  }
  host.requestAnimationFrame = () => 0
  try {
    const runtime = bindSearchRuntime()
    const calls: Array<[string, any]> = []
    let resolveChapter!: (value: any) => void
    const chapter = new Promise(resolve => { resolveChapter = resolve })
    const call = async (endpoint: string, payload: any) => {
      calls.push([endpoint, payload])
      if (endpoint === 'notes.list') return { notes: [] }
      if (endpoint === 'chapter') return chapter
      if (endpoint === 'notes.add') return { note: { id: 'note-must-not-exist' } }
      return {}
    }
    let bookId = 'book-a'
    let screen: any = {
      kind: 'book',
      detail: { book: { id: bookId } },
      content: { chapterId: 'c1', title: 'A 当前章', blocks: [{ type: 'p', text: 'A 正文' }] },
    }
    let selection: any = { text: '旧书引文', chapterId: 'c2', blockIndex: 0, offset: 0 }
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
      setSelection: () => {},
      selectChapter: async () => true,
    } as any
    let view = runtime.render(() => useNotes({ ...common, screen, activeBookId: bookId, selection }))
    const pending = view.openNoteEditor()
    assert.deepEqual(calls.find(([endpoint]) => endpoint === 'chapter')?.[1], {
      bookId: 'book-a', chapterId: 'c2',
    })

    bookId = 'book-b'
    screen = {
      kind: 'book',
      detail: { book: { id: bookId } },
      content: { chapterId: 'c1', title: 'B 当前章', blocks: [{ type: 'p', text: 'B 正文' }] },
    }
    selection = null
    view = runtime.render(() => useNotes({ ...common, screen, activeBookId: bookId, selection }))
    assert.equal(view.noteEditor, null)

    resolveChapter({
      chapterId: 'c2',
      title: 'A 远端章',
      blocks: [{ type: 'p', text: '旧书引文和上下文' }],
    })
    await pending
    view = runtime.render(() => useNotes({ ...common, screen, activeBookId: bookId, selection }))
    assert.equal(view.noteEditor, null, '旧书选区不能落到 B 的编辑状态')
    assert.equal(calls.some(([endpoint]) => endpoint === 'notes.add'), false)
  } finally {
    if (previousWindow === undefined) delete host.window
    else host.window = previousWindow
    if (previousRaf === undefined) delete host.requestAnimationFrame
    else host.requestAnimationFrame = previousRaf
  }
})
