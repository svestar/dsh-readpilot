import test from 'node:test'
import assert from 'node:assert/strict'
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import JSZip from 'jszip'
import { createReaderApi } from '../src/host/app.ts'
import { enqueueWrite } from '../src/host/lib/write-queue.ts'
import { companionSettingsPath, loadCompanionSettings, saveCompanionSettings } from '../src/host/modules/companion/settings-store.ts'
import { MAX_BACKUP_ENTRY_BYTES, assertArchiveLimits } from '../src/host/modules/backup/manifest.ts'
import { bindRuntime } from '../src/client/runtime.ts'
import { BackupPanel, Setup } from '../src/client/modules/library/panels.ts'
import { collectText, findAll } from './support/vdom.ts'
function fakeContext() {
  const workspaces: any[] = []
  return {
    workspaces,
    get(name: string) {
      if (name !== 'workspaceRegistry') return undefined
      return {
        archivedSessionIds: [],
        async resolveByPath(path: string) { return workspaces.find(workspace => workspace.path === path) },
        async create(path: string, title: string) {
          const workspace = { id: `ws-${workspaces.length + 1}`, path, title }
          workspaces.push(workspace); return workspace
        },
      }
    },
  }
}
async function makeRoot(t: any) {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-backup-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const [sourceLibrary, sourceData, targetLibrary, targetData] = ['source-books', 'source-data', 'target-books', 'target-data'].map(name => join(root, name))
  await Promise.all([mkdir(sourceLibrary, { recursive: true }), mkdir(targetLibrary, { recursive: true })])
  await writeFile(join(sourceLibrary, 'demo.txt'), '第一章 开始\n\n迁移测试内容。', 'utf8')
  return { sourceLibrary, sourceData, targetLibrary, targetData }
}

test('backup_restore_overwrites_matched_book_on_another_path', async t => {
  const { sourceLibrary, sourceData, targetLibrary, targetData } = await makeRoot(t)
  const source = createReaderApi({ ctx: fakeContext() as any, dataDir: sourceData })
  const sourceState = await source.configureLibrary({ path: sourceLibrary })
  const sourceBookId = sourceState.books[0].id
  await source.handleRpc('notes', {
    action: 'add',
    bookId: sourceBookId,
    chapterId: 'c001',
    blockIndex: 0,
    offset: 0,
    quote: '迁移测试内容',
    note: '跨 PC 批注',
  })
  await source.saveReadingProgress({ bookId: sourceBookId, chapterId: 'c001', percent: 42 })
  await source.setBookTags({ bookId: sourceBookId, tags: ['迁移'] })
  await source.handleRpc('noteFiles', {
    action: 'create',
    bookId: sourceBookId,
    kind: 'book',
    title: '整书笔记',
    body: '跨 PC 长笔记',
  })
  const backup = await source.backupExport()
  assert.ok(backup.manifest.books.some(book => book.bookId === sourceBookId))
  await copyFile(join(sourceLibrary, 'demo.txt'), join(targetLibrary, 'renamed-on-new-pc.txt'))
  const target = createReaderApi({ ctx: fakeContext() as any, dataDir: targetData })
  const seedState = await target.configureLibrary({ path: targetLibrary })
  await target.setCompanionSession({ bookId: seedState.books[0].id, sessionId: 'session-keep' })
  const restored = await target.backupRestore({
    archivePath: backup.path,
    libraryPath: targetLibrary,
  })
  assert.equal(restored.matched, 1)
  assert.equal(restored.skipped, 0)
  assert.equal(restored.notes, 1)
  assert.equal(restored.longNotes, 1)
  assert.ok(restored.snapshotPath.endsWith('.zip'))
  assert.equal(restored.state.settings.libraryDir, targetLibrary)
  assert.ok(restored.state.settings.workspaceId)
  const targetState = await target.state()
  assert.equal(targetState.books.length, 1)
  const targetBookId = targetState.books[0].id
  assert.notEqual(targetBookId, sourceBookId)
  const notes = await target.handleRpc('notes', { action: 'list', bookId: targetBookId })
  assert.equal(notes.value.notes.length, 1)
  assert.equal(notes.value.notes[0].note, '跨 PC 批注')
  assert.equal(notes.value.notes[0].bookId, targetBookId)
  assert.equal(targetState.progress[targetBookId].percent, 42)
  assert.equal(targetState.sessions[targetBookId].sessionId, 'session-keep')
  assert.deepEqual(targetState.tags[targetBookId], ['迁移'])
  const longNotes = await target.handleRpc('noteFiles', { action: 'list', bookId: targetBookId })
  assert.equal(longNotes.value.notes.length, 1)
  assert.equal(longNotes.value.notes[0].title, '整书笔记')
})

