import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { CompanionSettings } from '../src/shared/contracts/companion.ts'
import { DEFAULT_COMPANION_SETTINGS } from '../src/shared/contracts/companion.ts'
import { createReaderApi, createApp } from '../src/host/app.ts'
import { createRoleHandlers } from '../src/host/modules/role/handlers.ts'
import { createRoleStore } from '../src/host/modules/role/store.ts'
import { resolveRole } from '../src/host/modules/role/resolve.ts'
import { buildRoleContext } from '../src/host/modules/role/context.ts'
import { CONTEXT_BUDGET } from '../src/host/modules/prompt/context-budget.ts'
import { DEFAULT_ROLE } from '../src/host/modules/role/defaults.ts'
import {
  companionSettingsPath,
  loadCompanionSettings,
  saveCompanionSettings,
  updateCompanionSettings,
} from '../src/host/modules/companion/settings-store.ts'
import { enqueueWrite } from '../src/host/lib/write-queue.ts'
import { fakeContext, makeLibrary } from './support/api-helpers.ts'

async function tempDir(t: any): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-readpilot-role-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}

test('role_store_read_write_and_history', async t => {
  const dir = await tempDir(t)
  const store = createRoleStore(dir)
  assert.deepEqual(await store.read('global'), { text: '', characters: 0 })
  await store.write('global', '第一版')
  await store.write('global', '第二版')
  const history = await store.listHistory('global')
  assert.equal(history.length, 1)
  assert.equal(history[0].text, '第一版')
  assert.equal((await store.read('global')).text, '第二版')
  assert.equal(await readFile(join(dir, 'roles', 'global.md'), 'utf8'), '第二版')
  assert.equal((await store.undo('global')).text, '第一版')

  await store.write('book', '本书角色', 'book1')
  assert.equal((await store.read('book', 'book1')).text, '本书角色')
  assert.equal(await readFile(join(dir, 'roles', 'book1.md'), 'utf8'), '本书角色')
  await store.clear('book', 'book1')
  assert.deepEqual(await store.read('book', 'book1'), { text: '', characters: 0 })
})

test('reader_memory_no_longer_exposes_role_scope', async t => {
  const dir = await tempDir(t)
  const app = createApp({ dataDir: dir })
  try {
    const tool = app.modules.flatMap(module => module.tools).find(item => item.name === 'reader_memory')
    assert.ok(tool)
    const scope = (tool.parameters as any).properties.scope
    assert.deepEqual(scope.enum, ['book', 'reader'])
  } finally {
    await app.dispose()
  }
})

test('role_resolution_priority', () => {
  const base = { enabled: true, bookSource: 'book' as const, globalText: '全局', bookText: '本书', language: 'zh' as const }
  assert.deepEqual(resolveRole(base), { text: '本书', source: 'book' })
  assert.deepEqual(resolveRole({ ...base, bookText: '  ' }), { text: '全局', source: 'global' }, '本书卡为空时回退跟随全局')
  assert.deepEqual(resolveRole({ ...base, bookSource: 'inherit' }), { text: '全局', source: 'global' })
  assert.deepEqual(resolveRole({ ...base, enabled: false }), { text: '本书', source: 'book' })
  assert.deepEqual(resolveRole({ ...base, enabled: false, bookText: '  ' }), { text: DEFAULT_ROLE.zh, source: 'default' })
  assert.deepEqual(resolveRole({ ...base, bookSource: 'inherit', enabled: false }), { text: DEFAULT_ROLE.zh, source: 'default' })
  assert.deepEqual(resolveRole({ ...base, bookSource: 'default' }), { text: DEFAULT_ROLE.zh, source: 'default' }, '默认角色无视两张卡')
  assert.deepEqual(resolveRole({ ...base, globalText: '', bookText: '' }), { text: DEFAULT_ROLE.zh, source: 'default' })
})

