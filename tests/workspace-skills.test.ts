import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { ensureWorkspaceSkills, writeAtomicFile } from '../src/host/modules/library/workspace-skills.ts'
import { workspaceSyncKey } from '../src/host/modules/library/workspace-prompt.ts'
import { enqueueWrite } from '../src/host/lib/write-queue.ts'
import { createReaderApi } from '../src/host/app.ts'
import { fakeContext, makeLibrary } from './support/api-helpers.ts'

function skillFile(root: string, name: string): string {
  return join(root, '.dsh', 'skills', name, 'SKILL.md')
}

test('workspace_skills_created_with_frontmatter', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-skills-'))
  t.after(() => rm(root, { recursive: true, force: true }))

  assert.equal(await ensureWorkspaceSkills(root, 'zh'), true)
  const notes = await readFile(skillFile(root, 'dsh-readpilot-notes'), 'utf8')
  assert.match(notes, /^---\nname: dsh-readpilot-notes\ndescription: Use when/)
  assert.match(notes, /dsh-readpilot:skill:begin/)
  assert.match(notes, /dsh-readpilot:skill:end/)
  assert.match(notes, /阅读笔记流程/)
  assert.match(notes, /reader_note/)
  assert.match(notes, /reader_notes/)
  assert.match(notes, /不要写“未保存”/)

  const memory = await readFile(skillFile(root, 'dsh-readpilot-memory'), 'utf8')
  assert.match(memory, /^---\nname: dsh-readpilot-memory\ndescription: Use when/)
  assert.match(memory, /阅读记忆流程/)
  assert.match(memory, /saved/)
  assert.equal(await ensureWorkspaceSkills(root, 'zh'), false)
})

test('workspace_skills_follow_language', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-skills-'))
  t.after(() => rm(root, { recursive: true, force: true }))

  await ensureWorkspaceSkills(root, 'zh')
  assert.equal(await ensureWorkspaceSkills(root, 'en'), true)
  const notes = await readFile(skillFile(root, 'dsh-readpilot-notes'), 'utf8')
  assert.match(notes, /^---\nname: dsh-readpilot-notes\ndescription: Use when/)
  assert.match(notes, /Reading notes workflow/)
  assert.doesNotMatch(notes, /阅读笔记流程/)
  assert.equal((notes.match(/dsh-readpilot:skill:begin/g) ?? []).length, 1)
})

test('workspace_skills_repair_missing_frontmatter', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-skills-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const file = skillFile(root, 'dsh-readpilot-notes')
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, '<!-- dsh-readpilot:skill:begin -->\n旧正文\n<!-- dsh-readpilot:skill:end -->\n', 'utf8')

  assert.equal(await ensureWorkspaceSkills(root, 'zh'), true)
  const repaired = await readFile(file, 'utf8')
  assert.match(repaired, /^---\nname: dsh-readpilot-notes\ndescription: Use when/)
  assert.match(repaired, /阅读笔记流程/)
  assert.doesNotMatch(repaired, /旧正文/)
  assert.equal((repaired.match(/dsh-readpilot:skill:begin/g) ?? []).length, 1)
})

test('workspace_skills_repair_empty_frontmatter', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-skills-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const file = skillFile(root, 'dsh-readpilot-notes')
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, '---\n---\n<!-- dsh-readpilot:skill:begin -->\n旧正文\n<!-- dsh-readpilot:skill:end -->\n', 'utf8')

  assert.equal(await ensureWorkspaceSkills(root, 'zh'), true)
  const repaired = await readFile(file, 'utf8')
  assert.match(repaired, /^---\nname: dsh-readpilot-notes\ndescription: Use when/)
  assert.equal(repaired.split('\n').filter(line => line === '---').length, 2)
  assert.match(repaired, /阅读笔记流程/)
  assert.doesNotMatch(repaired, /旧正文/)
})

