import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp } from '../src/host/app.ts'
import { losslessJson } from '../src/host/lib/lossless-json.ts'
import { registerTools } from '../src/host/register-tools.ts'

/** DSH only accepts tool results that survive a JSON round trip. */
function assertLossless(value: unknown) {
  assert.deepEqual(JSON.parse(JSON.stringify(value)), value)
}

function fakeContext(tools: any) {
  const workspaces: any[] = []
  return {
    tools,
    get(name: string) {
      if (name !== 'workspaceRegistry') return undefined
      return {
        async resolveByPath(path: string) {
          return workspaces.find(workspace => workspace.path === path)
        },
        async create(path: string, title: string) {
          const workspace = { id: `ws-${workspaces.length + 1}`, path, title }
          workspaces.push(workspace)
          return workspace
        },
      }
    },
  }
}

test('tools_use_workspace_language', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-tools-en-'))
  const library = join(root, 'books')
  const data = join(root, 'data')
  await mkdir(library, { recursive: true })
  await writeFile(join(library, 'demo.txt'), '第一章 开始\n\n测试文字。', 'utf8')
  t.after(() => rm(root, { recursive: true, force: true }))

  const registered = new Map<string, any>()
  const ctx = fakeContext({
    register(definition: any) {
      registered.set(definition.name, definition)
      return () => registered.delete(definition.name)
    },
  })
  const app = createApp({ ctx, dataDir: data })
  const state = await app.api.configureLibrary({ path: library, locale: 'en' })
  const book = state.books[0].title
  registerTools(ctx, app.modules)
  for (const definition of registered.values()) {
    assert.equal('prompt' in definition, false)
  }

  const goto = await registered.get('reader_goto')!.execute({ book })
  assert.match(goto.message, /Jump queued/)
  await assert.rejects(
    registered.get('reader_read')!.execute({ book: 'missing-book' }),
    /Book not found in the library/,
  )
  const digest = await registered.get('reader_digest')!.execute({ book })
  assert.match(digest.note, /extractive whole-book summary/)
  const added = await registered.get('reader_note')!.execute({
    action: 'add',
    book,
    chapter: 'c001',
    quote: '测试文字',
    note: 'English workspace',
  })
  assert.match(added.note.id, /^note-/)
  assert.equal(added.state, 'queued')
  assert.equal(added.write, 'succeeded')
  assert.match(added.message, /Annotation saved/)
  const receipts = await app.api.readerReceipts({ action: 'list', bookId: state.books[0].id })
  const receipt = receipts.receipts.find((item: any) => item.type === 'annotation.add')
  assert.match(receipt.summary, /Added annotation/)
  const mark = await registered.get('reader_mark')!.execute({
    book,
    chapter: 'c001',
    quote: '测试文字',
    note: 'Marked',
  })
  assert.equal(mark.state, 'queued')
  assert.equal(mark.write, 'succeeded')
  assert.match(mark.message, /Annotation saved/)
  const tagged = await registered.get('reader_tag')!.execute({ book, tags: ['sci-fi'] })
  assert.equal(tagged.state, 'queued')
  assert.equal(tagged.write, 'succeeded')
  assert.match(tagged.message, /Tags saved/)
  const status = await registered.get('reader_status')!.execute({ book, status: 'reading' })
  assert.equal(status.state, 'queued')
  assert.equal(status.write, 'succeeded')
  assert.match(status.message, /Reading status saved/)
  const allReceipts = await app.api.readerReceipts({ action: 'list', bookId: state.books[0].id })
  assert.ok(allReceipts.receipts.some((item: any) => /Updated tags:/.test(item.summary)))
  assert.ok(allReceipts.receipts.some((item: any) => /Updated reading status:/.test(item.summary)))
})

