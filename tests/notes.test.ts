import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createNotesStore, notesPath } from '../src/host/modules/notes/store.ts'
import { bindRuntime } from '../src/client/runtime.ts'
import { NotesBody } from '../src/client/modules/notes/NotesBodyView.ts'
import { collectNodes } from './support/search-runtime.ts'

async function tempStore(t: any) {
  const dataDir = await mkdtemp(join(tmpdir(), 'dsh-readpilot-notes-'))
  t.after(() => rm(dataDir, { recursive: true, force: true }))
  return { dataDir, store: createNotesStore(dataDir) }
}

function sample(overrides: Record<string, any> = {}) {
  return {
    chapterId: 'chapter-1',
    blockIndex: 2,
    offset: 10,
    quote: 'quoted text',
    note: 'my note',
    ...overrides,
  }
}

test('summary_filters_kind_and_reports_total', async t => {
  const { store } = await tempStore(t)
  await store.add('book-summary', sample({ quote: 'q1', note: 'n1' }))
  await store.add('book-summary', sample({ quote: 'q2', note: '' }))
  await store.add('book-summary', sample({ kind: 'bookmark', quote: '', note: '第 1 页' }))

  const summary = await store.summary('book-summary', { limit: 1, kind: 'annotation' })
  assert.equal(summary.total, 2)
  assert.equal(summary.items.length, 1)
  assert.equal(summary.items[0].kind, 'annotation')
  const all = await store.summary('book-summary')
  assert.equal(all.total, 3)
  assert.equal(all.items.length, 3)
})

test('add_creates_record_on_disk', async t => {
  const { dataDir, store } = await tempStore(t)
  const created = await store.add('book-a', sample())

  assert.match(created.id, /^note-[0-9a-z]+-[0-9a-f]+$/)
  assert.equal(created.bookId, 'book-a')
  assert.equal(created.chapterId, 'chapter-1')
  assert.equal(created.blockIndex, 2)
  assert.equal(created.offset, 10)
  assert.equal(created.quote, 'quoted text')
  assert.equal(created.note, 'my note')
  assert.equal(created.createdAt, created.updatedAt)

  assert.equal(notesPath(dataDir, 'book-a'), join(dataDir, 'notes', 'book-a.json'))
  const stored = JSON.parse(await readFile(notesPath(dataDir, 'book-a'), 'utf8'))
  assert.deepEqual(stored, [created])
})

test('list_returns_newest_first', async t => {
  const { store } = await tempStore(t)
  const first = await store.add('book-a', sample({ note: 'first' }))
  const second = await store.add('book-a', sample({ note: 'second' }))
  const third = await store.add('book-a', sample({ note: 'third' }))

  const notes = await store.list('book-a')
  assert.deepEqual(notes.map(note => note.id), [third.id, second.id, first.id])
})

test('list_is_empty_when_file_missing', async t => {
  const { store } = await tempStore(t)
  assert.deepEqual(await store.list('book-a'), [])
})

test('update_changes_note_and_quote_only', async t => {
  const { store } = await tempStore(t)
  const created = await store.add('book-a', sample())

  const updated = await store.update('book-a', created.id, { note: 'edited', quote: 'new quote' })
  assert.equal(updated.note, 'edited')
  assert.equal(updated.quote, 'new quote')
  assert.equal(updated.createdAt, created.createdAt)
  assert.ok(updated.updatedAt >= created.updatedAt)

  const [stored] = await store.list('book-a')
  assert.deepEqual(stored, updated)

  await assert.rejects(
    store.update('book-a', created.id, { chapterId: 'chapter-2' } as any),
    /patch may only update note or quote/,
  )
  await assert.rejects(store.update('book-a', created.id, { note: 'x'.repeat(4001) }), /note/)
  await assert.rejects(store.update('book-a', created.id, {}), /patch must update note or quote/)
  await assert.rejects(store.update('book-a', 'note-missing', { note: 'x' }), /note not found/)
})

