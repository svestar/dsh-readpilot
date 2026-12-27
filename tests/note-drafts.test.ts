import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { CompanionSettings } from '../src/shared/contracts/companion.ts'
import { DEFAULT_COMPANION_SETTINGS } from '../src/shared/contracts/companion.ts'
import { loadCompanionSettings, saveCompanionSettings } from '../src/host/modules/companion/settings-store.ts'
import { createNoteFileStore } from '../src/host/modules/notes/files/index.ts'
import { createNoteDraftStore } from '../src/host/modules/notes/drafts.ts'
import { createDraftHandlers } from '../src/host/modules/notes/draft-handlers.ts'
import { bindRuntime } from '../src/client/runtime.ts'
import { DraftNotice } from '../src/client/modules/notes/DraftNotice.ts'
import { ModalShell } from '../src/client/modules/common/ModalShell.ts'

async function makeStores(t: any) {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-drafts-'))
  const data = join(root, 'data')
  const books = join(root, 'books')
  t.after(() => rm(root, { recursive: true, force: true }))
  const notes = createNoteFileStore(join(books, 'notes'))
  const drafts = createNoteDraftStore(data, notes)
  const book = { id: 'abcdef1234567890', title: '三体', path: join(books, '三体.epub') }
  return { notes, drafts, book }
}

test('note_draft_append_apply_and_reject', async t => {
  const { notes, drafts, book } = await makeStores(t)
  const created = await notes.create(book, { title: '人物', body: '罗辑' })

  const draft = await drafts.create(book, { action: 'append', noteId: created.note.id, text: '章北海' })
  assert.match(draft.body, /罗辑/)
  assert.match(draft.body, /章北海/)
  assert.equal(draft.baseHash, created.hash)

  const applied = await drafts.apply(book, draft.id)
  assert.match(applied.body, /章北海/)
  assert.equal((await drafts.list(book)).length, 0)

  const second = await drafts.create(book, { action: 'append', noteId: created.note.id, text: '不要了' })
  assert.equal(await drafts.reject(book, second.id), true)
  assert.equal((await drafts.list(book)).length, 0)
  const read = await notes.read(book, created.note.id)
  assert.doesNotMatch(read.body, /不要了/)
})

test('note_draft_create_and_apply', async t => {
  const { notes, drafts, book } = await makeStores(t)
  const draft = await drafts.create(book, { action: 'create', title: '权力', kind: 'topic', body: '# 权力' })
  assert.equal(draft.action, 'create')
  assert.equal(draft.baseBody, '')

  const applied = await drafts.apply(book, draft.id)
  assert.equal(applied.note.title, '权力')
  assert.match(applied.body, /权力/)
  assert.equal((await notes.list(book)).length, 1)
})

test('note_draft_create_enforces_per_book_limit', async t => {
  const { drafts, book } = await makeStores(t)
  for (let i = 0; i < 50; i++) {
    await drafts.create(book, { action: 'create', title: `笔记 ${i}`, body: `正文 ${i}` })
  }
  assert.equal((await drafts.list(book)).length, 50)
  assert.equal((await drafts.list({ ...book, id: 'another-book' })).length, 0)
  await assert.rejects(() => drafts.create(book, { action: 'create', title: '超出上限', body: '不应隐藏写入' }),
    (error: any) => error?.code === 'draft-limit')
  const listed = await drafts.list(book)
  assert.equal(listed.length, 50)
  assert.equal(listed.some(draft => draft.title === '超出上限'), false)
})