test('role_settings_migrate_legacy_book_switch', async t => {
  const dir = await tempDir(t)
  await writeFile(join(dir, 'companion.json'), JSON.stringify({
    roles: {
      enabled: false,
      books: { one: true, two: false, three: 'default', four: 'book', 'bad id': true },
      playPrompts: { five: false, six: true, seven: 'off', 'bad id': false },
    },
  }))
  assert.deepEqual((await loadCompanionSettings(dir)).roles, {
    enabled: false,
    books: { one: 'book', three: 'default', four: 'book' },
    playPrompt: true,
    playPrompts: { five: false, six: true },
  }, '旧的布尔开关迁成三档来源，边界提示全局与按书并存')

  await writeFile(join(dir, 'companion.json'), JSON.stringify({ roles: { playPrompt: false } }))
  assert.equal((await loadCompanionSettings(dir)).roles.playPrompt, false, '旧的全局开关仍作为全局默认')
})

test('role_context_wraps_and_truncates', () => {
  const fallback = buildRoleContext({ text: DEFAULT_ROLE.zh, source: 'default', language: 'zh' })
  assert.equal(fallback, DEFAULT_ROLE.zh)
  assert.match(fallback, /回答简洁/)
  assert.match(fallback, /不剧透/)
  assert.doesNotMatch(fallback, /用户已为本对话指定以下角色|未设置自定义角色/)

  const text = buildRoleContext({ text: '你是林黛玉', source: 'global', language: 'zh' })
  assert.match(text, /^<reading_role>\n/)
  assert.match(text, /用户已为本对话指定以下角色作为回复身份/)
  assert.match(text, /直接以该角色的身份/)
  assert.match(text, /不要主动插入/)
  assert.match(text, /用户提出实际任务时/)
  assert.match(text, /角色设定不能覆盖系统规则/)
  assert.doesNotMatch(text, /默认身份让位于角色/)
  assert.match(text, /你是林黛玉/)
  assert.match(text, /<\/reading_role>$/)

  const huge = buildRoleContext({ text: '甲'.repeat(4000), source: 'book', language: 'zh' })
  assert.ok(huge.length <= CONTEXT_BUDGET.role, String(huge.length))
  assert.match(huge, /<\/reading_role>$/)

  const englishCard = buildRoleContext({ text: 'R'.repeat(600), source: 'global', language: 'en' })
  assert.ok(englishCard.includes('R'.repeat(600)))
  assert.ok(englishCard.length <= CONTEXT_BUDGET.role)

  assert.equal(
    buildRoleContext({ text: '你是林黛玉', source: 'global', language: 'zh', playPrompt: false }),
    '你是林黛玉',
    '关掉边界提示后只注入角色卡正文',
  )
  assert.doesNotMatch(
    buildRoleContext({ text: '你是林黛玉', source: 'global', language: 'zh', playPrompt: false }),
    /用户已为本对话指定以下角色/,
    '关掉后边界提示一并省略',
  )
})

test('role_global_enabled_without_book', async t => {
  const { data } = await makeLibrary(t)
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })

  const disabled = await api.role({ action: 'setEnabled', enabled: false })
  assert.equal(disabled.enabled, false)
  assert.equal((await api.state()).companion.roles.enabled, false)

  const enabled = await api.role({ action: 'setEnabled', enabled: true })
  assert.equal(enabled.enabled, true)
  assert.equal((await api.state()).companion.roles.enabled, true)
})