test('backup_restore_skips_books_missing_from_target_library', async t => {
  const { sourceLibrary, sourceData, targetLibrary, targetData } = await makeRoot(t)
  const source = createReaderApi({ ctx: fakeContext() as any, dataDir: sourceData })
  await source.configureLibrary({ path: sourceLibrary })
  const backup = await source.backupExport()
  await writeFile(join(targetLibrary, 'other.txt'), 'different content', 'utf8')
  const target = createReaderApi({ ctx: fakeContext() as any, dataDir: targetData })
  const restored = await target.backupRestore({
    archivePath: backup.path,
    libraryPath: targetLibrary,
  })
  assert.equal(restored.matched, 0)
  assert.equal(restored.skipped, 1)
  const state = await target.state()
  assert.equal(state.books.length, 1)
})
test('backup_restore_overwrites_target_data_and_snapshot_can_roll_back', async t => {
  const { sourceLibrary, sourceData, targetLibrary, targetData } = await makeRoot(t)
  const source = createReaderApi({ ctx: fakeContext() as any, dataDir: sourceData })
  const sourceState = await source.configureLibrary({ path: sourceLibrary })
  const sourceBookId = sourceState.books[0].id
  await source.handleRpc('notes', {
    action: 'add',
    bookId: sourceBookId,
    chapterId: 'c001',
    blockIndex: 0,
    offset: 0,
    quote: '迁移测试内容',
    note: '备份中的新批注',
  })
  await source.handleRpc('noteFiles', {
    action: 'create',
    bookId: sourceBookId,
    kind: 'book',
    title: '新长笔记',
    body: '备份中的内容',
  })
  await source.saveReadingProgress({ bookId: sourceBookId, chapterId: 'c001', percent: 42 })
  const backup = await source.backupExport()
  await copyFile(join(sourceLibrary, 'demo.txt'), join(targetLibrary, 'target.txt'))
  const target = createReaderApi({ ctx: fakeContext() as any, dataDir: targetData })
  const targetState = await target.configureLibrary({ path: targetLibrary })
  const targetBookId = targetState.books[0].id
  await target.handleRpc('notes', {
    action: 'add',
    bookId: targetBookId,
    chapterId: 'c001',
    blockIndex: 0,
    offset: 0,
    quote: '迁移测试内容',
    note: '目标原有批注',
  })
  await target.handleRpc('noteFiles', {
    action: 'create',
    bookId: targetBookId,
    kind: 'book',
    title: '原长笔记',
    body: '目标原有内容',
  })
  await target.saveReadingProgress({ bookId: targetBookId, chapterId: 'c001', percent: 10 })
  const restored = await target.backupRestore({ archivePath: backup.path, libraryPath: targetLibrary })
  const afterRestore = await target.state()
  const restoredId = afterRestore.books[0].id
  assert.equal(restored.notes, 1)
  assert.equal(restored.longNotes, 1)
  assert.equal((await target.handleRpc('notes', { action: 'list', bookId: restoredId })).value.notes[0].note, '备份中的新批注')
  assert.equal((await target.handleRpc('noteFiles', { action: 'list', bookId: restoredId })).value.notes[0].title, '新长笔记')
  assert.equal(afterRestore.progress[restoredId].percent, 42)
  const rolledBack = await target.backupRestore({ archivePath: restored.snapshotPath, libraryPath: targetLibrary })
  assert.equal(rolledBack.matched, 1)
  const afterRollback = await target.state()
  const rollbackId = afterRollback.books[0].id
  assert.equal((await target.handleRpc('notes', { action: 'list', bookId: rollbackId })).value.notes[0].note, '目标原有批注')
  assert.equal((await target.handleRpc('noteFiles', { action: 'list', bookId: rollbackId })).value.notes[0].title, '原长笔记')
  assert.equal(afterRollback.progress[rollbackId].percent, 10)
})
test('backup_skips_legacy_memory_role_files', async t => {
  const { sourceLibrary, sourceData, targetLibrary, targetData } = await makeRoot(t)
  const source = createReaderApi({ ctx: fakeContext() as any, dataDir: sourceData })
  await source.configureLibrary({ path: sourceLibrary })
  await mkdir(join(sourceData, 'memory', '.history', 'role'), { recursive: true })
  await writeFile(join(sourceData, 'memory', 'role.md'), 'role memory', 'utf8')
  await writeFile(join(sourceData, 'memory', '.history', 'role', '1-a.md'), 'role history', 'utf8')
  const backup = await source.backupExport()
  const zip = await JSZip.loadAsync(await readFile(backup.path))
  assert.equal(zip.file('data/memory/role.md'), null)
  assert.equal(zip.file('data/memory/.history/role/1-a.md'), null)
  await copyFile(join(sourceLibrary, 'demo.txt'), join(targetLibrary, 'target.txt'))
  const target = createReaderApi({ ctx: fakeContext() as any, dataDir: targetData })
  await target.backupRestore({ archivePath: backup.path, libraryPath: targetLibrary })
  await assert.rejects(readFile(join(targetData, 'memory', 'role.md'), 'utf8'))
})