test('note_draft_auto_apply_failure_does_not_expose_internal_path', async t => {
  const { notes, book } = await makeStores(t)
  const bookSummary = { ...book, format: 'epub' as const, supported: true, mtimeMs: 0, size: 0, contentKey: 'demo-key' }
  const inner = createNoteDraftStore(join(book.path, '..', 'data', 'inner'), notes)
  const settings = { ...DEFAULT_COMPANION_SETTINGS, autoApplyNotes: true }
  const handlers = createDraftHandlers({
    books: async () => [bookSummary], resolveBook: async () => bookSummary, workspaceLanguage: async () => 'zh',
    updateSettings: async () => settings, store: async () => inner,
    refreshNotes: async () => { throw new Error('EACCES: C:/private/user/notes.json') },
  })
  const result = await handlers.noteDraftCreate({ book: book.id, action: 'create', title: '标题', body: '正文' })
  assert.equal(result.autoApplied, true)
  assert.equal(result.error, undefined, '正文已提交，不能返回未应用的假象')

  const failing = createDraftHandlers({
    books: async () => [bookSummary], resolveBook: async () => bookSummary, workspaceLanguage: async () => 'zh',
    updateSettings: async () => settings, refreshNotes: async () => 0,
    store: async () => ({ ...inner, apply: async () => { throw new Error('EACCES: C:/private/user/note.md') } }),
  })
  const failed = await failing.noteDraftCreate({ book: book.id, action: 'create', title: '另一篇', body: '正文' })
  assert.equal(failed.autoApplied, false)
  assert.equal(failed.error, 'draft-apply-failed', '原始 fs 错误不应进入成功响应的 error')
  assert.equal(failed.draft.title, '另一篇')
  assert.equal((await inner.list(book)).some(draft => draft.id === failed.draft.id), true, '失败草稿应保留')
  const listed = await handlers.noteDraftCreate({ book: book.id, action: 'create', title: '刷新失败', body: '正文' })
  assert.equal(listed.autoApplied, true)
  assert.equal(listed.error, undefined)
  assert.equal((await inner.list(book)).some(d => d.title === '刷新失败'), false, '应用成功仍清理草稿')
})

test('note_draft_conflict_keeps_draft', async t => {
  const { notes, drafts, book } = await makeStores(t)
  const created = await notes.create(book, { title: '人物', body: '罗辑' })
  const draft = await drafts.create(book, { action: 'append', noteId: created.note.id, text: '章北海' })

  await notes.write(book, created.note.id, { body: '用户改了', baseHash: created.hash })

  await assert.rejects(
    () => drafts.apply(book, draft.id),
    (error: any) => error?.code === 'note-conflict',
  )
  assert.equal((await drafts.list(book)).length, 1)
  const current = await notes.read(book, created.note.id)
  assert.match(current.body, /用户改了/)
  assert.doesNotMatch(current.body, /章北海/)
})

function bindNoticeRuntime() {
  const states: any[] = []
  const effectDeps = new Map<number, readonly unknown[] | undefined>()
  let cursor = 0
  let pending: Array<{ slot: number; run: () => void | (() => void); deps?: readonly unknown[] }> = []
  const React = {
    createElement(type: any, props: any, ...children: any[]) {
      return { type, props: props ?? {}, children }
    },
    useState(initial: any) {
      const slot = cursor++
      if (!(slot in states)) states[slot] = typeof initial === 'function' ? initial() : initial
      return [states[slot], (value: any) => {
        states[slot] = typeof value === 'function' ? value(states[slot]) : value
      }]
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
        const same = previous !== undefined && effect.deps !== undefined
          && previous.length === effect.deps.length
          && previous.every((item, index) => Object.is(item, effect.deps![index]))
        if (same) continue
        effect.run()
        effectDeps.set(effect.slot, effect.deps)
      }
      return value
    },
  }
}

function findModal(node: any): any {
  if (!node || typeof node !== 'object') return null
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findModal(child)
      if (found) return found
    }
    return null
  }
  if (node.type === ModalShell) return node
  return findModal(node.children)
}

test('draft_notice_marks_only_the_shown_draft_seen', () => {
  const runtime = bindNoticeRuntime()
  const t = (key: string) => key
  const drafts = [
    { id: 'draft-notice-first', action: 'append', title: '第一篇', body: 'A', baseBody: '' },
    { id: 'draft-notice-second', action: 'append', title: '第二篇', body: 'B', baseBody: '' },
  ]
  const state = {
    active: null,
    creating: false,
    drafts,
    error: '',
    draftBusyId: null,
    applyDraft: async () => {},
    rejectDraft: async () => {},
  } as any

  runtime.render(() => DraftNotice({ t, state }))
  const first = runtime.render(() => DraftNotice({ t, state }))
  const firstModal = findModal(first)
  assert.equal(firstModal?.props.title, '第一篇')

  firstModal.props.onClose()
  runtime.render(() => DraftNotice({ t, state }))
  const second = runtime.render(() => DraftNotice({ t, state }))
  assert.equal(findModal(second)?.props.title, '第二篇')
})

