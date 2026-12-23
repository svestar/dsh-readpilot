import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createBookParser } from '../src/host/modules/reading/parse.ts'
import { cachePath } from '../src/host/lib/data-paths.ts'
import { saveBookCache } from '../src/host/modules/reading/cache-store.ts'

test('parse_cache_reparses_when_parser_version_changes', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-cache-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const dataDir = join(root, 'data')
  const file = join(root, 'book.md')
  const fixed = new Date('2020-01-01T00:00:00Z')
  const markdown = [
    '# 第一章',
    '',
    '- 列表项：',
    '',
    '    ```ts',
    '# 假标题',
    'const a = 1',
    '    ```',
    '',
    '# 第二章',
  ].join('\n')
  await writeFile(file, markdown, 'utf8')
  await utimes(file, fixed, fixed)
  const info = await stat(file)
  const book = {
    id: 'book3',
    title: 'book',
    path: file,
    format: 'md',
    supported: true,
    size: info.size,
    mtimeMs: info.mtimeMs,
    contentKey: 'key-a',
  } as any
  await saveBookCache(dataDir, book.id, {
    parserVersion: 13,
    source: { path: file, mtimeMs: info.mtimeMs, size: info.size, contentKey: 'key-a' },
    title: 'book',
    author: '',
    chars: 7,
    chapters: [
      { id: 'c001', title: '第一章', blocks: [{ type: 'p', text: '旧正文' }], chars: 3 },
      { id: 'c002', title: '假标题', blocks: [{ type: 'p', text: '# 假标题' }], chars: 5 },
      { id: 'c003', title: '第二章', blocks: [], chars: 0 },
    ],
  } as any)

  const parser = createBookParser({ dataDir })
  const record = await parser.ensureParsed(book)
  assert.equal(record.parserVersion, 14)
  assert.deepEqual(record.chapters.map(chapter => chapter.title), ['第一章', '第二章'])
  const saved = JSON.parse(await readFile(cachePath(dataDir, book.id), 'utf8'))
  assert.equal(saved.parserVersion, record.parserVersion)
  assert.deepEqual(saved.chapters.map((chapter: { title: string }) => chapter.title), ['第一章', '第二章'])
})
