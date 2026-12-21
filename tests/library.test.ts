import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { bookIdFor, findBookByKey, scanLibrary } from '../src/host/modules/library/book.ts'
import { loadSettings } from '../src/host/modules/library/settings.ts'
import { NOTES_MARKER } from '../src/host/lib/notes-paths.ts'
import { createReaderApi } from '../src/host/app.ts'
import { BookCard } from '../src/client/modules/library/BookCard.ts'
import { bindFakeRuntime, findAll } from './support/vdom.ts'
import { fakeContext } from './support/api-helpers.ts'

test('scan_lists_books', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-library-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await writeFile(join(root, 'a.txt'), 'hello', 'utf8')
  await writeFile(join(root, 'b.md'), '# b', 'utf8')
  await writeFile(join(root, 'c.pdf'), '%PDF-1.7', 'utf8')
  await writeFile(join(root, 'skip.log'), 'ignored', 'utf8')
  await writeFile(join(root, 'AGENTS.md'), '# instructions', 'utf8')

  const books = await scanLibrary(root)
  assert.deepEqual(books.map(book => book.title).sort(), ['a', 'b', 'c'])
  assert.equal(books.find(book => book.title === 'a')!.supported, true)
  assert.equal(books.find(book => book.title === 'c')!.supported, true)
  assert.equal(findBookByKey(books, 'b')!.title, 'b')
  assert.equal(findBookByKey(books, 'missing'), undefined)
})

test('book_id_is_stable', () => {
  const first = bookIdFor('E:\\Books\\demo.txt')
  const second = bookIdFor('E:\\Books\\demo.txt')
  assert.equal(first, second)
  assert.notEqual(first, bookIdFor('E:\\Books\\other.txt'))
})

test('scan_skips_reader_notes_dir', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-library-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await writeFile(join(root, 'a.txt'), 'hello', 'utf8')
  await mkdir(join(root, 'notes', '三体-abcdef12'), { recursive: true })
  await writeFile(join(root, 'notes', '三体-abcdef12', 'fake.md'), '# fake', 'utf8')

  const before = await scanLibrary(root)
  assert.ok(before.some(book => book.title === 'fake'))

  await writeFile(join(root, 'notes', '三体-abcdef12', '.book.json'), '{"version":1,"bookId":"abcdef1234567890"}\n', 'utf8')
  await writeFile(join(root, 'notes', NOTES_MARKER), 'dsh-readpilot notes\n', 'utf8')
  const after = await scanLibrary(root)
  assert.equal(after.some(book => book.title === 'fake'), false)
  assert.ok(after.some(book => book.title === 'a'))
})

test('book_cover_url_uses_content_key', () => {
  bindFakeRuntime()
  const coverSrc = (overrides: Record<string, unknown> = {}) => {
    const view = BookCard({
      t: (key: string) => key,
      book: {
        id: 'b1', title: '书', format: 'epub', size: 1, mtimeMs: 1000,
        contentKey: 'content-key-a', progress: null, ...overrides,
      } as any,
      tags: [], status: null, rating: 0, showCover: true,
      onOpen: () => {}, onEditTags: () => {},
    } as any)
    return findAll(view, node => node.type === 'img')[0].props.src as string
  }
  assert.match(coverSrc(), /\/api\/dsh-readpilot\/cover\?bookId=b1&v=content-key-a$/)
  const replaced = coverSrc({ contentKey: 'content-key-b' })
  assert.notEqual(replaced, coverSrc(), '保留时间戳替换后封面 URL 应随内容指纹变化')
  assert.match(coverSrc({ contentKey: '' }), /&v=1000$/, '旧记录缺少 contentKey 时回退 mtime')
})

test('state_keeps_books_when_sessions_file_is_corrupt', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-library-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const library = join(root, 'books')
  const data = join(root, 'data')
  await mkdir(library, { recursive: true })
  await writeFile(join(library, 'a.txt'), 'hello', 'utf8')
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  await api.configureLibrary({ path: library })
  const file = join(data, 'sessions.json')
  const broken = '{"book-1":{"sessionId":'
  await writeFile(file, broken, 'utf8')

  const state = await api.state()
  assert.equal(state.books.length, 1, '会话映射损坏不影响书目')
  assert.deepEqual(state.sessions, {})
  assert.equal((await api.rescan()).books.length, 1)
  assert.equal(await readFile(file, 'utf8'), broken, '降级读取不得改写损坏的会话文件')
})

test('settings_corrupt_file_is_reported_and_kept', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-library-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const data = join(root, 'data')
  await mkdir(data, { recursive: true })
  const file = join(data, 'settings.json')
  const broken = '{"libraryDir":'
  await writeFile(file, broken, 'utf8')

  await assert.rejects(loadSettings(data), /JSON 文件损坏/)
  assert.equal(await readFile(file, 'utf8'), broken, '损坏的设置文件不得被默认值覆盖')
})