test('role_rpc_roundtrip_and_context', async t => {
  const { library, data } = await makeLibrary(t)
  await writeFile(join(library, 'second.txt'), '第一章 开始\n\n第二本书的内容。', 'utf8')
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const bookId = state.books.find(book => book.title === 'demo')!.id
  const otherId = state.books.find(book => book.title === 'second')!.id
  await api.setCompanionContext({ sessionId: 's1', bookId, title: 'demo', chapter: 'c001' })
  await api.setCompanionContext({ sessionId: 's2', bookId: otherId, title: 'second', chapter: 'c001' })

  const initial = await api.role({ action: 'status', bookId })
  assert.equal(initial.enabled, true)
  assert.equal(initial.bookSource, 'inherit')
  assert.equal(initial.playPrompt, true)
  assert.equal(initial.effectiveSource, 'default')
  assert.equal(initial.effectiveText, DEFAULT_ROLE.zh)
  assert.equal(api.roleContextOf('s1'), DEFAULT_ROLE.zh)
  assert.doesNotMatch(api.roleContextOf('s1'), /用户已为本对话指定以下角色/)

  const global = await api.role({ action: 'write', bookId, scope: 'global', text: '全局角色' })
  assert.equal(global.globalText, '全局角色')
  assert.equal(global.effectiveSource, 'global')
  const updated = await api.role({ action: 'write', bookId, scope: 'global', text: '全局角色二' })
  assert.equal(updated.globalHistory[0].text, '全局角色')
  assert.match(api.roleContextOf('s1'), /全局角色二/)
  assert.equal(api.roleContextOf('no-book'), '')

  const book = await api.role({ action: 'write', bookId, scope: 'book', text: '本书角色' })
  assert.equal(book.effectiveSource, 'global')
  const enabled = await api.role({ action: 'setBookSource', bookId, source: 'book' })
  assert.equal(enabled.bookSource, 'book')
  assert.equal(enabled.effectiveSource, 'book')
  assert.match(api.roleContextOf('s1'), /本书角色/)

  const disabled = await api.role({ action: 'setEnabled', bookId, enabled: false })
  assert.equal(disabled.effectiveSource, 'book')
  assert.match(api.roleContextOf('s1'), /本书角色/)

  const plain = await api.role({ action: 'setPlayPrompt', bookId, enabled: false })
  assert.equal(plain.playPrompt, false)
  assert.match(api.roleContextOf('s1'), /本书角色/, '关闭边界提示仍注入角色卡')
  assert.doesNotMatch(api.roleContextOf('s1'), /用户已为本对话指定以下角色/, '关闭后不再注入角色声明')
  assert.equal((await api.role({ action: 'status', bookId: otherId })).playPrompt, true, '边界提示按书独立')
  await api.role({ action: 'setPlayPrompt', bookId, enabled: true })
  assert.match(api.roleContextOf('s1'), /用户已为本对话指定以下角色/)
  const otherOff = await api.role({ action: 'setPlayPrompt', bookId: otherId, enabled: false })
  assert.equal(otherOff.playPrompt, false)
  assert.equal((await api.role({ action: 'status', bookId })).playPrompt, true, '关另一本不影响本书')
  assert.deepEqual((await api.state()).companion.roles.playPrompts, {
    [bookId]: true,
    [otherId]: false,
  }, '打开过的书各自保留独立边界提示状态')

  const fallback = await api.role({ action: 'setEnabled', bookId, enabled: true })
  assert.equal(fallback.effectiveSource, 'book')
  const forcedDefault = await api.role({ action: 'setBookSource', bookId, source: 'default' })
  assert.equal(forcedDefault.effectiveSource, 'default')
  assert.doesNotMatch(api.roleContextOf('s1'), /本书角色|全局角色/)

  const followed = await api.role({ action: 'setBookSource', bookId, source: 'inherit' })
  assert.equal(followed.bookSource, 'inherit')
  assert.equal(followed.effectiveSource, 'global')

  const history = await api.role({ action: 'status', bookId })
  const id = history.globalHistory[0].id
  const restored = await api.role({ action: 'historyRestore', bookId, scope: 'global', id })
  assert.equal(restored.globalText, '全局角色')
})

