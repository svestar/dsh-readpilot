import test from 'node:test'
import assert from 'node:assert/strict'
import { bindRuntime } from '../src/client/runtime.ts'
import { useLongNotes } from '../src/client/modules/notes/use-long-notes.ts'
import { buildNoteResource, parseNoteResource } from '../src/client/modules/notes/note-resource.ts'

function createHookRuntime() {
  const states: any[] = []
  const refs: any[] = []
  const callbacks = new Map<number, { callback: (...args: any[]) => any; deps?: readonly unknown[] }>()
  const memos = new Map<number, { deps?: readonly unknown[]; value: any }>()
  const effectDeps = new Map<number, readonly unknown[] | undefined>()
  const cleanups = new Map<number, () => void>()
  let cursor = 0
  let pending: Array<{ slot: number; run: () => void | (() => void); deps?: readonly unknown[] }> = []
  const sameDeps = (previous: readonly unknown[] | undefined, next: readonly unknown[] | undefined) =>
    previous !== undefined && next !== undefined && previous.length === next.length
    && previous.every((item, index) => Object.is(item, next[index]))
  const React = {
    createElement() { return null },
    useState(initial: any) {
      const slot = cursor++
      if (!(slot in states)) states[slot] = typeof initial === 'function' ? initial() : initial
      return [states[slot], (value: any) => {
        states[slot] = typeof value === 'function' ? value(states[slot]) : value
      }]
    },
    useRef(initial: any) {
      const slot = cursor++
      refs[slot] ??= { current: initial }
      return refs[slot]
    },
    useCallback(callback: any, deps?: readonly unknown[]) {
      const slot = cursor++
      const previous = callbacks.get(slot)
      if (previous && sameDeps(previous.deps, deps)) return previous.callback
      callbacks.set(slot, { callback, deps })
      return callback
    },
    useMemo(factory: any, deps?: readonly unknown[]) {
      const slot = cursor++
      const previous = memos.get(slot)
      if (previous && sameDeps(previous.deps, deps)) return previous.value
      const value = factory()
      memos.set(slot, { deps, value })
      return value
    },
    useEffect(run: any, deps?: readonly unknown[]) {
      pending.push({ slot: cursor++, run, deps })
    },
  }
  bindRuntime((name: string) => {
    if (name === 'react') return React
    if (name === 'react-dom') return { createPortal: (node: any) => node }
    if (name === '@deepseek-ai/dsh-client-ui-primitives/client') {
      return { Modal: 'Modal', Tooltip: 'Tooltip', Toast: 'Toast' }
    }
    throw new Error(`unexpected require: ${name}`)
  })
  return {
    render<T>(hook: () => T): T {
      cursor = 0
      pending = []
      const value = hook()
      for (const effect of pending) {
        const previous = effectDeps.get(effect.slot)
        if (sameDeps(previous, effect.deps)) continue
        cleanups.get(effect.slot)?.()
        const cleanup = effect.run()
        if (typeof cleanup === 'function') cleanups.set(effect.slot, cleanup)
        else cleanups.delete(effect.slot)
        effectDeps.set(effect.slot, effect.deps)
      }
      return value
    },
  }
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0))
const tr = (key: string) => key

function longNote(hash: string, size: number) {
  return {
    id: 'note-1',
    kind: 'topic',
    title: '笔记',
    bookId: 'book-a',
    fileName: 'note-1.md',
    path: 'notes/book-a/note-1.md',
    size,
    hash,
    createdAt: 1,
    updatedAt: 10,
  }
}

test('long_notes_refresh_updates_size_and_hash', async t => {
  const host = globalThis as any
  const previousWindow = host.window
  const listeners = new Set<() => void>()
  host.window = {
    addEventListener(type: string, listener: () => void) {
      if (type === 'focus') listeners.add(listener)
    },
    removeEventListener(type: string, listener: () => void) {
      if (type === 'focus') listeners.delete(listener)
    },
    setInterval: () => 0,
    clearInterval: () => {},
  }
  t.after(() => {
    if (previousWindow === undefined) delete host.window
    else host.window = previousWindow
  })
  const runtime = createHookRuntime()
  let list = [longNote('hash-1', 10)]
  const call = (async (endpoint: string) => {
    if (endpoint === 'noteFiles.list') return { notes: list }
    throw new Error(`unexpected ${endpoint}`)
  }) as any
  const options = { call, t: tr, activeBookId: 'book-a', notesTabActive: true, draftWatch: false }

  runtime.render(() => useLongNotes(options))
  await flush()
  const loaded = runtime.render(() => useLongNotes(options))
  assert.equal(loaded.notes[0].hash, 'hash-1')

  list = [longNote('hash-2', 20)]
  for (const listener of [...listeners]) listener()
  await flush()
  const refreshed = runtime.render(() => useLongNotes(options))
  assert.equal(refreshed.notes[0].hash, 'hash-2')
  assert.equal(refreshed.notes[0].size, 20)
})

test('long_notes_focus_refresh_keeps_history_open', async t => {
  const host = globalThis as any
  const previousWindow = host.window
  const listeners = new Set<() => void>()
  host.window = {
    addEventListener(type: string, listener: () => void) {
      if (type === 'focus') listeners.add(listener)
    },
    removeEventListener(type: string, listener: () => void) {
      if (type === 'focus') listeners.delete(listener)
    },
    setInterval: () => 0,
    clearInterval: () => {},
  }
  t.after(() => {
    if (previousWindow === undefined) delete host.window
    else host.window = previousWindow
  })
  const runtime = createHookRuntime()
  const note = longNote('hash-1', 10)
  let body = '旧正文'
  const historyEntries = [{ id: '1700000000000-abcdef.md', createdAt: 1700000000000, characters: 3 }]
  const call = (async (endpoint: string) => {
    if (endpoint === 'noteFiles.list') return { notes: [note] }
    if (endpoint === 'noteFiles.read') return { note, body, hash: `hash-${body}` }
    if (endpoint === 'noteFiles.history') return { history: historyEntries }
    throw new Error(`unexpected ${endpoint}`)
  }) as any
  const options = { call, t: tr, activeBookId: 'book-a', notesTabActive: false, draftWatch: false }

  runtime.render(() => useLongNotes(options))
  await flush()
  let state = runtime.render(() => useLongNotes(options))
  await state.open(note)
  state = runtime.render(() => useLongNotes(options))
  assert.equal(state.active?.body, '旧正文')
  state.toggleHistory()
  await flush()
  state = runtime.render(() => useLongNotes(options))
  assert.equal(state.historyOpen, true)
  assert.equal(state.history.length, 1)

  body = '新正文'
  for (const listener of [...listeners]) listener()
  await flush()
  state = runtime.render(() => useLongNotes(options))
  assert.equal(state.active?.body, '新正文')
  assert.equal(state.historyOpen, true)
  assert.equal(state.history.length, 1)
})

test('note_resource_roundtrips_book_and_note', () => {
  const address = buildNoteResource('b1', 'note-1')
  assert.equal(address, 'dsh-resource://dsh-readpilot-note/b1/note-1')
  assert.deepEqual(parseNoteResource(address), { bookId: 'b1', noteId: 'note-1' })
})

test('note_resource_rejects_other_shapes', () => {
  assert.equal(parseNoteResource('dsh-resource://other/b1/note-1'), null)
  assert.equal(parseNoteResource('dsh-resource://dsh-readpilot-note/b1'), null)
  assert.equal(parseNoteResource('dsh-resource://dsh-readpilot-note/b1/n1/extra'), null)
  assert.equal(parseNoteResource('https://example.com'), null)
  assert.equal(parseNoteResource(''), null)
})
