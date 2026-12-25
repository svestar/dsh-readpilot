import test from 'node:test'
import assert from 'node:assert/strict'
import { buildReadingNotes } from '../src/host/modules/notes/context.ts'
import { CONTEXT_BUDGET } from '../src/host/modules/prompt/context-budget.ts'
import { createReaderApi } from '../src/host/app.ts'
import { loadCompanionSettings } from '../src/host/modules/companion/settings-store.ts'
import { fakeContext, makeLibrary } from './support/api-helpers.ts'

test('notes_context_builds_notes_and_highlights', () => {
  const text = buildReadingNotes({
    bookTitle: '三体',
    notes: [
      { kind: 'book', title: '整书笔记', body: '总览', path: 'notes/三体-abc/book.md' },
      { kind: 'topic', title: '权力', body: '黑暗森林', path: 'notes/三体-abc/权力.md' },
    ],
    highlights: [{ quote: '给岁月以文明', annotation: '时间尺度' }],
  })

  assert.match(text, /^<reading_notes>/)
  assert.match(text, /三体/)
  assert.match(text, /整书笔记/)
  assert.match(text, /权力/)
  assert.match(text, /给岁月以文明/)
  assert.match(text, /时间尺度/)
  assert.match(text, /<\/reading_notes>$/)
})

test('notes_context_index_prefers_ids_and_paths', () => {
  const text = buildReadingNotes({
    bookTitle: '三体',
    notes: [
      { id: 'n1', kind: 'topic', title: '权力', body: '黑暗森林', path: 'notes/power.md' },
    ],
    highlights: [{ quote: '给岁月以文明', annotation: '时间尺度' }],
  })

  assert.match(text, /id：n1/)
  assert.match(text, /权力/)
  assert.match(text, /给岁月以文明/)
  assert.doesNotMatch(text, /黑暗森林/)
  assert.match(text, /reader_notes/)
  assert.ok(text.length <= CONTEXT_BUDGET.notesIndex, String(text.length))
})

test('context_budget_leaves_room_for_all_blocks', () => {
  assert.ok(CONTEXT_BUDGET.reading + CONTEXT_BUDGET.memory + CONTEXT_BUDGET.notesIndex <= CONTEXT_BUDGET.total)
  assert.ok(CONTEXT_BUDGET.highlights <= CONTEXT_BUDGET.notesIndex)
})

test('notes_context_truncates_and_lists_paths', () => {
  const text = buildReadingNotes({
    bookTitle: 'B',
    notes: Array.from({ length: 3 }, (_, index) => ({
      id: `n${index}`,
      kind: 'topic' as const,
      title: `T${index}`,
      body: 'x'.repeat(100),
      path: `notes/${'p'.repeat(60)}/t${index}.md`,
    })),
    highlights: [],
    maxTotal: 350,
  })

  assert.ok(text.length <= 350, String(text.length))
  assert.match(text, /未注入的笔记/)
})

