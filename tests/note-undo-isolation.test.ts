import test from 'node:test'
import assert from 'node:assert/strict'
import { useNotes } from '../src/client/modules/notes/use-notes.ts'
import { clearFeedback, getFeedback } from '../src/client/modules/common/feedback.ts'
import { createHarness, installGlobals, settle } from './support/hook-harness.ts'

function bookScreen(bookId: string) {
  return {
    kind: 'book',
    detail: {
      book: { id: bookId, title: bookId, format: 'txt' },
      supported: true,
      toc: [{ id: 'c1', title: '一', chars: 2 }],
      progress: null,
    },
    content: { chapterId: 'c1', title: '一', blocks: [{ type: 'p', text: '正文' }] },
  } as any
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}

function install() {
  const globals = installGlobals()
  const host = globalThis as any
  host.window.getSelection = () => ({ removeAllRanges() {} })
  return globals
}

function createNotesHarness(
  state: { screen: any; activeBookId: string | null; selection?: any },
  call: any,
  harness: ReturnType<typeof createHarness>,
) {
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
  return () => harness.mount(() => useNotes({
    ...common,
    screen: state.screen,
    activeBookId: state.activeBookId,
    selection: state.selection ?? null,
  }))
}

const noteRecord = {
  id: 'note-delete', bookId: 'book-a', kind: 'annotation', color: 'yellow',
  chapterId: 'c1', blockIndex: 0, offset: 0, quote: '正文', note: '', annotation: '',
} as any

test('note_add_undo_toast_is_dismissed_on_book_switch_library_and_unmount', async t => {
  clearFeedback()
  const globals = install()
  t.after(() => globals.restore())
  for (const transition of ['book', 'library', 'unmount'] as const) {
    clearFeedback()
    const harness = createHarness()
    const state: any = { screen: bookScreen('book-a'), activeBookId: 'book-a', selection: { text: '正文', blockIndex: 0, offset: 0 } }
    const calls: Array<[string, any]> = []
    const call = async (endpoint: string, payload: any) => {
      calls.push([endpoint, payload])
      if (endpoint === 'notes.list') return { notes: [] }
      if (endpoint === 'notes.add') return { note: { id: 'note-new' } }
      return {}
    }
    try {
      let view = createNotesHarness(state, call, harness)()
      await settle()
      await view.addHighlight('yellow')
      assert.equal(getFeedback().length, 1, `${transition}: 新增成功后显示撤销 toast`)
      assert.match(getFeedback()[0].message, /highlightAdded/)
      if (transition === 'book') { state.screen = bookScreen('book-b'); state.activeBookId = 'book-b'; state.selection = null }
      if (transition === 'library') { state.screen = { kind: 'library' }; state.activeBookId = null; state.selection = null }
      if (transition === 'unmount') { harness.cleanup(); state.activeBookId = null }
      if (transition !== 'unmount') {
        view = createNotesHarness(state, call, harness)()
        await settle()
      }
      assert.equal(getFeedback().length, 0, `${transition}: 切书/书库/卸载后旧新增 toast 必须撤下`)
    } finally {
      harness.cleanup()
    }
  }
})

test('note_delete_undo_toast_is_dismissed_on_book_switch_library_and_unmount', async t => {
  clearFeedback()
  const globals = install()
  t.after(() => globals.restore())
  for (const transition of ['book', 'library', 'unmount'] as const) {
    clearFeedback()
    const harness = createHarness()
    const state: any = { screen: bookScreen('book-a'), activeBookId: 'book-a' }
    const calls: Array<[string, any]> = []
    const call = async (endpoint: string, payload: any) => {
      calls.push([endpoint, payload])
      if (endpoint === 'notes.list') return { notes: [] }
      return {}
    }
    try {
      let view = createNotesHarness(state, call, harness)()
      await settle()
      await view.deleteNote(noteRecord)
      assert.equal(getFeedback().length, 1, `${transition}: 删除成功后显示撤销 toast`)
      assert.match(getFeedback()[0].message, /noteDeleted/)
      if (transition === 'book') { state.screen = bookScreen('book-b'); state.activeBookId = 'book-b' }
      if (transition === 'library') { state.screen = { kind: 'library' }; state.activeBookId = null }
      if (transition === 'unmount') { harness.cleanup(); state.activeBookId = null }
      if (transition !== 'unmount') {
        view = createNotesHarness(state, call, harness)()
        await settle()
      }
      assert.equal(getFeedback().length, 0, `${transition}: 切书/书库/卸载后旧删除 toast 必须撤下`)
    } finally {
      harness.cleanup()
    }
  }
})