test('remove_deletes_record_and_reports_result', async t => {
  const { store } = await tempStore(t)
  const removed = await store.add('book-a', sample({ note: 'remove me' }))
  const kept = await store.add('book-a', sample({ note: 'keep me' }))

  assert.equal(await store.remove('book-a', removed.id), true)
  assert.equal(await store.remove('book-a', removed.id), false)

  const notes = await store.list('book-a')
  assert.deepEqual(notes.map(note => note.id), [kept.id])
})

test('books_are_isolated', async t => {
  const { store } = await tempStore(t)
  await store.add('book-a', sample({ note: 'a' }))
  await store.add('book-b', sample({ note: 'b' }))

  assert.deepEqual((await store.list('book-a')).map(note => note.note), ['a'])
  assert.deepEqual((await store.list('book-b')).map(note => note.note), ['b'])
  assert.deepEqual(await store.list('book-c'), [])
})

test('invalid_book_id_is_rejected', async t => {
  const { dataDir, store } = await tempStore(t)
  const invalid = ['', '../escape', 'a/b', 'a\\b', 'a'.repeat(65), 'book.id', 'book id']

  for (const bookId of invalid) {
    assert.throws(() => notesPath(dataDir, bookId), /bookId/)
    await assert.rejects(store.list(bookId), /bookId/)
    await assert.rejects(store.add(bookId, sample()), /bookId/)
    await assert.rejects(store.update(bookId, 'note-x', { note: 'x' }), /bookId/)
    await assert.rejects(store.remove(bookId, 'note-x'), /bookId/)
  }
})

test('invalid_note_fields_are_rejected', async t => {
  const { store } = await tempStore(t)

  await assert.rejects(store.add('book-a'), /note input is required/)
  await assert.rejects(store.add('book-a', sample({ chapterId: '' })), /chapterId/)
  await assert.rejects(store.add('book-a', sample({ chapterId: '   ' })), /chapterId/)
  await assert.rejects(store.add('book-a', sample({ blockIndex: -1 })), /blockIndex/)
  await assert.rejects(store.add('book-a', sample({ blockIndex: 1.5 })), /blockIndex/)
  await assert.rejects(store.add('book-a', sample({ offset: -1 })), /offset/)
  await assert.rejects(store.add('book-a', sample({ offset: '0' })), /offset/)
  await assert.rejects(store.add('book-a', sample({ quote: 'x'.repeat(4001) })), /quote/)
  await assert.rejects(store.add('book-a', sample({ note: 'x'.repeat(4001) })), /note/)
})

test('data_survives_store_recreation', async t => {
  const { dataDir, store } = await tempStore(t)
  const created = await store.add('book-a', sample())

  const reopened = createNotesStore(dataDir)
  const notes = await reopened.list('book-a')
  assert.deepEqual(notes.map(note => note.id), [created.id])
})
test('concurrent_adds_keep_every_note', async t => {
  const { store } = await tempStore(t)
  await Promise.all(Array.from({ length: 5 }, (_, index) => store.add('book-a', sample({ note: `note-${index}` }))))
  const notes = await store.list('book-a')
  assert.equal(notes.length, 5)
  assert.deepEqual(notes.map(note => note.note).sort(), ['note-0', 'note-1', 'note-2', 'note-3', 'note-4'])
})
function renderNotesBody(annotations: any[], bookmarks: any[]) {
  const React = {
    createElement(type: any, props: any, ...children: any[]) {
      return { type, props: props ?? {}, children }
    },
    useState(initial: any) { return [typeof initial === 'function' ? initial() : initial, () => {}] },
    useRef() { return { current: null } },
    useCallback(callback: any) { return callback },
    useMemo(factory: any) { return factory() },
    useEffect() {},
  }
  bindRuntime((name: string) => {
    if (name === 'react') return React
    if (name === 'react-dom') return { createPortal: (node: any) => node }
    if (name === '@deepseek-ai/dsh-client-ui-primitives/client') {
      return { Modal: 'Modal', Tooltip: 'Tooltip', Toast: 'Toast', MarkdownText: 'MarkdownText' }
    }
    if (name === '@tanstack/react-virtual') {
      return {
        useVirtualizer: (options: any) => ({
          getTotalSize: () => options.count * 76,
          getVirtualItems: () => Array.from({ length: options.count }, (_, index) => ({ index, start: index * 76 })),
          measureElement: () => {},
        }),
      }
    }
    throw new Error(`unexpected require: ${name}`)
  })
  const screen = {
    kind: 'book',
    detail: { book: { format: 'txt' }, toc: [{ id: 'c1', title: '第一章' }] },
    content: { chapterId: 'c1', title: '第一章', blocks: [] },
  }
  return collectNodes(NotesBody({
    t: (key: string) => key,
    notesError: '',
    notesLoading: false,
    annotations,
    bookmarks,
    screen: screen as any,
    openNote: () => {},
    noteDeletingId: null,
    deleteNote: () => {},
  }))
}