test('note_draft_append_book_note', async t => {
  const { notes, drafts, book } = await makeStores(t)
  const created = await notes.create(book, { kind: 'book', title: '整书', body: '开头' })
  assert.equal(created.note.id, 'book')

  const draft = await drafts.create(book, { action: 'append', noteId: 'book', text: '后续' })
  assert.match(draft.body, /开头/)
  assert.match(draft.body, /后续/)

  const applied = await drafts.apply(book, draft.id)
  assert.equal(applied.note.id, 'book')
  assert.match(applied.body, /后续/)
})

/** BUG-279：草稿目标只认声明的 `id`，未声明的 `noteId` 不得改变写入目标。 */
test('note_draft_write_targets_only_the_declared_id', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-draft-id-'))
  const data = join(root, 'data')
  const booksDir = join(root, 'books')
  t.after(() => rm(root, { recursive: true, force: true }))
  const notes = createNoteFileStore(join(booksDir, 'notes'))
  const book = { id: 'abcdef1234567890', title: '三体', path: join(booksDir, '三体.txt') } as any
  const target = await notes.create(book, { title: '人物', body: '罗辑' })
  const other = await notes.create(book, { title: '其他', body: '章北海' })
  await saveCompanionSettings(data, { ...DEFAULT_COMPANION_SETTINGS, autoApplyNotes: true })
  const handlers = createDraftHandlers({
    books: async () => [book],
    resolveBook: async () => book,
    updateSettings: async (mutate: (value: CompanionSettings) => CompanionSettings) =>
      mutate({ ...DEFAULT_COMPANION_SETTINGS, autoApplyNotes: true }),
    workspaceLanguage: async () => 'zh',
    store: async () => createNoteDraftStore(data, notes),
    refreshNotes: async () => 0,
  })

  const result = await handlers.noteDraftCreate({
    book: book.id,
    action: 'write',
    id: target.note.id,
    noteId: other.note.id,
    body: '新正文',
  })

  assert.equal(result.draft.noteId, target.note.id, '只认声明的 id')
  assert.equal(result.autoApplied, true)
  assert.match((await notes.read(book, target.note.id)).body, /新正文/)
  assert.match((await notes.read(book, other.note.id)).body, /章北海/, '未声明的 noteId 不得被写入')

  await assert.rejects(
    () => handlers.noteDraftCreate({ book: book.id, action: 'write', noteId: other.note.id, body: '草稿' }),
    (error: any) => error?.code === 'invalid-draft',
  )
})

test('note_draft_auto_apply_reads_settings_through_queue', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-draft-queue-'))
  const data = join(root, 'data')
  const booksDir = join(root, 'books')
  t.after(() => rm(root, { recursive: true, force: true }))
  const notes = createNoteFileStore(join(booksDir, 'notes'))
  const book = { id: 'abcdef1234567890', title: '三体', path: join(booksDir, '三体.txt') } as any
  let current: CompanionSettings = { ...DEFAULT_COMPANION_SETTINGS }
  await saveCompanionSettings(data, current)
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  let queue: Promise<unknown> = Promise.resolve()
  const updateSettings = (mutate: (value: CompanionSettings) => CompanionSettings) => {
    const run = queue.then(async () => {
      await gate
      current = mutate(current)
      await saveCompanionSettings(data, current)
      return current
    })
    queue = run.then(() => undefined, () => undefined)
    return run
  }
  const handlers = createDraftHandlers({
    books: async () => [book],
    resolveBook: async () => book,
    updateSettings,
    workspaceLanguage: async () => 'zh',
    store: async () => createNoteDraftStore(data, notes),
    refreshNotes: async () => 0,
  })
  const toggling = updateSettings(value => ({ ...value, autoApplyNotes: true }))
  const creating = handlers.noteDraftCreate({ book: book.id, action: 'create', title: '人物', body: '罗辑' })
  await new Promise(resolve => setImmediate(resolve))
  release()
  const [result] = await Promise.all([creating, toggling])
  assert.equal(result.autoApplied, true, '按设置队列读取最新的自动应用开关')
  assert.equal((await notes.list(book)).length, 1)
  assert.equal((await loadCompanionSettings(data)).autoApplyNotes, true)
})
