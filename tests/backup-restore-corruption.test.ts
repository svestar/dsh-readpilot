import test from 'node:test'
import assert from 'node:assert/strict'
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import JSZip from 'jszip'
import { createReaderApi } from '../src/host/app.ts'
import { NOTES_MARKER } from '../src/host/lib/notes-paths.ts'
import { fakeContext } from './support/api-helpers.ts'

async function prepare(t: any) {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-backup-corruption-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const [sourceLibrary, sourceData, targetLibrary] = ['source-books', 'source-data', 'target-books']
    .map(name => join(root, name))
  await Promise.all([mkdir(sourceLibrary, { recursive: true }), mkdir(targetLibrary, { recursive: true })])
  await writeFile(join(sourceLibrary, 'demo.txt'), '第一章 开始\n\n迁移测试内容。', 'utf8')
  await writeFile(join(sourceLibrary, 'extra.txt'), '第一章 另一本\n\n另一本书的内容。', 'utf8')
  for (const file of ['demo.txt', 'extra.txt']) await copyFile(join(sourceLibrary, file), join(targetLibrary, file))
  const source = createReaderApi({ ctx: fakeContext() as any, dataDir: sourceData })
  const books = (await source.configureLibrary({ path: sourceLibrary })).books
  return { root, source, books, demo: books.find(book => book.title === 'demo')!, targetLibrary }
}

/** 读入备份 zip，按需改写后另存，返回被测条目名。 */
async function rewriteArchive(
  archive: string,
  output: string,
  edit: (zip: JSZip) => Promise<string | void> | string | void,
): Promise<string> {
  const zip = await JSZip.loadAsync(await readFile(archive))
  const entry = await edit(zip)
  if (typeof entry !== 'string' || !entry) throw new Error('测试没有找到要改写的条目')
  await writeFile(output, await zip.generateAsync({ type: 'nodebuffer' }))
  return entry
}

async function withTarget(root: string, name: string, targetLibrary: string) {
  const dataDir = join(root, `target-data-${name}`)
  const target = createReaderApi({ ctx: fakeContext() as any, dataDir })
  const books = (await target.configureLibrary({ path: targetLibrary })).books
  const notesRoot = join(targetLibrary, 'notes')
  return { target, notesRoot, idOf: (title: string) => books.find(book => book.title === title)!.id }
}

test('backup_restore_reports_long_note_group_without_book_meta', async t => {
  const { root, source, books, demo, targetLibrary } = await prepare(t)
  for (const book of books) {
    await source.handleRpc('noteFiles', {
      action: 'create',
      bookId: book.id,
      kind: 'book',
      title: `${book.title} 长笔记`,
      body: '备份正文',
    })
  }
  const backup = await source.backupExport()
  const archive = join(root, 'missing-book-meta.zip')
  const entry = await rewriteArchive(backup.path, archive, async zip => {
    for (const name of Object.keys(zip.files)) {
      if (!name.startsWith('library-notes/') || !name.endsWith('/.book.json')) continue
      if (!(await zip.files[name].async('string')).includes(demo.id)) continue
      zip.remove(name)
      return name
    }
  })
  const { target, notesRoot, idOf } = await withTarget(root, 'missing-meta', targetLibrary)
  const demoId = idOf('demo')
  await target.handleRpc('noteFiles', { action: 'create', bookId: demoId, kind: 'book', title: '目标原有长笔记', body: '目标正文' })
  const restored = await target.backupRestore({ archivePath: archive, libraryPath: targetLibrary })

  assert.deepEqual(restored.failed, [{ entry, scope: 'longNotes', code: 'data-corrupt' }], '缺少归属文件的长笔记组按损坏报告')
  assert.equal(restored.longNotes, 0, '存在损坏组时整项跳过长笔记恢复')
  assert.equal(
    (await readdir(notesRoot)).filter(name => name !== NOTES_MARKER).length,
    1,
    '不得清理目标原有长笔记目录',
  )
  const list = await target.handleRpc('noteFiles', { action: 'list', bookId: demoId })
  assert.deepEqual(list.value.notes.map((note: any) => note.title), ['目标原有长笔记'])
})