function textOf(node: any): string {
  if (node == null) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  return textOf(node.children)
}

test('notes_body_bookmark_title_prefers_custom_label', () => {
  const target = {
    id: 'b1',
    bookId: 'book-a',
    kind: 'bookmark',
    chapterId: 'c1',
    blockIndex: 0,
    offset: 0,
    quote: '',
    note: '自定义标签',
    annotation: '',
    color: 'yellow',
    createdAt: 1,
    updatedAt: 1,
  }
  const fillers = Array.from({ length: 40 }, (_, index) => ({ ...target, id: `b-filler-${index}`, note: '' }))
  for (const bookmarks of [[target], [target, ...fillers]]) {
    const nodes = renderNotesBody([], bookmarks)
    const rows = nodes.filter(node => String(node.props?.className ?? '').includes('dsh-readpilot-mark-bookmark'))
    const custom = rows.find(row => textOf(row).includes('自定义标签'))
    assert.ok(custom, `书签应显示自定义标签，rows=${rows.length}`)
    assert.equal(textOf(custom).includes('第一章'), false)
  }
})

test('notes_body_shows_unresolved_chapter_label', () => {
  const annotation = {
    id: 'n1', bookId: 'book-a', kind: 'annotation', chapterId: 'c1', blockIndex: 0, offset: 0,
    quote: '引文', note: '', annotation: '', color: 'yellow', createdAt: 1, updatedAt: 1,
    chapterUnresolved: true,
  }
  const nodes = renderNotesBody([annotation], [])
  assert.ok(textOf(nodes).includes('noteChapterUnresolvedShort'), '无法对应的批注不显示同 id 新章节标题')
  assert.equal(textOf(nodes).includes('第一章'), false)
})

test('bookmark_update_keeps_label_nonempty', async t => {
  const { store } = await tempStore(t)
  const bookmark = await store.add('book-a', sample({ kind: 'bookmark', quote: '', note: '第一章' }))
  for (const note of ['', '   ', '\n\t']) {
    await assert.rejects(() => store.update('book-a', bookmark.id, { note }),
      (error: any) => error.code === 'invalid-note' && /bookmark label/.test(error.message))
  }
  assert.equal((await store.list('book-a'))[0].note, '第一章')
  const highlight = await store.add('book-a', sample({ note: '' }))
  assert.equal((await store.update('book-a', highlight.id, { note: '' })).note, '')
})

test('canonical_anchor_fields_persist', async t => {
  const { store } = await tempStore(t)
  const created = await store.add('book-a', sample({ start: 3, end: 9, blockHash: 'blockhash' }))
  assert.equal(created.start, 3)
  assert.equal(created.end, 9)
  assert.equal(created.blockHash, 'blockhash')
  const list = await store.list('book-a')
  assert.equal(list[0].start, 3)
  assert.equal(list[0].blockHash, 'blockhash')
})