test('backup_restore_migrates_presets_memory_and_companion', async t => {
  const { sourceLibrary, sourceData, targetLibrary, targetData } = await makeRoot(t)
  const source = createReaderApi({ ctx: fakeContext() as any, dataDir: sourceData })
  const sourceState = await source.configureLibrary({ path: sourceLibrary })
  const sourceBookId = sourceState.books[0].id
  await mkdir(join(sourceData, 'memory'), { recursive: true })
  await writeFile(join(sourceData, 'presets.json'), '{"version":3,"presets":[]}\n', 'utf8')
  await writeFile(join(sourceData, 'memory', `${sourceBookId}.md`), 'book memory', 'utf8')
  await writeFile(join(sourceData, 'memory', 'reader.md'), 'reader memory', 'utf8')
  await source.role({ action: 'write', bookId: sourceBookId, scope: 'global', text: 'global role' })
  await source.role({ action: 'write', bookId: sourceBookId, scope: 'book', text: 'book role' })
  await source.role({ action: 'setBookSource', bookId: sourceBookId, source: 'book' })
  await source.role({ action: 'setPlayPrompt', bookId: sourceBookId, enabled: false })
  await source.role({ action: 'setPlayPrompt', enabled: false })
  await source.setNoteContext({ bookId: sourceBookId, enabled: true })
  await source.setNotesGlobal({ enabled: true })
  await source.memory({ action: 'setBookReader', bookId: sourceBookId, state: 'off' })
  const backup = await source.backupExport()
  await copyFile(join(sourceLibrary, 'demo.txt'), join(targetLibrary, 'target.txt'))
  const target = createReaderApi({ ctx: fakeContext() as any, dataDir: targetData })
  const restored = await target.backupRestore({ archivePath: backup.path, libraryPath: targetLibrary })
  assert.equal(restored.matched, 1)
  const targetBookId = (await target.state()).books[0].id
  assert.equal(await readFile(join(targetData, 'memory', `${targetBookId}.md`), 'utf8'), 'book memory')
  assert.equal(await readFile(join(targetData, 'memory', 'reader.md'), 'utf8'), 'reader memory')
  assert.equal(await readFile(join(targetData, 'roles', 'global.md'), 'utf8'), 'global role')
  assert.equal(await readFile(join(targetData, 'roles', `${targetBookId}.md`), 'utf8'), 'book role')
  assert.equal((await target.role({ action: 'status', bookId: targetBookId })).bookSource, 'book')
  assert.equal(await readFile(join(targetData, 'presets.json'), 'utf8'), '{"version":3,"presets":[]}\n')
  assert.equal((await target.state()).companion.notes[targetBookId], true)
  assert.equal((await target.state()).companion.notesGlobal, true)
  assert.equal((await target.state()).companion.memory.bookReaders?.[targetBookId], 'off', '本书的全局记忆覆盖跟着换 id')
  assert.equal((await target.state()).companion.roles.playPrompt, false)
  assert.equal((await target.state()).companion.roles.playPrompts?.[targetBookId], false)
})

