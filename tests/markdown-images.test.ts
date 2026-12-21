import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, utimes, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createReaderApi } from '../src/host/app.ts'
import { rewriteInlineImages } from '../src/host/modules/reading/markdown-images.ts'
import { fakeContext, makeLibrary } from './support/api-helpers.ts'

function imageSrc(block: any): string {
  assert.equal(block.type, 'image')
  return block.src as string
}

function versionOf(src: string): string {
  return new URL(src, 'http://localhost').searchParams.get('v') ?? ''
}

test('chapter_keeps_external_and_data_image_blocks', async t => {
  const { library, data } = await makeLibrary(t)
  const markdown = [
    '# 图片',
    '',
    '![外链](https://example.com/a.png)',
    '',
    '![数据](data:image/png;base64,AAAA)',
    '',
    '![接口](/api/dsh-readpilot/cover?bookId=x)',
    '',
    '![相对](images/rel.png)',
  ].join('\n')
  await writeFile(join(library, 'kinds.md'), markdown, 'utf8')
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const book = state.books.find((item: any) => item.title === 'kinds')!
  const opened = await api.open({ bookId: book.id })
  const chapter = await api.chapter({ bookId: book.id, chapterId: opened.toc[0].id })
  const images = chapter.blocks.filter((block: any) => block.type === 'image').map(imageSrc)
  assert.deepEqual(images.slice(0, 3), [
    'https://example.com/a.png',
    'data:image/png;base64,AAAA',
    '/api/dsh-readpilot/cover?bookId=x',
  ])
  assert.match(images[3], /^\/api\/dsh-readpilot\/book-asset\?bookId=/)
  assert.match(images[3], /images%2Frel\.png/)
})

test('book_asset_decodes_percent_encoded_image_paths', async t => {
  const { root, library, data } = await makeLibrary(t)
  await mkdir(join(library, 'images'), { recursive: true })
  await writeFile(join(library, 'images', 'my pic.png'), Buffer.from('png-bytes'))
  await writeFile(join(root, 'secret.png'), Buffer.from('secret-bytes'))
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const book = state.books.find((item: any) => item.title === 'demo')!

  const asset = await api.bookAsset({ bookId: book.id, path: 'images/my%20pic.png' })
  assert.equal(asset.contentType, 'image/png')
  assert.equal(asset.bytes.toString('utf8'), 'png-bytes')

  await assert.rejects(
    () => api.bookAsset({ bookId: book.id, path: '..%2Fsecret.png' }),
    (error: any) => {
      assert.equal(error.code, 'invalid-path')
      return true
    },
  )
})

test('chapter_image_url_tracks_image_changes', async t => {
  const { library, data } = await makeLibrary(t)
  await mkdir(join(library, 'images'), { recursive: true })
  const image = join(library, 'images', 'a.png')
  await writeFile(image, Buffer.from('png-one'))
  await writeFile(join(library, 'pic.md'), '# 图\n\n![图](images/a.png)\n\n正文。', 'utf8')
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const book = state.books.find((item: any) => item.title === 'pic')!
  const opened = await api.open({ bookId: book.id })
  const first = await api.chapter({ bookId: book.id, chapterId: opened.toc[0].id })
  const firstVersion = versionOf(imageSrc(first.blocks[0]))
  assert.ok(firstVersion)
  assert.notEqual(firstVersion, book.contentKey, '版本取自图片而不是书文件')

  await writeFile(image, Buffer.from('png-two-longer'))
  await utimes(image, new Date('2030-01-01T00:00:00Z'), new Date('2030-01-01T00:00:00Z'))
  const second = await api.chapter({ bookId: book.id, chapterId: opened.toc[0].id })
  const secondVersion = versionOf(imageSrc(second.blocks[0]))
  assert.notEqual(secondVersion, firstVersion)
  assert.notEqual(secondVersion, book.contentKey)
})