test('tools_read_bounded', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-tools-'))
  const library = join(root, 'books')
  const data = join(root, 'data')
  await mkdir(library, { recursive: true })
  await writeFile(join(library, 'long.txt'), `第一章 开始\n\n${'测试文字。'.repeat(400)}`, 'utf8')
  t.after(() => rm(root, { recursive: true, force: true }))

  const registered = new Map<string, any>()
  const tools = {
    register(definition: any) {
      registered.set(definition.name, definition)
      return () => registered.delete(definition.name)
    },
  }
  const ctx = fakeContext(tools)
  const app = createApp({ ctx, dataDir: data })
  const api = app.api
  const state = await api.configureLibrary({ path: library })
  const dispose = registerTools(ctx, app.modules)

  assert.deepEqual([...registered.keys()].sort(), ['reader_action', 'reader_bookmark', 'reader_books', 'reader_context', 'reader_digest', 'reader_goto', 'reader_mark', 'reader_memory', 'reader_note', 'reader_notes', 'reader_open', 'reader_open_panel', 'reader_read', 'reader_search', 'reader_select', 'reader_status', 'reader_tag'])
  const gotoAction = await registered.get('reader_goto')!.execute({ book: state.books[0].title })
  assert.equal(gotoAction.queued, true)
  assert.equal(gotoAction.state, 'queued')
  await assert.rejects(
    () => api.readerActions({ action: 'ack', actionId: gotoAction.actionId, state: 'succeeded', attempt: 0 }),
    (error: any) => error.code === 'invalid-reader-action' && /尚未被取走/.test(error.message),
  )
  const stillQueued = await registered.get('reader_action')!.execute({
    action: 'status',
    actionId: gotoAction.actionId,
  })
  assert.equal(stillQueued.state, 'queued')
  await assert.rejects(
    () => registered.get('reader_goto')!.execute({ book: state.books[0].title, chapter: 'missing-chapter' }),
    (error: any) => error.code === 'chapter-not-found' && /找不到章节/.test(error.message),
  )
  const taken = await api.readerActions({ action: 'take', types: ['goto'] })
  assert.equal(taken.actions.length, 1)
  assert.equal(taken.actions[0].type, 'goto')
  const actionStatus = await registered.get('reader_action')!.execute({
    action: 'status',
    actionId: gotoAction.actionId,
  })
  assert.equal(actionStatus.state, 'executing')
  assert.equal(actionStatus.actionId, gotoAction.actionId)
  await assert.rejects(
    () => api.readerActions({ action: 'ack', actionId: gotoAction.actionId, state: 'succeeded' }),
    /attempt/,
  )
  const actionCancelled = await registered.get('reader_action')!.execute({
    action: 'cancel',
    actionId: gotoAction.actionId,
  })
  assert.equal(actionCancelled.state, 'cancelled')
  const secondGoto = await registered.get('reader_goto')!.execute({ book: state.books[0].title })
  const secondTaken = await api.readerActions({ action: 'take', types: ['goto'] })
  const acknowledged = await api.readerActions({
    action: 'ack',
    actionId: secondGoto.actionId,
    state: 'succeeded',
    attempt: secondTaken.actions[0].attempts,
  })
  assert.equal(acknowledged.action.state, 'succeeded')
  const completedStatus = await registered.get('reader_action')!.execute({
    action: 'status',
    actionId: secondGoto.actionId,
  })
  assert.equal(completedStatus.state, 'succeeded')
  assert.equal(completedStatus.actionId, secondGoto.actionId)
  const retryGoto = await registered.get('reader_goto')!.execute({ book: state.books[0].title })
  const retryTaken = await api.readerActions({ action: 'take', types: ['goto'] })
  await api.readerActions({
    action: 'ack',
    actionId: retryGoto.actionId,
    state: 'failed',
    attempt: retryTaken.actions[0].attempts,
    error: 'reader failed',
    retryable: true,
  })
  await assert.rejects(
    () => api.readerActions({
      action: 'ack',
      actionId: retryGoto.actionId,
      state: 'succeeded',
      attempt: retryTaken.actions[0].attempts,
    }),
    (error: any) => error.code === 'invalid-reader-action' && /不在执行中/.test(error.message),
  )
  const requeuedStatus = await registered.get('reader_action')!.execute({
    action: 'status',
    actionId: retryGoto.actionId,
  })
  assert.equal(requeuedStatus.state, 'queued')
  const retaken = await api.readerActions({ action: 'take', types: ['goto'] })
  assert.equal(retaken.actions[0].attempts, 2)
  const retryAcknowledged = await api.readerActions({
    action: 'ack',
    actionId: retryGoto.actionId,
    state: 'succeeded',
    attempt: retaken.actions[0].attempts,
  })
  assert.equal(retryAcknowledged.action.state, 'succeeded')
  const failedGoto = await registered.get('reader_goto')!.execute({ book: state.books[0].title })
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const failedTaken = await api.readerActions({ action: 'take', types: ['goto'] })
    await api.readerActions({
      action: 'ack',
      actionId: failedGoto.actionId,
      state: 'failed',
      attempt: failedTaken.actions[0].attempts,
      error: 'reader failed',
      retryable: true,
    })
  }
  const failedStatus = await registered.get('reader_action')!.execute({
    action: 'status',
    actionId: failedGoto.actionId,
  })
  assert.equal(failedStatus.actionId, failedGoto.actionId)
  assert.deepEqual(failedStatus.error, { message: 'reader failed', retryable: true })
  const retried = await registered.get('reader_action')!.execute({
    action: 'retry',
    actionId: failedGoto.actionId,
  })
  assert.equal(retried.actionId, failedGoto.actionId)
  assert.equal(retried.state, 'queued')
  assertLossless(gotoAction)
  assert.equal(registered.get('reader_books')!.output.schema.properties.books.type, 'array')
  assert.equal(registered.get('reader_search')!.output.schema.properties.matches.type, 'array')
  const notes = await registered.get('reader_notes')!.execute({ action: 'index', book: state.books[0].title })
  const digest = await registered.get('reader_digest')!.execute({ book: state.books[0].title })
  assert.equal(digest.bookId, state.books[0].id)
  assert.ok(digest.chapters.length > 0)
  assert.deepEqual(notes.notes, [])
  const createdBook = await api.handleRpc('noteFiles', {
    action: 'create',
    bookId: state.books[0].id,
    kind: 'book',
    title: '整书',
    body: '开头',
  })
  assert.equal(createdBook.ok, true)
  const appended = await registered.get('reader_notes')!.execute({
    action: 'append',
    book: state.books[0].title,
    id: 'book',
    text: '后续',
  })
  assert.equal(appended.draft.noteId, 'book')
  assert.equal(appended.draft.action, 'append')
  assertLossless(appended)
  assert.equal('error' in appended, false)
  await api.setAutoApplyNotes({ enabled: true })
  const autoApplied = await registered.get('reader_notes')!.execute({
    action: 'append',
    book: state.books[0].title,
    id: 'book',
    text: '自动应用',
  })
  assert.equal(autoApplied.applied, true)
  assertLossless(autoApplied)
  await api.setAutoApplyNotes({ enabled: false })
  const memory = await registered.get('reader_memory')!.execute({ action: 'read', book: state.books[0].title })
  assert.equal(memory.effective, 'off')
  assert.equal(memory.bookCard, '')
  assertLossless(memory)
  const context = await registered.get('reader_context')!.execute({ book: state.books[0].title })
  assert.equal(context.title, 'long')
  assert.equal(context.format, 'txt')
  assert.ok(Array.isArray(context.toc))
  assert.match(context.toc[0].jumpUrl, /dsh-readpilot\.invalid\/jump\?book=/)
  assertLossless(context)
  const read = registered.get('reader_read')!
  const value = await read.execute({ book: state.books[0].title, chapter: 'c001', limit: 300 })
  assert.equal(value.text.length, 300)
  assert.equal(value.hasMore, true)
  assert.match(value.locator, /:c001:0$/)
  assert.equal(value.source.location.bookId, state.books[0].id)
  assert.equal(value.source.location.chapterId, 'c001')
  assert.equal(value.source.locator, value.locator)
  assert.equal(value.range.start, 0)
  assert.equal(value.range.end, 300)
  const offsetRead = await read.execute({ book: state.books[0].title, chapter: 'c001', offset: 10, limit: 20 })
  assert.match(offsetRead.jumpUrl, /[?&]offset=10(?:&|$)/)
  assert.equal(offsetRead.source.locator, offsetRead.locator)
  await assert.rejects(
    () => read.execute({ book: state.books[0].title, chapter: 'missing-chapter' }),
    (error: any) => error.code === 'chapter-not-found' && /找不到章节/.test(error.message),
  )

  const noteTool = registered.get('reader_note')!
  const added = await noteTool.execute({
    action: 'add',
    book: state.books[0].title,
    chapter: 'c001',
    quote: '测试文字',
    note: '我的想法',
  })
  assert.match(added.note.id, /^note-/)
  assert.equal(added.source.location.bookId, state.books[0].id)
  assert.match(added.source.locator, /:c001:/)
  const annotationSearch = await registered.get('reader_search')!.execute({
    book: state.books[0].title,
    query: '我的想法',
    targets: ['annotations'],
  })
  assert.deepEqual(annotationSearch.targets, ['annotations'])
  assert.ok(annotationSearch.matches.some((hit: any) => hit.kind === 'annotation' && hit.noteId === added.note.id))
  const textSearch = await registered.get('reader_search')!.execute({
    book: state.books[0].title,
    query: '测试文字',
  })
  assert.deepEqual(textSearch.targets, ['text'])
  assert.ok(textSearch.matches.every((hit: any) => hit.kind === 'text'))
  assertLossless(added)
  await assert.rejects(
    () => noteTool.execute({
      action: 'add',
      book: state.books[0].title,
      chapter: 'missing-chapter',
      quote: '测试文字',
    }),
    (error: any) => error.code === 'chapter-not-found' && /找不到章节/.test(error.message),
  )
  const listed = await noteTool.execute({ action: 'list', book: state.books[0].title })
  assert.equal(listed.notes.length, 1)
  assert.equal(listed.notes[0].note, '我的想法')
  assert.deepEqual(listed.notes[0].source, added.source)
  assertLossless(listed)

  const updated = await noteTool.execute({
    action: 'update',
    book: state.books[0].title,
    noteId: added.note.id,
    note: '改后的批注',
    color: 'blue',
  })
  assert.equal(updated.note.note, '改后的批注')
  assert.equal(updated.note.color, 'blue')
  assert.equal(updated.source.locator, added.source.locator)
  const noteRefresh = await api.readerActions({ action: 'take', types: ['notesRefresh'] })
  assert.ok(noteRefresh.actions.some((action: any) => action.bookId === state.books[0].id))
  const deleted = await noteTool.execute({ action: 'delete', book: state.books[0].title, noteId: added.note.id })
  assert.equal(deleted.deleted, true)
  assert.equal((await noteTool.execute({ action: 'list', book: state.books[0].title })).notes.length, 0)
  await assert.rejects(
    () => noteTool.execute({ action: 'delete', book: state.books[0].title, noteId: 'note-missing' }),
    (error: any) => error.code === 'note-not-found',
  )

  const receipts = await api.readerReceipts({ action: 'list', bookId: state.books[0].id })
  const deleteReceipt = receipts.receipts.find((receipt: any) => receipt.type === 'annotation.delete')
  assert.ok(deleteReceipt)
  assert.equal((await api.readerReceipts({ action: 'undo', receiptId: deleteReceipt.id, bookId: state.books[0].id })).undone, true)
  assert.equal((await noteTool.execute({ action: 'list', book: state.books[0].title })).notes.length, 1)
  const contextAfterUndo = await registered.get('reader_context')!.execute({ book: state.books[0].title })
  assert.ok(contextAfterUndo.recentActions.some((action: any) =>
    action.type === 'annotation.delete' && action.status === 'undone_by_user'))

  await assert.rejects(
    () => registered.get('reader_notes')!.execute({ action: 'delete', book: state.books[0].title, id: 'missing-note' }),
    (error: any) => error.code === 'note-not-found',
  )
  const deletedBook = await registered.get('reader_notes')!.execute({ action: 'delete', book: state.books[0].title, id: 'book' })
  assert.equal(deletedBook.deleted, true)
  assert.equal(deletedBook.state, 'succeeded')
  assert.equal(deletedBook.write, 'succeeded')
  const longDeleteReceipt = (await api.readerReceipts({ action: 'list', bookId: state.books[0].id }))
    .receipts.find((receipt: any) => receipt.type === 'longNote.delete')
  assert.ok(longDeleteReceipt)
  assert.equal((await api.readerReceipts({ action: 'undo', receiptId: longDeleteReceipt.id, bookId: state.books[0].id })).undone, true)
  const restoredNotes = await registered.get('reader_notes')!.execute({ action: 'index', book: state.books[0].title })
  assert.ok(restoredNotes.notes.some((note: any) => note.id === 'book'))

  const books = await registered.get('reader_books')!.execute({})
  assert.equal(books.books.length, 1)
  assertLossless(books)
  await assert.rejects(() => registered.get('reader_open')!.execute({ book: 'missing' }), /找不到/)
  await assert.rejects(
    () => registered.get('reader_notes')!.execute({ action: 'nope', book: state.books[0].title }),
    /invalid arguments/,
  )
  dispose()
  assert.equal(registered.size, 0)
})

test('tool_values_are_lossless_json', () => {
  assert.deepEqual(
    losslessJson({ kept: 1, dropped: undefined, nested: [1, undefined, Number.NaN], zero: -0 }),
    { kept: 1, nested: [1, null, null], zero: 0 },
  )
})