test('backup_restore_serializes_settings_writes_behind_queue', async t => {
  const { sourceLibrary, sourceData, targetLibrary, targetData } = await makeRoot(t)
  const source = createReaderApi({ ctx: fakeContext() as any, dataDir: sourceData })
  const sourceBookId = (await source.configureLibrary({ path: sourceLibrary })).books[0].id
  await source.setBookTags({ bookId: sourceBookId, tags: ['迁移'] })
  await source.setNotesGlobal({ enabled: true })
  const backup = await source.backupExport()
  await copyFile(join(sourceLibrary, 'demo.txt'), join(targetLibrary, 'target.txt'))
  const target = createReaderApi({ ctx: fakeContext() as any, dataDir: targetData })
  const targetBookId = (await target.configureLibrary({ path: targetLibrary })).books[0].id
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  const heldCompanion = enqueueWrite(companionSettingsPath(targetData), async () => {
    await gate
    await saveCompanionSettings(targetData, { ...(await loadCompanionSettings(targetData)), notesGlobal: false })
  })
  const metaFile = join(targetData, 'library-meta.json')
  const heldMeta = enqueueWrite(metaFile, async () => {
    await gate
    const meta = await readFile(metaFile, 'utf8').then(JSON.parse, () => ({}))
    await writeFile(metaFile, JSON.stringify({ ...meta, tags: { ...(meta.tags ?? {}), [targetBookId]: ['旧标签'] } }))
  })
  let settled = false
  const restoring = target.backupRestore({ archivePath: backup.path, libraryPath: targetLibrary }).then(value => { settled = true; return value })
  for (let attempt = 0; attempt < 16 && !settled; attempt += 1) await new Promise(resolve => setTimeout(resolve, 5))
  const blocked = !settled
  release()
  await Promise.all([heldCompanion, heldMeta])
  const restored = await restoring
  assert.equal(blocked, true, '恢复应等待同队列中的设置写入完成')
  assert.equal(restored.matched, 1)
  assert.equal((await loadCompanionSettings(targetData)).notesGlobal, true)
  assert.deepEqual((await target.state()).tags[targetBookId], ['迁移'])
})

test('backup_archive_rejects_oversized_uncompressed_entry', () => {
  const zip = {
    files: {
      big: {
        name: 'big',
        dir: false,
        _data: { uncompressedSize: MAX_BACKUP_ENTRY_BYTES + 1 },
      },
    },
  }
  assert.throws(() => assertArchiveLimits(zip as any), /超过 50 MB/)
})
function mountComponent(Component: (props: any) => any, initialProps: any) {
  let props = initialProps
  const states: any[] = []
  const previousDeps = new Map<number, readonly unknown[] | undefined>()
  let cursor = 0
  let pending: Array<{ slot: number; run: () => void | (() => void); deps?: readonly unknown[] }> = []
  let view: any = null
  const React = {
    createElement: (type: any, attrs: any, ...children: any[]) => ({ type, props: attrs ?? {}, children }),
    useState(initial: any) {
      const slot = cursor++
      if (!(slot in states)) states[slot] = typeof initial === 'function' ? initial() : initial
      return [states[slot], (value: any) => {
        const next = typeof value === 'function' ? value(states[slot]) : value
        if (!Object.is(next, states[slot])) { states[slot] = next; render() }
      }]
    },
    useEffect: (run: () => void | (() => void), deps?: readonly unknown[]) => { pending.push({ slot: cursor++, run, deps }) },
  }
  bindRuntime((name: string) => {
    if (name === 'react') return React
    if (name === 'react-dom') return { createPortal: (node: any) => node }
    if (name === '@deepseek-ai/dsh-client-ui-primitives/client') return { Modal: 'Modal', Tooltip: 'Tooltip', Toast: 'Toast' }
    throw new Error(`unexpected require: ${name}`)
  })
  const render = () => {
    cursor = 0
    pending = []
    view = Component(props)
    const effects = pending
    pending = []
    for (const effect of effects) {
      const previous = previousDeps.get(effect.slot)
      const unchanged = previous !== undefined && effect.deps !== undefined && previous.length === effect.deps.length
        && previous.every((item, index) => Object.is(item, effect.deps![index]))
      if (unchanged) continue
      previousDeps.set(effect.slot, effect.deps)
      effect.run()
    }
  }
  render()
  return {
    view: () => view,
    update(next: any) {
      props = { ...props, ...next }
      render()
    },
  }
}
const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0))
function backupProps(overrides: any = {}) {
  const calls = { exported: 0, restored: [] as Array<[string, string]>, pick: null as null | ((value: string) => void) }
  const props = {
    t: (key: string) => key,
    defaultLibraryPath: '/lib',
    onPick: (setPath: (value: string) => void) => { calls.pick = setPath },
    onExport: async () => {
      calls.exported += 1
      return { path: `/backup-${calls.exported}.zip`, manifest: { version: 1, createdAt: 0, appVersion: 'test', books: [] } }
    },
    onRestore: async (archivePath: string, libraryPath: string) => {
      calls.restored.push([archivePath, libraryPath])
      return { matched: 1, skipped: 0, notes: 0, longNotes: 0, snapshotPath: '/snap.zip', state: {} }
    },
    ...overrides,
  }
  return { props, calls }
}
function panelControls(view: any) {
  const inputs = findAll(view, (node: any) => node.type === 'input')
  const buttons = findAll(view, (node: any) => node.type === 'button')
  return { archiveInput: inputs[0], libraryInput: inputs[1], exportButton: buttons[0], pickButton: buttons[1], restoreButton: buttons[2] }
}