test('backup_restore_keeps_notes_on_invalid_records', async t => {
  const { root, source, books, demo, targetLibrary } = await prepare(t)
  for (const book of books) {
    await source.handleRpc('notes', {
      action: 'add',
      bookId: book.id,
      chapterId: 'c001',
      blockIndex: 0,
      offset: 0,
      quote: '第一章',
      note: `${book.title} 的批注`,
    })
  }
  const backup = await source.backupExport()
  for (const [label, body] of [['null', '[null]'], ['empty', '[{}]']] as const) {
    const archive = join(root, `invalid-records-${label}.zip`)
    const entry = await rewriteArchive(backup.path, archive, zip => {
      const name = `data/notes/${demo.id}.json`
      assert.ok(zip.file(name))
      zip.file(name, body)
      return name
    })
    const { target, idOf } = await withTarget(root, label, targetLibrary)
    const demoId = idOf('demo')
    await target.handleRpc('notes', {
      action: 'add',
      bookId: demoId,
      chapterId: 'c001',
      blockIndex: 0,
      offset: 0,
      quote: '第一章',
      note: '目标原有批注',
    })
    const restored = await target.backupRestore({ archivePath: archive, libraryPath: targetLibrary })

    assert.deepEqual(restored.failed, [{ entry, scope: 'notes', code: 'data-corrupt' }], `无效批注记录（${body}）按损坏报告`)
    assert.equal(restored.notes, 1, '仅其他书的批注恢复')
    const list = await target.handleRpc('notes', { action: 'list', bookId: demoId })
    assert.deepEqual(list.value.notes.map((note: any) => note.note), ['目标原有批注'], '无效记录不得覆盖目标批注')
  }
})

test('backup_restore_reports_long_note_with_invalid_book_id', async t => {
  const { root, source, books, demo, targetLibrary } = await prepare(t)
  for (const book of books) {
    await source.handleRpc('noteFiles', {
      action: 'create',
      bookId: book.id,
      kind: 'book',
      title: `${book.title} 长笔记`,
      body: '备份正文',
    })
  }
  const backup = await source.backupExport()
  const archive = join(root, 'invalid-book-id.zip')
  const entry = await rewriteArchive(backup.path, archive, async zip => {
    for (const name of Object.keys(zip.files)) {
      if (!name.startsWith('library-notes/') || !name.endsWith('/.book.json')) continue
      const raw = await zip.files[name].async('string')
      if (!raw.includes(demo.id)) continue
      zip.file(name, JSON.stringify({ ...JSON.parse(raw), bookId: 'bad id!' }))
      return name
    }
  })
  const { target, notesRoot, idOf } = await withTarget(root, 'invalid-book-id', targetLibrary)
  const demoId = idOf('demo')
  await target.handleRpc('noteFiles', { action: 'create', bookId: demoId, kind: 'book', title: '目标原有长笔记', body: '目标正文' })
  const restored = await target.backupRestore({ archivePath: archive, libraryPath: targetLibrary })

  assert.deepEqual(restored.failed, [{ entry, scope: 'longNotes', code: 'data-corrupt' }], '非法 bookId 格式按损坏组报告')
  assert.equal(restored.longNotes, 0, '非法 bookId 必须在清理目标前中止长笔记恢复')
  assert.equal(
    (await readdir(notesRoot)).filter(name => name !== NOTES_MARKER).length,
    1,
    '不得清理目标原有长笔记目录',
  )
  const list = await target.handleRpc('noteFiles', { action: 'list', bookId: demoId })
  assert.deepEqual(list.value.notes.map((note: any) => note.title), ['目标原有长笔记'])
})

