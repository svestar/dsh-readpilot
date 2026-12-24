import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  ensureWorkspacePrompt,
  readWorkspacePromptLanguage,
  workspaceSyncKey,
  writeWorkspacePromptFile,
} from '../src/host/modules/library/workspace-prompt.ts'
import { enqueueWrite } from '../src/host/lib/write-queue.ts'
import {
  PROMPT_RULES,
  READING_PROMPT,
  READING_PROMPT_EN,
  readingPrompt,
} from '../src/host/modules/prompt/catalog.ts'
import { createWorkspaceSync } from '../src/host/modules/library/state.ts'
import { loadSettings } from '../src/host/modules/library/settings.ts'
import { createReaderApi } from '../src/host/app.ts'
import { fakeContext, makeLibrary } from './support/api-helpers.ts'

test('workspace_prompt_created_and_managed', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-prompt-'))
  t.after(() => rm(root, { recursive: true, force: true }))

  assert.equal(await ensureWorkspacePrompt(root, 'zh'), true)
  const created = await readFile(join(root, 'AGENTS.md'), 'utf8')
  assert.match(created, /dsh-readpilot:prompt:begin/)
  assert.match(created, /dsh-readpilot:prompt:end/)
  assert.match(created, /workspace-language:zh/)
  assert.doesNotMatch(created, /version:/)
  assert.ok(created.includes(READING_PROMPT))
  assert.ok(created.includes(readingPrompt('zh')))
  assert.ok(created.includes('reader_context'))

  assert.equal(await ensureWorkspacePrompt(root, 'zh'), false)
  await writeFile(join(root, 'AGENTS.md'), `# 用户说明\n\n保留我。\n\n${created}`, 'utf8')
  assert.equal(await ensureWorkspacePrompt(root, 'zh'), false)
  const preserved = await readFile(join(root, 'AGENTS.md'), 'utf8')
  assert.match(preserved, /保留我/)
  assert.equal((preserved.match(/dsh-readpilot:prompt:begin/g) ?? []).length, 1)
  assert.equal((preserved.match(/dsh-readpilot:prompt:end/g) ?? []).length, 1)
})

test('workspace_prompt_atomic_write_cleans_temp_after_failed_rename', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-prompt-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const target = join(root, 'AGENTS.md')
  await mkdir(target)
  await assert.rejects(() => writeWorkspacePromptFile(target, '内容'))
  assert.deepEqual((await readdir(root)).filter(name => name.endsWith('.tmp')), [])
  await rm(target, { recursive: true, force: true })
  await writeWorkspacePromptFile(target, '内容')
  assert.equal(await readFile(target, 'utf8'), '内容')
})

test('workspace_prompt_concurrent_sync_is_serialized', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-prompt-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  t.after(() => release())
  const holder = enqueueWrite(workspaceSyncKey(root), () => gate)
  const order: string[] = []
  const syncing = Promise.all([
    ensureWorkspacePrompt(root, 'zh', { beforeSync: () => { order.push('zh') } }),
    ensureWorkspacePrompt(root, 'en', { beforeSync: () => { order.push('en') } }),
  ])
  assert.deepEqual(order, [], '队列被占用时同步任务不会同步开始')
  await Promise.resolve()
  assert.deepEqual(order, [], '队列被占用时同步任务不会在微任务里绕开队列')
  assert.equal(existsSync(join(root, 'AGENTS.md')), false)
  release()
  await holder
  assert.deepEqual(await syncing, [true, true])
  assert.deepEqual(order, ['zh', 'en'])
  const content = await readFile(join(root, 'AGENTS.md'), 'utf8')
  assert.match(content, /workspace-language:en/)
  assert.equal((content.match(/dsh-readpilot:prompt:begin/g) ?? []).length, 1)
  assert.deepEqual((await readdir(root)).filter(name => name.endsWith('.tmp')), [])
})