test('backup_panel_resets_confirmation_when_paths_change', async () => {
  const { props, calls } = backupProps()
  const mounted = mountComponent(BackupPanel, props)
  const controls = () => panelControls(mounted.view())
  controls().exportButton.props.onClick()
  await flush()
  assert.equal(controls().archiveInput.props.value, '/backup-1.zip')
  controls().restoreButton.props.onClick()
  assert.equal(collectText(controls().restoreButton), 'backupRestoreConfirm')
  controls().exportButton.props.onClick()
  await flush()
  assert.equal(controls().archiveInput.props.value, '/backup-2.zip')
  assert.equal(collectText(controls().restoreButton), 'restoreBackup')
  controls().restoreButton.props.onClick()
  controls().pickButton.props.onClick()
  assert.ok(calls.pick)
  calls.pick!('/picked-lib')
  assert.equal(controls().libraryInput.props.value, '/picked-lib')
  assert.equal(collectText(controls().restoreButton), 'restoreBackup')
  controls().restoreButton.props.onClick()
  mounted.update({ defaultLibraryPath: '/from-setup' })
  assert.equal(controls().libraryInput.props.value, '/from-setup')
  assert.equal(collectText(controls().restoreButton), 'restoreBackup')
  controls().restoreButton.props.onClick()
  controls().archiveInput.props.onChange({ target: { value: '/typed.zip' } })
  assert.equal(collectText(controls().restoreButton), 'restoreBackup')
  controls().restoreButton.props.onClick()
  controls().libraryInput.props.onChange({ target: { value: '/typed-lib' } })
  assert.equal(collectText(controls().restoreButton), 'restoreBackup')
  assert.equal(calls.restored.length, 0)
  controls().restoreButton.props.onClick()
  assert.equal(calls.restored.length, 0)
  controls().restoreButton.props.onClick()
  await flush()
  assert.deepEqual(calls.restored, [['/typed.zip', '/typed-lib']])
})

test('setup_syncs_path_when_library_dir_changes_after_restore', () => {
  const mounted = mountComponent(Setup, {
    t: (key: string) => key,
    initialPath: '',
    busy: false,
    onConfigure: () => {},
    onPick: () => {},
    onBackupExport: async () => ({ path: '/backup.zip', manifest: { version: 1, createdAt: 0, appVersion: 'test', books: [] } }),
    onBackupRestore: async () => ({
      matched: 1, skipped: 0, notes: 0, longNotes: 0, snapshotPath: '/snap.zip',
      state: { settings: { libraryDir: '/restored-lib' } },
    }),
  })
  const pathInput = () => findAll(mounted.view(), (node: any) => node.type === 'input')[0]
  assert.equal(pathInput().props.value, '')
  mounted.update({ initialPath: '/restored-lib' })
  assert.equal(pathInput().props.value, '/restored-lib')
})