test('backup_restore_keeps_notes_on_invalid_record_fields', async t => {
  const { root, source, books, demo, targetLibrary } = await prepare(t)
  for (const book of books) {
    await source.handleRpc('notes', {
      action: 'add',
      bookId: book.id,
      chapterId: 'c001',
      blockIndex: 0,
      offset: 0,
      quote: '第一章',
      note: `${book.title} 的批注`,
    })
  }
  const backup = await source.backupExport()
  const cases: [string, (record: Record<string, unknown>) => void][] = [
    ['quote-type', record => { record.quote = 123 }],
    ['quote-missing', record => { delete record.quote }],
    ['kind-invalid', record => { record.kind = 'note' }],
    ['anchor-type', record => { record.start = '0' }],
  ]
  for (const [label, mutate] of cases) {
    const archive = join(root, `invalid-record-${label}.zip`)
    const entry = await rewriteArchive(backup.path, archive, async zip => {
      const name = `data/notes/${demo.id}.json`
      const records = JSON.parse(await zip.file(name)!.async('string'))
      mutate(records[0])
      zip.file(name, JSON.stringify(records))
      return name
    })
    const { target, idOf } = await withTarget(root, label, targetLibrary)
    const demoId = idOf('demo')
    await target.handleRpc('notes', {
      action: 'add',
      bookId: demoId,
      chapterId: 'c001',
      blockIndex: 0,
      offset: 0,
      quote: '第一章',
      note: '目标原有批注',
    })
    const restored = await target.backupRestore({ archivePath: archive, libraryPath: targetLibrary })

    assert.deepEqual(restored.failed, [{ entry, scope: 'notes', code: 'data-corrupt' }], `${label} 按损坏报告`)
    assert.equal(restored.notes, 1, '仅其他书的批注恢复')
    const list = await target.handleRpc('notes', { action: 'list', bookId: demoId })
    assert.deepEqual(list.value.notes.map((note: any) => note.note), ['目标原有批注'], `${label} 不得覆盖目标批注`)
  }
})

test('backup_restore_rejects_invalid_nested_companion_shape', async t => {
  const { root, source, targetLibrary } = await prepare(t)
  const backup = await source.backupExport()
  const cases: [string, unknown][] = [
    ['memory-books-array', { memory: { mode: 'off', books: ['on'] } }],
    ['role-books-value', { roles: { books: { demo: 'chapter' } } }],
    ['notes-value', { notes: { demo: 'yes' } }],
  ]
  for (const [label, body] of cases) {
    const { target } = await withTarget(root, label, targetLibrary)
    const path = join(root, `target-data-${label}`, 'companion.json')
    const raw = `${JSON.stringify(body)}\n`
    await writeFile(path, raw, 'utf8')
    await assert.rejects(
      target.backupRestore({ archivePath: backup.path, libraryPath: targetLibrary }),
      (error: any) => {
        assert.equal(error.code, 'data-corrupt')
        assert.match(error.message, /companion\.json/)
        return true
      },
      `${label} 的嵌套结构必须在写入前中止`,
    )
    assert.equal(await readFile(path, 'utf8'), raw, `${label} 的原始字节必须保留`)
  }
})

test('backup_restore_rejects_target_files_with_wrong_root_type', async t => {
  const { root, source, targetLibrary } = await prepare(t)
  const backup = await source.backupExport()
  const cases = [
    ['companion', 'companion.json'],
    ['progress', 'progress.json'],
    ['meta', 'library-meta.json'],
  ] as const
  for (const [label, file] of cases) {
    const { target } = await withTarget(root, label, targetLibrary)
    const path = join(root, `target-data-${label}`, file)
    await writeFile(path, '[]', 'utf8')
    await assert.rejects(
      target.backupRestore({ archivePath: backup.path, libraryPath: targetLibrary }),
      (error: any) => {
        assert.equal(error.code, 'data-corrupt')
        assert.match(error.message, new RegExp(file.replace('.', '\\.')))
        return true
      },
      `${file} 的数组根结构必须在写入前中止`,
    )
    assert.equal(await readFile(path, 'utf8'), '[]', `${file} 的原始字节必须保留`)
  }
})