test('workspace_prompt_omits_tool_list', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-prompt-tools-'))
  t.after(() => rm(root, { recursive: true, force: true }))

  await ensureWorkspacePrompt(root, 'zh')
  const chinese = await readFile(join(root, 'AGENTS.md'), 'utf8')
  assert.doesNotMatch(chinese, /\*\*核心工具\*\*/)
  assert.doesNotMatch(chinese, /^- `reader_/m)

  await ensureWorkspacePrompt(root, 'en')
  const english = await readFile(join(root, 'AGENTS.md'), 'utf8')
  assert.doesNotMatch(english, /\*\*Core tools\*\*/)
  assert.doesNotMatch(english, /^- `reader_/m)
})

test('workspace_prompt_follows_requested_language', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-prompt-'))
  t.after(() => rm(root, { recursive: true, force: true }))

  assert.equal(await ensureWorkspacePrompt(root, 'en'), true)
  const english = await readFile(join(root, 'AGENTS.md'), 'utf8')
  assert.match(english, /workspace-language:en/)
  assert.match(english, /## Reading assistant/)
  assert.ok(english.includes(readingPrompt('en')))

  assert.equal(await ensureWorkspacePrompt(root, 'en'), false)
  assert.equal(await ensureWorkspacePrompt(root, 'zh'), true)
  const chinese = await readFile(join(root, 'AGENTS.md'), 'utf8')
  assert.match(chinese, /workspace-language:zh/)
  assert.match(chinese, /## 阅读助手/)
  assert.ok(chinese.includes(readingPrompt('zh')))
})

test('workspace_prompt_migrates_legacy_block_via_configure', async t => {
  const { library, data } = await makeLibrary(t)
  await writeFile(
    join(library, 'AGENTS.md'),
    '用户说明\n\n<!-- dsh-readpilot:prompt:begin -->\n旧内容\n<!-- dsh-readpilot:prompt:end -->\n',
    'utf8',
  )
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library, locale: 'en' })
  assert.equal(state.settings.workspaceLanguage, 'zh')

  const content = await readFile(join(library, 'AGENTS.md'), 'utf8')
  assert.match(content, /用户说明/)
  assert.match(content, /workspace-language:zh/)
  assert.ok(content.includes(READING_PROMPT))
  assert.equal(content.includes(READING_PROMPT_EN), false)
})

test('workspace_prompt_replaces_managed_block', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-prompt-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await writeFile(join(root, 'AGENTS.md'), '<!-- dsh-readpilot:prompt:begin -->\n旧内容\n<!-- dsh-readpilot:prompt:end -->\n', 'utf8')

  assert.equal(await ensureWorkspacePrompt(root, 'zh'), true)
  const content = await readFile(join(root, 'AGENTS.md'), 'utf8')
  assert.doesNotMatch(content, /旧内容/)
  assert.ok(content.includes(READING_PROMPT))
})

/** BUG-377：孤立或重复的受管标记不能被当成块端点；同步失败但用户原文保持不变。 */
test('workspace_prompt_malformed_markers_preserve_user_text', async t => {
  const cases = [
    '保留开头\n<!-- dsh-readpilot:prompt:begin -->\n孤立开头后的用户正文\n',
    '<!-- dsh-readpilot:prompt:end -->\n孤立结尾后的用户正文\n',
    '<!-- dsh-readpilot:prompt:begin -->\n第一个开头\n<!-- dsh-readpilot:prompt:begin -->\n第二个开头\n<!-- dsh-readpilot:prompt:end -->\n',
  ]
  for (const original of cases) {
    const { library, data } = await makeLibrary(t)
    const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
    await api.configureLibrary({ path: library })
    await writeFile(join(library, 'AGENTS.md'), original, 'utf8')

    const first = await api.state()
    assert.equal(first.promptSync.ok, false)
    assert.equal(await readFile(join(library, 'AGENTS.md'), 'utf8'), original)
    const second = await api.state()
    assert.equal(second.promptSync.ok, false)
    assert.equal(await readFile(join(library, 'AGENTS.md'), 'utf8'), original)
  }
})

test('workspace_prompt_repairs_deleted_block_on_state', async t => {
  const { library, data } = await makeLibrary(t)
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const first = await api.configureLibrary({ path: library })
  assert.equal(first.promptSync.ok, true)

  await rm(join(library, 'AGENTS.md'))
  const second = await api.state()
  assert.equal(second.promptSync.ok, true)
  const repaired = await readFile(join(library, 'AGENTS.md'), 'utf8')
  assert.match(repaired, /dsh-readpilot:prompt:begin/)
  assert.ok(repaired.includes('reader_context'))
})

