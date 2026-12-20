import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp } from '../src/host/app.ts'
import { registerTools } from '../src/host/register-tools.ts'
import { createActionTools } from '../src/host/modules/actions/tools.ts'
import { createNotesTools } from '../src/host/modules/notes/tools.ts'

const QUEUED = { id: 'action-1', state: 'queued', attempts: 0, createdAt: 1, updatedAt: 1 }

function queued(type: string) {
  return { ...QUEUED, type }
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

/** reader_mark 只透传 schema 声明的字段。 */
test('reader_mark_drops_undeclared_args', async () => {
  const handled: any[] = []
  const port: any = {
    language: async () => 'zh',
    note: async (payload: any) => {
      handled.push(payload)
      return {
        bookId: 'book-1',
        bookTitle: '三体',
        chapterId: 'c001',
        chapterTitle: '第一章',
        note: { id: 'note-1' },
      }
    },
    queue: async (input: any) => queued(input.type),
  }
  const mark = createActionTools(port).find(tool => tool.name === 'reader_mark') as any
  const result = await mark.execute({
    book: '三体',
    chapter: 'c001',
    quote: '测试文字',
    note: '想法',
    color: 'blue',
    blockIndex: 2,
    offset: 7,
    action: 'delete',
    noteId: 'victim',
    sessionId: 'spoofed-session',
  })

  assert.equal(handled.length, 1)
  assert.equal(handled[0].action, 'add', '未声明的 action 不得覆盖写入动作')
  assert.equal('noteId' in handled[0], false, '未声明的 noteId 不得透传')
  assert.equal(handled[0].sessionId, undefined, '未声明的 sessionId 不得透传')
  assert.equal(handled[0].book, '三体')
  assert.equal(handled[0].chapter, 'c001')
  assert.equal(handled[0].quote, '测试文字')
  assert.equal(handled[0].note, '想法')
  assert.equal(handled[0].color, 'blue')
  assert.equal(handled[0].blockIndex, 2)
  assert.equal(handled[0].offset, 7)
  assert.equal(result.write, 'succeeded')
})

/** 模型夹带 action:'delete' 时真实批注仍存在。 */
test('reader_mark_never_deletes_an_annotation', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-mark-args-'))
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
  const state = await app.api.configureLibrary({ path: library })
  registerTools(ctx, app.modules)
  const book = state.books[0].title

  const added = await registered.get('reader_note')!.execute({
    action: 'add',
    book,
    chapter: 'c001',
    quote: '测试文字',
    note: '原始批注',
  })
  const mark = await registered.get('reader_mark')!.execute({
    book,
    chapter: 'c001',
    quote: '测试文字',
    note: '模型批注',
    action: 'delete',
    noteId: added.note.id,
  })
  assert.equal(mark.write, 'succeeded')

  const listed = await registered.get('reader_note')!.execute({ action: 'list', book })
  assert.ok(
    listed.notes.some((note: any) => note.id === added.note.id && note.note === '原始批注'),
    '未声明的 delete 不得删除既有批注',
  )
  assert.ok(listed.notes.some((note: any) => note.id !== added.note.id && note.note === '模型批注'))
})

function longNotesPort(overrides: any = {}) {
  const receipts: any[] = []
  const port: any = {
    language: async () => 'zh',
    note: async () => ({}),
    noteFiles: async (payload: any) => {
      assert.equal(payload.action, 'read')
      return { note: { id: 'book', title: '整书' }, body: '旧正文\n', hash: 'hash-1' }
    },
    createDraft: async () => {
      throw new Error('createDraft must be stubbed per test')
    },
    queueRefresh: async (input: any) => queued(input.type),
    receipt: async (input: any) => {
      receipts.push(input)
      return { ...input, id: `receipt-${receipts.length}` }
    },
    ...overrides,
  }
  const tool = createNotesTools(port).find(item => item.name === 'reader_notes') as any
  return { tool, receipts }
}

function wroteDraft(overrides: any = {}) {
  return {
    draft: {
      id: 'draft-write',
      bookId: 'book-1',
      action: 'write',
      noteId: 'book',
      kind: 'book',
      title: '整书',
      body: '新正文\n',
      baseBody: '旧正文\n',
      createdAt: 1,
    },
    autoApplied: true,
    note: { id: 'book', title: '整书' },
    characters: 4,
    ...overrides,
  }
}

