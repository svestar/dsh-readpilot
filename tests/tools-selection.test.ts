import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp } from '../src/host/app.ts'
import { registerTools } from '../src/host/register-tools.ts'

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

test('reader_select_and_bookmark_tools', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-selection-'))
  const library = join(root, 'books')
  const data = join(root, 'data')
  await mkdir(library, { recursive: true })
  await writeFile(join(library, 'demo.txt'), '第一章 开始\n\n测试文字。\n\n第二段。', 'utf8')
  await writeFile(join(library, 'z-other.txt'), '第一章 开始\n\n另一段。', 'utf8')
  t.after(() => rm(root, { recursive: true, force: true }))

  const registered = new Map<string, any>()
  const ctx = fakeContext({
    register(definition: any) {
      registered.set(definition.name, definition)
      return () => registered.delete(definition.name)
    },
  })
  const app = createApp({ ctx, dataDir: data })
  const api = app.api
  const state = await api.configureLibrary({ path: library })
  const dispose = registerTools(ctx, app.modules)
  const demo = state.books.find((item: any) => item.title === 'demo') ?? state.books[0]
  const other = state.books.find((item: any) => item.id !== demo.id)
  const book = demo.title

  const selected = await registered.get('reader_select')!.execute({
    book,
    chapter: 'c001',
    offset: 5,
    quote: '测试文字',
  })
  assert.equal(selected.state, 'queued')
  assert.match(selected.locator, /:c001:5$/)
  assert.equal(selected.blockIndex, 0)
  assert.equal(selected.blockOffset, 5)
  const taken = await api.readerActions({ action: 'take', types: ['select'] })
  assert.equal(taken.actions.length, 1)
  assert.equal(taken.actions[0].type, 'select')
  assert.equal(taken.actions[0].quote, '测试文字')
  assert.equal(taken.actions[0].blockIndex, 0)
  assert.equal(taken.actions[0].blockOffset, 5)
  await api.readerActions({
    action: 'ack',
    actionId: selected.actionId,
    state: 'succeeded',
    attempt: taken.actions[0].attempts,
  })
  const selectedStatus = await registered.get('reader_action')!.execute({
    action: 'status',
    actionId: selected.actionId,
  })
  assert.equal(selectedStatus.state, 'succeeded')
  await assert.rejects(
    () => registered.get('reader_select')!.execute({ book, chapter: 'c001', offset: 9999, quote: '测试文字' }),
    (error: any) => error.code === 'invalid-select',
  )
  await assert.rejects(
    () => registered.get('reader_select')!.execute({ book, chapter: 'c001', quote: '   ' }),
    (error: any) => error.code === 'invalid-select',
  )
  const viaLocator = await registered.get('reader_select')!.execute({
    locator: `${demo.id}:c001:5`,
    quote: '测试文字',
  })
  assert.equal(viaLocator.chapterId, 'c001')
  assert.equal(viaLocator.locator, `${demo.id}:c001:5`)
  assert.ok(other)
  await assert.rejects(
    () => registered.get('reader_select')!.execute({
      book: other.title,
      locator: `${demo.id}:c001:5`,
      quote: '测试文字',
    }),
    (error: any) => error.code === 'invalid-select' && /不一致/.test(error.message),
  )

  const bookmark = await registered.get('reader_bookmark')!.execute({
    book,
    chapter: 'c001',
    offset: 2,
    label: '我的书签',
  })
  assert.equal(bookmark.note.kind, 'bookmark')
  assert.equal(bookmark.note.note, '我的书签')
  assert.equal(bookmark.receipt.type, 'bookmark.add')
  assert.equal(bookmark.receipt.undoable, true)
  assert.match(bookmark.source.locator, /:c001:2$/)
  assert.match(bookmark.locator, /:c001:2$/)
  assert.equal(bookmark.source.location.offset, 2)
  assert.equal(bookmark.source.location.blockIndex, 0)
  assert.equal(bookmark.write, 'succeeded')
  assert.ok(bookmark.actionId)
  const listed = await registered.get('reader_note')!.execute({ action: 'list', book })
  assert.ok(listed.notes.some((note: any) => note.id === bookmark.note.id && note.kind === 'bookmark'))
  const undone = await api.readerReceipts({ action: 'undo', receiptId: bookmark.receipt.id, bookId: demo.id })
  assert.equal(undone.undone, true)
  const afterUndo = await registered.get('reader_note')!.execute({ action: 'list', book })
  assert.equal(afterUndo.notes.some((note: any) => note.id === bookmark.note.id), false)

  const defaultLabel = await registered.get('reader_bookmark')!.execute({ book, chapter: 'c001' })
  assert.equal(defaultLabel.note.kind, 'bookmark')
  assert.equal(defaultLabel.note.note, '第一章 开始')
  const later = await registered.get('reader_bookmark')!.execute({ book, chapter: 'c001', offset: 8 })
  assert.equal(later.source.location.blockIndex, 1)
  assert.equal(later.source.location.offset, 8)
  dispose()
})