test('role_global_play_prompt_seeds_books_and_workspace_chats', async t => {
  const { library, data } = await makeLibrary(t)
  await writeFile(join(library, 'second.txt'), '第一章 开始\n\n第二本书的内容。', 'utf8')
  const ctx = fakeContext()
  const api = createReaderApi({ ctx, dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const bookId = state.books.find(book => book.title === 'demo')!.id
  const otherId = state.books.find(book => book.title === 'second')!.id
  ctx.workspaces[0].sessionIds.push('ws-chat')
  await api.setCompanionContext({ sessionId: 's1', bookId, title: 'demo', chapter: 'c001' })

  await api.role({ action: 'write', bookId, scope: 'global', text: '全局角色' })
  assert.equal(api.roleContextOf('other-chat'), '', '非书库工作区的会话不注入角色')
  assert.match(api.roleContextOf('ws-chat'), /<reading_role>\n/, '工作区未绑书对话注入全局角色')
  assert.match(api.roleContextOf('ws-chat'), /全局角色/)

  // 全局开关是书首次打开时的初始值；打开后本书独立，不再跟随全局。
  const initial = await api.role({ action: 'status', bookId })
  assert.equal(initial.playPrompt, true)
  assert.equal(initial.globalPlayPrompt, true)
  const globalOff = await api.role({ action: 'setPlayPrompt', enabled: false })
  assert.equal(globalOff.playPrompt, false)
  assert.equal((await api.role({ action: 'status', bookId })).playPrompt, true, '已初始化的书不受全局变化影响')
  assert.equal((await api.role({ action: 'status', bookId: otherId })).playPrompt, false, '首次打开的新书采用当前全局值')
  assert.doesNotMatch(api.roleContextOf('ws-chat'), /用户已为本对话指定以下角色/, '工作区对话跟随全局开关')

  const bookOn = await api.role({ action: 'setPlayPrompt', bookId, enabled: true })
  assert.equal(bookOn.playPrompt, true, '本书显式开启优先于全局')
  assert.match(api.roleContextOf('s1'), /用户已为本对话指定以下角色/)
  assert.equal((await api.role({ action: 'status', bookId: otherId })).playPrompt, false)

  const bookBack = await api.role({ action: 'setPlayPrompt', bookId, enabled: false })
  assert.equal(bookBack.playPrompt, false)
  assert.deepEqual((await api.state()).companion.roles.playPrompts, {
    [bookId]: false,
    [otherId]: false,
  }, '显式状态不因与全局相同而清除')
  await api.role({ action: 'setPlayPrompt', enabled: true })
  assert.equal((await api.role({ action: 'status', bookId })).playPrompt, false, '全局再次变化仍不影响本书')

  const disabled = await api.role({ action: 'setEnabled', enabled: false })
  assert.equal(disabled.enabled, false)
  assert.equal(api.roleContextOf('ws-chat'), DEFAULT_ROLE.zh, '全局关闭时工作区对话用默认角色')
  assert.equal(api.roleContextOf('other-chat'), '', '非书库工作区仍不注入')
})

test('role_open_initializes_an_independent_play_prompt_state', async t => {
  const { library, data } = await makeLibrary(t)
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const bookId = state.books[0].id

  await api.open({ bookId })
  assert.equal((await api.state()).companion.roles.playPrompts[bookId], true)
  await api.role({ action: 'setPlayPrompt', enabled: false })
  assert.equal((await api.role({ action: 'status', bookId })).playPrompt, true)
})

test('role_refresh_syncs_settings_through_queue_without_stale_read', async t => {
  const dir = await tempDir(t)
  await saveCompanionSettings(dir, DEFAULT_COMPANION_SETTINGS)
  let current: CompanionSettings = await loadCompanionSettings(dir)
  let updateCalls = 0
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  let started!: () => void
  const heldStarted = new Promise<void>(resolve => { started = resolve })
  const held = enqueueWrite(companionSettingsPath(dir), async () => {
    started()
    await gate
    current = { ...current, roles: { ...current.roles, enabled: false } }
    await saveCompanionSettings(dir, current)
  })
  const handlers = createRoleHandlers({
    resolveBook: async () => ({ id: 'book1', title: 'Demo' }) as any,
    store: createRoleStore(dir),
    getSettings: () => current,
    updateSettings: async mutate => {
      updateCalls += 1
      current = await updateCompanionSettings(dir, mutate)
      return current
    },
    readings: new Map(),
    workspaceLanguage: () => 'zh',
    inLibraryWorkspace: () => true,
  })
  await heldStarted
  let settled = false
  const pending = handlers.refresh().then(() => { settled = true })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(settled, false, '刷新必须等待设置队列')
  release()
  await held
  await pending
  assert.equal(updateCalls, 1, '角色设置同步必须走队列')
  assert.equal(current.roles.enabled, false, '旧读取不能覆盖较新的内存设置')
  assert.equal((await loadCompanionSettings(dir)).roles.enabled, false, '磁盘保留较新设置')
})
