import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadSessions } from '../src/host/modules/companion/session-store.ts'
import { createNotesStore } from '../src/host/modules/notes/store.ts'
import { BOOK_META_FILE, ensureBookDir, findBookDir } from '../src/host/modules/notes/files/paths.ts'
import { createPromptPresetStore } from '../src/host/modules/prompts/store.ts'

async function makeDataDir(t: any) {
  const dataDir = await mkdtemp(join(tmpdir(), 'dsh-readpilot-corrupt-'))
  t.after(() => rm(dataDir, { recursive: true, force: true }))
  return dataDir
}

test('notes_corrupt_file_fails_add_and_leaves_bytes_untouched', async t => {
  const dataDir = await makeDataDir(t)
  await mkdir(join(dataDir, 'notes'), { recursive: true })
  const path = join(dataDir, 'notes', 'book-1.json')
  const broken = '[{"id":"note-1","bookId":"book-1"}'
  await writeFile(path, broken, 'utf8')

  const store = createNotesStore(dataDir)
  await assert.rejects(store.add('book-1', {
    chapterId: 'c001',
    blockIndex: 0,
    offset: 0,
    quote: '引用',
    note: '批注',
  }), /JSON 文件损坏/)
  assert.equal(await readFile(path, 'utf8'), broken, '损坏的批注文件不得被覆盖')
})

test('prompts_corrupt_presets_file_fails_without_resetting', async t => {
  const dataDir = await makeDataDir(t)
  const path = join(dataDir, 'presets.json')
  const broken = '{"version":5,"overrides":'
  await writeFile(path, broken, 'utf8')

  const store = createPromptPresetStore(dataDir)
  await assert.rejects(store.list('zh'), /JSON 文件损坏/)
  await assert.rejects(store.save({ title: '新预设', template: '模板' }), /JSON 文件损坏/)
  assert.equal(await readFile(path, 'utf8'), broken, '损坏的预设文件不得被覆盖')
})

test('companion_corrupt_sessions_file_fails_without_resetting', async t => {
  const dataDir = await makeDataDir(t)
  const path = join(dataDir, 'sessions.json')
  const broken = '{"book-1":{"sessionId":'
  await writeFile(path, broken, 'utf8')

  await assert.rejects(loadSessions(dataDir), /JSON 文件损坏/)
  assert.equal(await readFile(path, 'utf8'), broken, '损坏的会话文件不得被覆盖')
})

test('note_files_corrupt_book_meta_is_reported_and_kept', async t => {
  const dataDir = await makeDataDir(t)
  const root = join(dataDir, 'notes')
  const dir = join(root, 'demo-book')
  await mkdir(dir, { recursive: true })
  const metaPath = join(dir, BOOK_META_FILE)
  const broken = '{"version":1,"bookId":'
  await writeFile(metaPath, broken, 'utf8')

  await assert.rejects(findBookDir(root, 'book-1'), /JSON 文件损坏/)
  await assert.rejects(ensureBookDir(root, { id: 'book-1', title: '书' }), /JSON 文件损坏/)
  assert.equal(await readFile(metaPath, 'utf8'), broken, '损坏的归属文件不得被覆盖')
})