/** 改写既有长笔记但读不到旧内容时，撤销不得生成删除动作。 */
test('long_note_undo_keeps_rewritten_note', async () => {
  const { tool, receipts } = longNotesPort({
    noteFiles: async () => {
      throw new Error('EACCES: permission denied')
    },
    createDraft: async () => wroteDraft(),
  })

  const result = await tool.execute({ action: 'write', book: '三体', id: 'book', body: '新正文' })

  assert.equal(result.applied, true)
  assert.equal(receipts.length, 1)
  assert.equal(receipts[0].type, 'longNote.write')
  assert.equal('undo' in receipts[0], false, '拿不到旧内容时不给删除型撤销')
})

/** 只有确实新建的长笔记才允许撤销时删除文件。 */
test('long_note_undo_deletes_only_new_note', async () => {
  const { tool, receipts } = longNotesPort({
    createDraft: async () => wroteDraft({
      draft: {
        id: 'draft-create',
        bookId: 'book-1',
        action: 'create',
        kind: 'topic',
        title: '权力',
        body: '# 权力\n',
        baseBody: '',
        createdAt: 1,
      },
      note: { id: 'topic-1', title: '权力' },
    }),
  })

  const result = await tool.execute({ action: 'create', book: '三体', title: '权力', body: '# 权力' })

  assert.equal(result.applied, true)
  assert.deepEqual(receipts[0].undo, { kind: 'deleteNoteFile', bookId: 'book-1', noteId: 'topic-1' })
})

/** 读到旧内容时撤销仍然恢复原文，而不是删除。 */
test('long_note_undo_restores_previous_body', async () => {
  const { tool, receipts } = longNotesPort({
    createDraft: async () => wroteDraft(),
  })

  await tool.execute({ action: 'write', book: '三体', id: 'book', body: '新正文' })

  assert.equal(receipts[0].undo?.kind, 'restoreNoteFile')
  assert.equal(receipts[0].undo?.body, '旧正文\n')
  assert.equal(receipts[0].undo?.note?.id, 'book')
})

/** BUG-279：未声明的 noteId 不得改变写入目标，撤销必须指向实际写入的笔记。 */
test('long_note_write_ignores_undeclared_note_id', async () => {
  const reads: string[] = []
  const drafts: any[] = []
  const { tool, receipts } = longNotesPort({
    noteFiles: async (payload: any) => {
      reads.push(payload.id)
      return { note: { id: 'note-a', title: '甲' }, body: '甲的旧正文\n', hash: 'hash-a' }
    },
    createDraft: async (payload: any) => {
      drafts.push(payload)
      return {
        draft: {
          id: 'draft-write',
          bookId: 'book-1',
          action: 'write',
          noteId: 'note-a',
          kind: 'topic',
          title: '甲',
          body: '新正文\n',
          baseBody: '甲的旧正文\n',
          createdAt: 1,
        },
        autoApplied: true,
        note: { id: 'note-a', title: '甲' },
        characters: 4,
      }
    },
  })

  await tool.execute({ action: 'write', book: '三体', id: 'note-a', noteId: 'note-b', body: '新正文' })

  assert.equal('noteId' in drafts[0], false, '未声明的 noteId 不得透传')
  assert.equal(drafts[0].id, 'note-a')
  assert.deepEqual(reads, ['note-a'], '只读写声明过的目标笔记')
  assert.deepEqual(receipts[0].undo, {
    kind: 'restoreNoteFile',
    bookId: 'book-1',
    note: { id: 'note-a', title: '甲' },
    body: '甲的旧正文\n',
  })
})

/** 只传未声明的 noteId 时没有目标笔记，不得生成指向未知 id 的撤销。 */
test('long_note_write_with_only_note_id_has_no_undo', async () => {
  const { tool, receipts } = longNotesPort({ createDraft: async () => wroteDraft() })

  const result = await tool.execute({ action: 'write', book: '三体', noteId: 'note-b', body: '新正文' })

  assert.equal(result.applied, true)
  assert.equal('undo' in receipts[0], false, '未声明 id 时不生成指向未知笔记的撤销')
})