test('workspace_prompt_sync_reports_failure', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-sync-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const missing = join(root, 'missing')
  const settings = { libraryDir: missing, workspaceId: null, workspaceLanguage: 'zh' as const }
  const sync = createWorkspaceSync(async () => settings)

  const status = await sync.syncFor(settings)
  assert.equal(status.ok, false)
  assert.ok(status.error)
})

test('workspace_language_settings_win_over_prompt_marker', async t => {
  const { library, data } = await makeLibrary(t)
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const first = await api.configureLibrary({ path: library, locale: 'en' })
  assert.equal(first.settings.workspaceLanguage, 'en')

  const file = join(library, 'AGENTS.md')
  const english = await readFile(file, 'utf8')
  await writeFile(file, english.replace('workspace-language:en', 'workspace-language:zh'), 'utf8')

  const state = await api.state()
  assert.equal(state.settings.workspaceLanguage, 'en')
  const repaired = await readFile(file, 'utf8')
  assert.match(repaired, /workspace-language:en/)
  assert.ok(repaired.includes(READING_PROMPT_EN))
})

test('workspace_language_reads_legacy_marker_version', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-legacy-marker-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await writeFile(
    join(root, 'AGENTS.md'),
    '<!-- dsh-readpilot:prompt:begin -->\n<!-- dsh-readpilot:workspace-language:en;version:4 -->\n旧内容\n<!-- dsh-readpilot:prompt:end -->\n',
    'utf8',
  )

  assert.equal(await readWorkspacePromptLanguage(root), 'en')
})

test('workspace_language_migrates_from_marker_when_settings_missing', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-language-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const library = join(root, 'books')
  const data = join(root, 'data')
  await mkdir(library, { recursive: true })
  await mkdir(data, { recursive: true })
  await ensureWorkspacePrompt(library, 'en')
  await writeFile(join(data, 'settings.json'), JSON.stringify({ libraryDir: library, workspaceId: 'w1' }), 'utf8')

  assert.equal((await loadSettings(data)).workspaceLanguage, 'en')
})

test('reading_prompt_defers_notes_and_memory_to_skills', () => {
  const zh = readingPrompt('zh')
  const en = readingPrompt('en')
  assert.doesNotMatch(zh, /dsh-readpilot-notes|dsh-readpilot-memory/)
  assert.doesNotMatch(zh, /记忆默认关闭|只在用户明确要求时写笔记/)
  assert.doesNotMatch(en, /dsh-readpilot-notes|dsh-readpilot-memory/)
  assert.doesNotMatch(en, /Memory is off by default|Write notes only when/)
})

test('reading_prompt_zh_en_have_same_structure', () => {
  const zh = readingPrompt('zh')
  const en = readingPrompt('en')
  const numbered = (text: string) => text.split('\n').filter(line => /^\d+\./.test(line))

  assert.equal(numbered(zh).length, PROMPT_RULES.length)
  assert.equal(numbered(en).length, PROMPT_RULES.length)
  assert.ok(zh.length < 3200, String(zh.length))
  assert.ok(en.length < 3800, String(en.length))
})

test('reading_prompt_catalog_rules_have_stable_ids', () => {
  const ids = PROMPT_RULES.map(rule => rule.id)
  assert.equal(new Set(ids).size, ids.length)
  assert.ok(ids.every(id => /^[a-z][a-z0-9-]*$/.test(id)))
  for (const rule of PROMPT_RULES) {
    assert.ok(rule.zh.trim())
    assert.ok(rule.en.trim())
    assert.ok(readingPrompt('zh').includes(rule.zh))
    assert.ok(readingPrompt('en').includes(rule.en))
  }
})

test('reading_prompt_matches_golden_snapshot', async () => {
  assert.equal(
    readingPrompt('zh'),
    await readFile(new URL('./fixtures/reading-prompt.zh.txt', import.meta.url), 'utf8'),
  )
  assert.equal(
    readingPrompt('en'),
    await readFile(new URL('./fixtures/reading-prompt.en.txt', import.meta.url), 'utf8'),
  )
})
