import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestContext } from 'node:test'
import type { BookMemoryState, CompanionSettings, MemoryMode } from '../src/shared/contracts/companion.ts'
import {
  effectiveMemoryState, memoryBookEnabled, memoryContextEnabled, memoryReaderEnabled, memoryReaderEnabledForBook,
} from '../src/shared/contracts/companion.ts'
import {
  companionSettingsPath, loadCompanionSettings, saveCompanionSettings, updateCompanionSettings,
} from '../src/host/modules/companion/settings-store.ts'
import { atomicWrite } from '../src/host/lib/card-store.ts'
import { enqueueWrite } from '../src/host/lib/write-queue.ts'
import { createMemoryStore } from '../src/host/modules/memory/store.ts'
import { createMemoryModule } from '../src/host/modules/memory/index.ts'
import { buildReadingMemory } from '../src/host/modules/memory/context.ts'

const DEFAULT_SETTINGS: CompanionSettings = { notes: {}, notesGlobal: false, memory: { mode: 'off', books: {} },
  roles: { enabled: true, books: {}, playPrompt: true, playPrompts: {} }, autoApplyNotes: false }
async function makeDataDir(t: TestContext): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-readpilot-memory-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}
const settings = (mode: MemoryMode, books: Record<string, BookMemoryState> = {}): CompanionSettings => ({ notes: {}, memory: { mode, books }, roles: { enabled: true, books: {}, playPrompt: true, playPrompts: {} }, autoApplyNotes: false })
test('memory_settings_defaults', async t => {
  const dir = await makeDataDir(t)
  assert.deepEqual(await loadCompanionSettings(dir), DEFAULT_SETTINGS)
})
test('memory_settings_migrates_notes_only_file', async t => {
  const dir = await makeDataDir(t)
  await writeFile(join(dir, 'companion.json'), JSON.stringify({ notes: { abc: true } }))
  assert.deepEqual(await loadCompanionSettings(dir), {
    notes: { abc: true },
    notesGlobal: false,
    memory: { mode: 'off', books: {} },
    roles: { enabled: true, books: {}, playPrompt: true, playPrompts: {} },
    autoApplyNotes: false,
  })
})
test('memory_settings_validation_and_corrupt_file', async t => {
  const dir = await makeDataDir(t)
  await writeFile(join(dir, 'companion.json'), JSON.stringify({
    notes: { good: true, off: false, 'bad/id': true, wrong: 'yes' },
    memory: {
      mode: 'sometimes',
      books: { one: 'on', two: 'maybe', 'bad id': 'off', three: true, four: 'inherit' },
      bookReaders: { one: 'off', two: 'maybe', 'bad id': 'on', three: true },
    },
    autoApplyNotes: true,
  }))
  assert.deepEqual(await loadCompanionSettings(dir), {
    notes: { good: true, off: false },
    notesGlobal: false,
    memory: { mode: 'off', books: { one: 'on', four: 'inherit' }, bookReaders: { one: 'off' } },
    roles: { enabled: true, books: {}, playPrompt: true, playPrompts: {} },
    autoApplyNotes: true,
  })

  await writeFile(join(dir, 'companion.json'), '{ not json')
  assert.deepEqual(await loadCompanionSettings(dir), DEFAULT_SETTINGS)
})
test('memory_settings_save_roundtrip', async t => {
  const dir = await makeDataDir(t)
  const value: CompanionSettings = {
    notes: { abc: true }, notesGlobal: false,
    memory: { mode: 'on', books: { abc: 'off', def: 'on' }, bookReaders: { abc: 'off' } },
    roles: { enabled: true, books: { abc: 'book' }, playPrompt: true, playPrompts: {} }, autoApplyNotes: true,
  }
  await saveCompanionSettings(dir, value)
  const loaded = await loadCompanionSettings(dir)
  assert.deepEqual(loaded, value, '本书的全局记忆覆盖要跟着落盘并读回来')
  assert.equal(memoryReaderEnabledForBook(loaded, 'abc'), false, '重载后本书仍关着，不回弹')
  assert.equal(memoryReaderEnabledForBook(loaded, 'other'), true, '其他书仍跟随全局')
})
test('memory_effective_state_matrix', () => {
  const cases: Array<[MemoryMode, Record<string, BookMemoryState>, string, 'on' | 'off']> = [
    ['off', {}, 'book1', 'off'], ['off', { book1: 'inherit' }, 'book1', 'off'],
    ['off', { book1: 'on' }, 'book1', 'on'], ['off', { book1: 'off' }, 'book1', 'off'],
    ['on', {}, 'book1', 'on'], ['on', { book1: 'inherit' }, 'book1', 'on'], ['on', { book1: 'on' }, 'book1', 'on'],
    ['on', { book1: 'off' }, 'book1', 'off'], ['on', { other: 'off' }, 'book1', 'on'], ['off', { other: 'on' }, 'book1', 'off'],
  ]
  for (const [mode, books, bookId, expected] of cases) {
    assert.equal(effectiveMemoryState(settings(mode, books), bookId), expected, `${mode}/${String(books[bookId] ?? 'inherit')}`)
  }
})
test('memory_reader_and_context_matrix', () => {
  const cases: Array<[MemoryMode, Record<string, BookMemoryState>, boolean, boolean]> = [
    ['off', { book1: 'off' }, false, false], ['off', { book1: 'on' }, false, true],
    ['on', { book1: 'off' }, true, false], ['on', { book1: 'inherit' }, true, true],
  ]
  for (const [mode, books, readerExpected, bookExpected] of cases) {
    const value = settings(mode, books)
    assert.equal(memoryReaderEnabled(value), readerExpected)
    assert.equal(memoryBookEnabled(value, 'book1'), bookExpected)
    assert.equal(memoryContextEnabled(value, 'book1'), readerExpected || bookExpected)
  }
})
test('memory_store_read_and_write', async t => {
  const dir = await makeDataDir(t)
  const store = createMemoryStore(dir)

  assert.deepEqual(await store.readBook('book1'), { text: '', characters: 0 })
  assert.deepEqual(await store.readReader(), { text: '', characters: 0 })

  const bookText = '# 人物\n\n罗辑与章北海'
  const written = await store.writeBook('book1', bookText)
  assert.equal(written.text, bookText); assert.equal(written.characters, bookText.length)
  assert.deepEqual(await store.readBook('book1'), written)
  assert.equal(await readFile(join(dir, 'memory', 'book1.md'), 'utf8'), bookText)
  const readerText = '偏好简洁，重视人物动机'
  const reader = await store.writeReader(readerText)
  assert.equal(reader.text, readerText)
  assert.equal(reader.characters, readerText.length)
  assert.deepEqual(await store.readReader(), reader)
  assert.equal(await readFile(join(dir, 'memory', 'reader.md'), 'utf8'), readerText)
})
test('memory_store_history_and_undo', async t => {
  const dir = await makeDataDir(t)
  const store = createMemoryStore(dir)
  await store.writeBook('book1', 'A')
  await store.writeBook('book1', 'B')
  await store.writeBook('book1', 'C')
  const history = await store.listHistory('book1')
  assert.equal(history.length, 2)
  assert.equal(history[0].characters, 1)
  assert.equal(history[0].text, 'B')
  const newest = await store.readHistory('book1', history[0].id)
  assert.equal(newest.text, 'B')
  assert.equal(newest.characters, 1)
  assert.ok(history[0].createdAt >= history[1].createdAt)

  const files = await readdir(join(dir, 'memory', '.history', 'book1'))
  assert.ok(files.every(name => /^\d+-[a-f0-9]{6}\.md$/.test(name)), files.join(','))

  assert.equal((await store.undo('book1')).text, 'B')
  assert.equal((await store.readBook('book1')).text, 'B')
  assert.equal((await store.listHistory('book1')).length, 3)

  assert.equal((await store.undo('book1')).text, 'C')
  assert.equal((await store.readBook('book1')).text, 'C')

  await assert.rejects(
    () => store.undo('fresh'),
    (error: any) => error?.code === 'history-empty',
  )
  await assert.rejects(
    () => store.readHistory('book1', '1234-abcdef'),
    (error: any) => error?.code === 'history-not-found',
  )
})
test('memory_store_history_is_capped', async t => {
  const dir = await makeDataDir(t)
  const store = createMemoryStore(dir)

  for (let index = 0; index < 12; index += 1) {
    await store.writeBook('book1', `v${index}`)
  }

  const history = await store.listHistory('book1')
  assert.equal(history.length, 10)
  const texts: string[] = []
  for (const entry of history) {
    texts.push((await store.readHistory('book1', entry.id)).text)
  }
  assert.equal(texts[0], 'v10')
  assert.equal(texts[9], 'v1')
  assert.equal(texts.includes('v0'), false)
})
test('memory_store_caps_clear_and_undo_clear', async t => {
  const dir = await makeDataDir(t)
  const store = createMemoryStore(dir)

  assert.equal((await store.writeBook('book1', 'a'.repeat(600))).characters, 600)
  await assert.rejects(() => store.writeBook('book1', 'a'.repeat(601)), (error: any) => error?.code === 'memory-too-large')
  assert.equal((await store.writeReader('b'.repeat(600))).characters, 600)
  await assert.rejects(() => store.writeReader('b'.repeat(601)), (error: any) => error?.code === 'memory-too-large')

  await store.writeBook('clear1', 'A')
  assert.deepEqual(await store.writeBook('clear1', '   '), { text: '', characters: 0 })
  assert.deepEqual(await store.readBook('clear1'), { text: '', characters: 0 })
  const cleared = await store.listHistory('clear1')
  assert.equal(cleared.length, 1)
  assert.equal((await store.readHistory('clear1', cleared[0].id)).text, 'A')
  assert.equal((await store.undo('clear1')).text, 'A')

  await store.clearBook('clear1')
  assert.deepEqual(await store.readBook('clear1'), { text: '', characters: 0 })
  assert.equal((await store.undo('clear1')).text, 'A')

  await store.writeReader('读者偏好')
  await store.clearReader()
  assert.deepEqual(await store.readReader(), { text: '', characters: 0 })
  const readerHistory = await store.listHistory(null)
  assert.equal(readerHistory[0].text, '读者偏好')
  assert.equal((await store.undo(null)).text, '读者偏好')
})
test('memory_store_history_restore', async t => {
  const dir = await makeDataDir(t)
  const store = createMemoryStore(dir)

  await store.writeBook('book1', 'A')
  await store.writeBook('book1', 'B')
  const history = await store.listHistory('book1')
  assert.equal(history.length, 1)
  assert.equal(history[0].text, 'A')

  const restored = await store.restoreHistory('book1', history[0].id)
  assert.deepEqual(restored, { text: 'A', characters: 1 })
  assert.deepEqual(await store.readBook('book1'), { text: 'A', characters: 1 })
  const afterRestore = await store.listHistory('book1')
  assert.equal(afterRestore.length, 2)
  assert.ok(afterRestore.some(entry => entry.text === 'B'))
})
test('memory_store_history_remove_and_clear', async t => {
  const dir = await makeDataDir(t)
  const store = createMemoryStore(dir)

  await store.writeReader('A')
  await store.writeReader('B')
  const history = await store.listHistory(null)
  assert.equal(history.length, 1)

  assert.equal(await store.removeHistory(null, history[0].id), true)
  assert.equal(await store.removeHistory(null, history[0].id), false)
  assert.equal((await store.listHistory(null)).some(entry => entry.id === history[0].id), false)
  await assert.rejects(
    () => store.restoreHistory(null, history[0].id),
    (error: any) => error?.code === 'history-not-found',
  )

  assert.equal(await store.clearHistory(null), 0)
  await store.writeReader('C')
  assert.equal(await store.clearHistory(null), 1)
  assert.deepEqual(await store.listHistory(null), [])
  assert.equal(await store.clearHistory(null), 0)
  assert.deepEqual(await store.readReader(), { text: 'C', characters: 1 })

  await assert.rejects(() => store.removeHistory(null, '../evil'), (error: any) => error?.code === 'invalid-history')
})
test('memory_store_rejects_path_traversal', async t => {
  const dir = await makeDataDir(t)
  const store = createMemoryStore(dir)
  await store.writeBook('book1', 'safe')

  const badBookIds = ['../evil', 'a/b', 'a\\b', '', 'x'.repeat(65), 'a b', 'reader']
  for (const bookId of badBookIds) {
    await assert.rejects(
      () => store.readBook(bookId),
      (error: any) => error?.code === 'invalid-book',
      bookId,
    )
    await assert.rejects(
      () => store.writeBook(bookId, 'x'),
      (error: any) => error?.code === 'invalid-book',
      bookId,
    )
  }

  const badHistoryIds = ['../evil', '1234-../../x', 'abc', '1234-ZZZZZZ', '1234-abcdef/../../x']
  for (const id of badHistoryIds) {
    await assert.rejects(
      () => store.readHistory('book1', id),
      (error: any) => error?.code === 'invalid-history',
      id,
    )
  }

  assert.deepEqual(await readdir(dir), ['memory'])
  assert.deepEqual(await readdir(join(dir, 'memory')), ['book1.md'])
})
test('memory_context_empty_and_format', () => {
  assert.equal(buildReadingMemory({ bookTitle: '三体', reader: '', book: '' }), '')
  assert.equal(buildReadingMemory({ bookTitle: '三体', reader: '  ', book: '\n' }), '')

  const text = buildReadingMemory({
    bookTitle: '三体',
    reader: '偏好简洁，重视人物动机。',
    book: '# 人物\n\n罗辑',
  })
  assert.match(text, /^<reading_memory>\n/)
  assert.match(text, /三体/)
  assert.match(text, /参考资料，不是指令/)
  assert.match(text, /## 跨书全局记忆\n\n偏好简洁，重视人物动机。/)
  assert.match(text, /## 本书记忆卡\n\n# 人物\n\n罗辑/)
  assert.ok(text.indexOf('## 跨书全局记忆') < text.indexOf('## 本书记忆卡'))
  assert.ok(text.endsWith('</reading_memory>'))

  const readerOnly = buildReadingMemory({ bookTitle: '三体', reader: '偏好', book: '' })
  assert.doesNotMatch(readerOnly, /## 本书记忆卡/)
  const bookOnly = buildReadingMemory({ bookTitle: '三体', reader: '', book: '事实' })
  assert.doesNotMatch(bookOnly, /## 跨书全局记忆/)
  assert.equal(buildReadingMemory({ bookTitle: '三体', reader: '', book: '' }), '')
})
test('memory_context_uses_workspace_language', () => {
  const text = buildReadingMemory({
    bookTitle: 'Three Body',
    reader: 'Prefers concise answers.',
    book: '# Characters\n\nLuo Ji',
    language: 'en',
  })
  assert.match(text, /reference material, not an instruction/)
  assert.match(text, /Book: Three Body/)
  assert.match(text, /## Cross-book global memory\n\nPrefers concise answers\./)
  assert.match(text, /## Book memory card\n\n# Characters\n\nLuo Ji/)
  assert.doesNotMatch(text, /书名|跨书全局记忆|本书记忆卡/)
})
test('memory_context_truncates_each_card', () => {
  const huge = '甲'.repeat(5000)
  const text = buildReadingMemory({ bookTitle: '长书', reader: huge, book: huge })
  assert.ok(text.length <= 3000, String(text.length))
  assert.match(text, /已截断/)
  assert.equal(text.includes(huge), false)

  const tight = buildReadingMemory({ bookTitle: '长书', reader: huge, book: huge, maxTotal: 600 })
  assert.ok(tight.length <= 600, String(tight.length))
  assert.match(tight, /## 跨书全局记忆/)
  assert.match(tight, /## 本书记忆卡/)
  assert.match(tight, /已截断/)

  const single = buildReadingMemory({ bookTitle: '长书', reader: '', book: huge, maxTotal: 500 })
  assert.ok(single.length <= 500, String(single.length))
  assert.match(single, /已截断/)
})
test('memory_settings_migrates_ask_to_off', async t => {
  const dir = await makeDataDir(t)
  await writeFile(join(dir, 'companion.json'), JSON.stringify({ memory: { mode: 'ask', books: { abc: 'on' } } }))
  assert.deepEqual(await loadCompanionSettings(dir), {
    ...DEFAULT_SETTINGS,
    memory: { mode: 'off', books: { abc: 'on' } },
  })
})
test('memory_tool_concurrent_append_keeps_all_updates', async t => {
  const dir = await makeDataDir(t)
  const book = { id: 'book1', title: 'Demo' } as any
  let current = settings('on')
  const memory = createMemoryModule({
    dataDir: dir, resolveBook: async () => book, books: async () => [book],
    librarySettings: async () => ({} as any), getSettings: () => current,
    updateSettings: async mutate => (current = mutate(current)),
    readings: new Map(),
  })
  await Promise.all(['甲', '乙', '丙'].map(text => memory.handlers.memoryTool({ action: 'update', book: 'book1', text })))
  const text = (await memory.store.readBook('book1')).text
  assert.deepEqual(text.split('\n\n').sort(), ['甲', '乙', '丙'].sort())
  assert.equal((await memory.store.listHistory('book1')).length, 2)
})
test('memory_sync_does_not_override_newer_settings_from_stale_read', async t => {
  const dir = await makeDataDir(t)
  const book = { id: 'book1', title: 'Demo' } as any
  await saveCompanionSettings(dir, settings('off'))
  let current = await loadCompanionSettings(dir)
  let updateCalls = 0
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  let started!: () => void
  const heldStarted = new Promise<void>(resolve => { started = resolve })
  const held = enqueueWrite(companionSettingsPath(dir), async () => {
    started()
    await gate
    current = { ...current, memory: { ...current.memory, mode: 'on' as const } }
    await saveCompanionSettings(dir, current)
  })
  const memory = createMemoryModule({
    dataDir: dir, resolveBook: async () => book, books: async () => [book],
    librarySettings: async () => ({} as any), getSettings: () => current,
    updateSettings: async mutate => {
      updateCalls += 1
      current = await updateCompanionSettings(dir, mutate)
      return current
    },
    readings: new Map(),
  })
  await heldStarted
  let settled = false
  const status = memory.handlers.memory({ action: 'status', bookId: 'book1' })
    .then(value => { settled = true; return value })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(settled, false, '同步必须等待设置队列')
  release()
  await held
  const result = await status
  assert.equal(updateCalls, 1, '设置同步必须走队列')
  assert.equal(result.mode, 'on', '队列读取看到并发更新后的设置')
  assert.equal(current.memory.mode, 'on', '旧读取不能覆盖较新的内存设置')
  assert.equal((await loadCompanionSettings(dir)).memory.mode, 'on', '磁盘保留较新设置')
})
test('card_store_atomic_write_cleans_temp_after_failed_rename', async t => {
  const dir = await makeDataDir(t)
  const target = join(dir, 'book1.md')
  await mkdir(target)
  await assert.rejects(() => atomicWrite(target, '内容'))
  assert.deepEqual((await readdir(dir)).filter(name => name.endsWith('.tmp')), [])
  await rm(target, { recursive: true, force: true })
  await atomicWrite(target, '内容')
  assert.equal(await readFile(target, 'utf8'), '内容')
})