test('nested_book_references_library_images_by_image_version', async t => {
  const { root, library, data } = await makeLibrary(t)
  await mkdir(join(library, 'images'), { recursive: true })
  await mkdir(join(library, 'book'), { recursive: true })
  const image = join(library, 'images', 'pic.png')
  await writeFile(image, Buffer.from('png-one'))
  await writeFile(join(library, 'book', 'nested.md'), '# 图\n\n![图](../images/pic.png)\n\n正文。', 'utf8')
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const book = state.books.find((item: any) => item.title === 'nested')!
  const opened = await api.open({ bookId: book.id })
  const first = await api.chapter({ bookId: book.id, chapterId: opened.toc[0].id })
  const firstVersion = versionOf(imageSrc(first.blocks[0]))
  assert.ok(firstVersion)
  assert.notEqual(firstVersion, book.contentKey, '库内跨目录图片取图片自身版本')

  await writeFile(image, Buffer.from('png-two-longer'))
  await utimes(image, new Date('2030-01-01T00:00:00Z'), new Date('2030-01-01T00:00:00Z'))
  const second = await api.chapter({ bookId: book.id, chapterId: opened.toc[0].id })
  const secondVersion = versionOf(imageSrc(second.blocks[0]))
  assert.notEqual(secondVersion, firstVersion)
  assert.notEqual(secondVersion, book.contentKey)

  // 书库外图片仍回退书内容指纹。
  await writeFile(join(root, 'outside.png'), Buffer.from('outside'))
  await writeFile(join(library, 'book', 'escaped.md'), '# 越界\n\n![越界](../../outside.png)\n\n正文。', 'utf8')
  const escaped = (await api.rescan()).books.find((item: any) => item.title === 'escaped')!
  const escapedOpen = await api.open({ bookId: escaped.id })
  const escapedChapter = await api.chapter({ bookId: escaped.id, chapterId: escapedOpen.toc[0].id })
  assert.equal(versionOf(imageSrc(escapedChapter.blocks[0])), escaped.contentKey)
})

test('image_syntax_inside_code_is_left_alone', async t => {
  const { library, data } = await makeLibrary(t)
  const markdown = [
    '# 代码',
    '',
    '```md',
    '![代码块](images/a.png)',
    '```',
    '',
    '行内 `![行内](images/b.png)` 保留。',
    '',
    '正文 ![正常](images/c.png) 被改写。',
  ].join('\n')
  await writeFile(join(library, 'code-images.md'), markdown, 'utf8')
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const book = state.books.find((item: any) => item.title === 'code-images')!
  const opened = await api.open({ bookId: book.id })
  const chapter = await api.chapter({ bookId: book.id, chapterId: opened.toc[0].id })
  const code = chapter.blocks.find((block: any) => block.type === 'code')!
  assert.equal(code.text, '![代码块](images/a.png)')
  const paragraphs = chapter.blocks.filter((block: any) => block.type === 'p').map((block: any) => block.text)
  const inline = paragraphs.find(text => text.includes('行内'))!
  assert.match(inline, /`!\[行内\]\(images\/b\.png\)`/)
  assert.doesNotMatch(inline, /book-asset/)
  const plain = paragraphs.find(text => text.includes('正常'))!
  assert.match(plain, /!\[正常\]\(\/api\/dsh-readpilot\/book-asset\?/)
  assert.match(plain, /images%2Fc\.png/)
})

test('backticked_image_paths_are_still_rewritten', () => {
  const resolve = (src: string) => `/api/book-asset?path=${encodeURIComponent(src)}`
  // 目的地里的反引号属于路径字面量，不能当成代码 span 而放弃改写。
  assert.equal(rewriteInlineImages('![a](img/`x`.png)', resolve), '![a](/api/book-asset?path=img%2F%60x%60.png)')
  assert.equal(rewriteInlineImages('![b](`img`.png)', resolve), '![b](/api/book-asset?path=%60img%60.png)')
})