test('workspace_skills_preserve_extra_frontmatter', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-skills-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const file = skillFile(root, 'dsh-readpilot-notes')
  await mkdir(dirname(file), { recursive: true })
  await writeFile(
    file,
    '---\nname: 旧技能\ndescription: 旧描述\nlicense: MIT\n---\n<!-- dsh-readpilot:skill:begin -->\n旧正文\n<!-- dsh-readpilot:skill:end -->\n',
    'utf8',
  )

  assert.equal(await ensureWorkspaceSkills(root, 'zh'), true)
  const repaired = await readFile(file, 'utf8')
  assert.match(repaired, /^---\nname: dsh-readpilot-notes\ndescription: Use when/)
  assert.match(repaired, /license: MIT/)
  assert.match(repaired, /阅读笔记流程/)
  assert.doesNotMatch(repaired, /旧正文|旧描述/)
})

test('workspace_skills_preserve_user_owned_file', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-skills-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const file = skillFile(root, 'dsh-readpilot-notes')
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, '用户自己的技能', 'utf8')

  assert.equal(await ensureWorkspaceSkills(root, 'zh'), true)
  assert.equal(await readFile(file, 'utf8'), '用户自己的技能')
})

/** BUG-377：技能同步同样只接受唯一完整标记，不能跨越重复标记改写用户内容。 */
test('workspace_skills_preserve_malformed_marker_file', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-skills-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const file = skillFile(root, 'dsh-readpilot-notes')
  await mkdir(dirname(file), { recursive: true })
  const original = [
    '---',
    'name: 用户技能',
    'description: 用户描述',
    '---',
    '用户开头',
    '<!-- dsh-readpilot:skill:begin -->',
    '用户正文',
    '<!-- dsh-readpilot:skill:begin -->',
    '<!-- dsh-readpilot:skill:end -->',
    '用户结尾',
  ].join('\n')
  await writeFile(file, original, 'utf8')

  assert.equal(await ensureWorkspaceSkills(root, 'zh'), true)
  assert.equal(await readFile(file, 'utf8'), original)
})

test('workspace_skills_repair_deleted_on_state', async t => {
  const { library, data } = await makeLibrary(t)
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  await api.configureLibrary({ path: library })
  const file = skillFile(library, 'dsh-readpilot-memory')
  await rm(file)

  const state = await api.state()
  assert.equal(state.promptSync.ok, true)
  const repaired = await readFile(file, 'utf8')
  assert.match(repaired, /name: dsh-readpilot-memory/)
  assert.match(repaired, /阅读记忆流程/)
})

test('workspace_skills_skip_empty_library', async () => {
  assert.equal(await ensureWorkspaceSkills('', 'zh'), false)
})

test('workspace_skills_atomic_write_cleans_temp_after_failed_rename', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-skills-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const target = join(root, 'SKILL.md')
  await mkdir(target)
  await assert.rejects(() => writeAtomicFile(target, '内容'))
  assert.deepEqual((await readdir(root)).filter(name => name.endsWith('.tmp')), [])
  await rm(target, { recursive: true, force: true })
  await writeAtomicFile(target, '内容')
  assert.equal(await readFile(target, 'utf8'), '内容')
})

test('workspace_skills_concurrent_sync_is_serialized', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-skills-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  t.after(() => release())
  const holder = enqueueWrite(workspaceSyncKey(root), () => gate)
  const order: string[] = []
  const syncing = Promise.all([
    ensureWorkspaceSkills(root, 'zh', { beforeSync: () => { order.push('zh') } }),
    ensureWorkspaceSkills(root, 'en', { beforeSync: () => { order.push('en') } }),
  ])
  assert.deepEqual(order, [], '队列被占用时同步任务不会同步开始')
  await Promise.resolve()
  assert.deepEqual(order, [], '队列被占用时同步任务不会在微任务里绕开队列')
  assert.equal(existsSync(skillFile(root, 'dsh-readpilot-notes')), false)
  release()
  await holder
  assert.deepEqual(await syncing, [true, true])
  assert.deepEqual(order, ['zh', 'en'])
  for (const name of ['dsh-readpilot-notes', 'dsh-readpilot-memory']) {
    const file = skillFile(root, name)
    const content = await readFile(file, 'utf8')
    assert.match(content, /# Reading (notes|memory) workflow/)
    assert.doesNotMatch(content, /# 阅读(笔记|记忆)流程/)
    assert.deepEqual((await readdir(dirname(file))).filter(entry => entry.endsWith('.tmp')), [])
  }
})