test('note_undo_actions_recheck_owner_and_generation_before_rpc', async t => {
  clearFeedback()
  const globals = install()
  t.after(() => globals.restore())
  for (const kind of ['add', 'delete'] as const) {
    for (const transition of ['book', 'library', 'unmount', 'roundtrip'] as const) {
      clearFeedback()
      const harness = createHarness()
      const state: any = { screen: bookScreen('book-a'), activeBookId: 'book-a', selection: { text: '正文', blockIndex: 0, offset: 0 } }
      const calls: Array<[string, any]> = []
      const call = async (endpoint: string, payload: any) => {
        calls.push([endpoint, payload])
        if (endpoint === 'notes.list') return { notes: [] }
        if (endpoint === 'notes.add') return { note: { id: 'note-new' } }
        return {}
      }
      try {
        let view = createNotesHarness(state, call, harness)()
        await settle()
        if (kind === 'add') await view.addHighlight('yellow')
        else await view.deleteNote(noteRecord)
        const action = getFeedback()[0]?.action
        assert.ok(action, `${kind}/${transition}: 需要已显示的撤销动作`)
        if (transition === 'book') { state.screen = bookScreen('book-b'); state.activeBookId = 'book-b'; state.selection = null; createNotesHarness(state, call, harness)() }
        if (transition === 'library') { state.screen = { kind: 'library' }; state.activeBookId = null; state.selection = null; createNotesHarness(state, call, harness)() }
        if (transition === 'roundtrip') {
          state.screen = bookScreen('book-b'); state.activeBookId = 'book-b'; state.selection = null; createNotesHarness(state, call, harness)()
          state.screen = bookScreen('book-a'); state.activeBookId = 'book-a'; state.selection = null; createNotesHarness(state, call, harness)()
        }
        if (transition === 'unmount') harness.cleanup()
        await settle()
        const before = calls.length
        await action.run()
        assert.deepEqual(calls.slice(before), [], `${kind}/${transition}: 旧 toast 动作不得再调用 notes.add/notes.delete 或 reload`)
      } finally {
        harness.cleanup()
      }
    }
  }
})

test('note_late_add_and_delete_success_do_not_show_old_book_toast', async t => {
  clearFeedback()
  const globals = install()
  t.after(() => globals.restore())
  for (const kind of ['add', 'delete'] as const) {
    clearFeedback()
    const harness = createHarness()
    const state: any = { screen: bookScreen('book-a'), activeBookId: 'book-a', selection: { text: '正文', blockIndex: 0, offset: 0 } }
    const pending = deferred<any>()
    const calls: Array<[string, any]> = []
    const call = async (endpoint: string, payload: any) => {
      calls.push([endpoint, payload])
      if (endpoint === 'notes.list') return { notes: [] }
      if (endpoint === 'notes.add') return kind === 'add' ? pending.promise : { note: { id: 'note-new' } }
      if (endpoint === 'notes.delete') return kind === 'delete' ? pending.promise : {}
      return {}
    }
    try {
      let view = createNotesHarness(state, call, harness)()
      await settle()
      const operation = kind === 'add' ? view.addHighlight('yellow') : view.deleteNote(noteRecord)
      state.screen = bookScreen('book-b'); state.activeBookId = 'book-b'; state.selection = null
      createNotesHarness(state, call, harness)()
      pending.resolve(kind === 'add' ? { note: { id: 'note-new' } } : {})
      await operation
      await settle()
      assert.equal(getFeedback().length, 0, `${kind}: 旧书迟到成功不得在新书弹出可撤销 toast`)
    } finally {
      harness.cleanup()
    }
  }
})