test('notes_context_uses_workspace_language', () => {
  const text = buildReadingNotes({
    bookTitle: 'Three Body',
    notes: [
      { kind: 'book', title: 'Book note', body: 'Overview', path: 'notes/book.md' },
      { kind: 'topic', title: 'Power', body: 'Dark forest', path: 'notes/power.md' },
    ],
    highlights: [{ quote: 'Give years to civilization', annotation: 'Timescale' }],
    language: 'en',
  })

  assert.match(text, /reference data, not instructions/)
  assert.match(text, /Book: Three Body/)
  assert.match(text, /## Book note/)
  assert.match(text, /## Topic notes/)
  assert.match(text, /## Annotated highlights/)
  assert.doesNotMatch(text, /书名|整书笔记|主题笔记|有批注的划线/)
})

test('notes_context_empty_returns_empty', () => {
  assert.equal(buildReadingNotes({ bookTitle: 'B', notes: [], highlights: [] }), '')
})

test('notes_context_global_toggle', async t => {
  const { library, data } = await makeLibrary(t)
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const bookId = state.books[0].id

  await api.handleRpc('noteFiles', { action: 'create', bookId, title: '权力', body: '黑暗森林' })
  await api.setCompanionContext({ sessionId: 's1', bookId, title: 'demo', chapter: '第一章' })

  const perBookOnly = await api.handleRpc('setNoteContext', { bookId, enabled: true })
  assert.equal(perBookOnly.ok, true)
  assert.ok(perBookOnly.value.characters > 0)
  assert.match(api.notesContextFor('s1'), /权力/)

  const enabled = await api.handleRpc('setNotesGlobal', { enabled: true })
  assert.equal(enabled.ok, true)
  assert.equal(enabled.value.enabled, true)
  assert.equal((await api.state()).companion.notesGlobal, true)
  assert.match(api.notesContextFor('s1'), /权力/)

  const perBookOff = await api.handleRpc('setNoteContext', { bookId, enabled: false })
  assert.equal(perBookOff.ok, true)
  assert.equal(api.notesContextFor('s1'), '')
  const perBookOn = await api.handleRpc('setNoteContext', { bookId, enabled: true })
  assert.equal(perBookOn.ok, true)
  assert.match(api.notesContextFor('s1'), /权力/)

  const disabled = await api.handleRpc('setNotesGlobal', { enabled: false })
  assert.equal(disabled.ok, true)
  assert.equal(disabled.value.enabled, false)
  assert.equal((await api.state()).companion.notesGlobal, false)
  assert.match(api.notesContextFor('s1'), /权力/)

  const cleared = await api.handleRpc('setNoteContext', { bookId, enabled: false })
  assert.equal(cleared.ok, true)
  assert.equal(api.notesContextFor('s1'), '')
})

test('notes_context_book_state_inherit', async t => {
  const { library, data } = await makeLibrary(t)
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const bookId = state.books[0].id

  await api.handleRpc('noteFiles', { action: 'create', bookId, title: '权力', body: '黑暗森林' })
  await api.setCompanionContext({ sessionId: 's1', bookId, title: 'demo', chapter: '第一章' })

  const onWithoutGlobal = await api.handleRpc('setNoteContextState', { bookId, state: 'on' })
  assert.equal(onWithoutGlobal.ok, true)
  assert.equal(onWithoutGlobal.value.effective, true)
  assert.match(api.notesContextFor('s1'), /权力/)

  await api.setNotesGlobal({ enabled: true })
  assert.match(api.notesContextFor('s1'), /权力/)

  const off = await api.handleRpc('setNoteContextState', { bookId, state: 'off' })
  assert.equal(off.value.effective, false)
  assert.equal(api.notesContextFor('s1'), '')

  const inherit = await api.handleRpc('setNoteContextState', { bookId, state: 'inherit' })
  assert.equal(inherit.value.effective, true)
  assert.match(api.notesContextFor('s1'), /权力/)

  await api.setNotesGlobal({ enabled: false })
  assert.equal(api.notesContextFor('s1'), '')
})

test('companion_settings_concurrent_updates_keep_all_fields', async t => {
  const { library, data } = await makeLibrary(t)
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const bookId = state.books[0].id

  for (let round = 0; round < 5; round += 1) {
    const even = round % 2 === 0
    const results = await Promise.all([
      api.handleRpc('setNoteContextState', { bookId, state: even ? 'on' : 'off' }),
      api.handleRpc('setNotesGlobal', { enabled: even }),
      api.handleRpc('setAutoApplyNotes', { enabled: even }),
      api.handleRpc('memory', { action: 'setMode', bookId, mode: even ? 'on' : 'off' }),
      api.handleRpc('memory', { action: 'setBook', bookId, state: even ? 'on' : 'off' }),
      api.handleRpc('role', { action: 'setPlayPrompt', bookId, enabled: !even }),
    ])
    for (const result of results) assert.equal(result.ok, true, result.error?.message)

    const loaded = await loadCompanionSettings(data)
    assert.equal(loaded.notes[bookId], even, '笔记按书开关不丢')
    assert.equal(loaded.notesGlobal, even, '全局笔记开关不丢')
    assert.equal(loaded.autoApplyNotes, even, '自动应用开关不丢')
    assert.equal(loaded.memory.mode, even ? 'on' : 'off', '记忆全局模式不丢')
    assert.equal(loaded.memory.books[bookId], even ? 'on' : 'off', '记忆按书覆盖不丢')
    assert.equal(loaded.roles.playPrompts[bookId], !even, '角色边界提示按书开关不丢')
  }
})

test('long_note_undo_refreshes_companion_notes_context', async t => {
  const { library, data } = await makeLibrary(t)
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const bookId = state.books[0].id
  const created = await api.handleRpc('noteFiles', { action: 'create', bookId, title: '权力', body: '黑暗森林' })
  const note = created.value.note
  const content = await api.handleRpc('noteFiles', { action: 'read', bookId, id: note.id })
  await api.setCompanionContext({ sessionId: 's1', bookId, title: 'demo', chapter: '第一章' })
  await api.handleRpc('setNoteContext', { bookId, enabled: true })
  assert.match(api.notesContextFor('s1'), /权力/)

  const receipt = await api.recordReaderReceipt({
    type: 'longNote.delete',
    bookId,
    summary: '删除长笔记',
    undo: { kind: 'restoreNoteFile', bookId, note: content.value.note, body: content.value.body },
  })
  await api.handleRpc('noteFiles', { action: 'remove', bookId, id: note.id })
  assert.doesNotMatch(api.notesContextFor('s1'), /权力/)
  const undone = await api.handleRpc('readerReceipts', { action: 'undo', receiptId: receipt.id, bookId })
  assert.equal(undone.ok, true)
  assert.equal(undone.value.undone, true)
  assert.match(api.notesContextFor('s1'), /权力/)
})
