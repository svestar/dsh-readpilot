import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { decodeText, formatOf, parseBook, splitChapters } from '../src/host/modules/reading/formats.ts'
import { createBookParser } from '../src/host/modules/reading/parse.ts'
import { cachePath } from '../src/host/lib/data-paths.ts'
import { ReaderError } from '../src/host/lib/errors.ts'

test('split_chinese_chapters', () => {
  const text = [
    '序言',
    '',
    '这是一段开场。',
    '',
    '第一章 初见',
    '',
    '第一章的正文。',
    '',
    '第二章 再会',
    '',
    '第二章的正文。',
  ].join('\n')
  const chapters = splitChapters(text, 'txt')
  assert.equal(chapters.length, 3)
  assert.equal(chapters[0].title, '前言')
  assert.equal(chapters[1].title, '第一章 初见')
  assert.equal(chapters[2].title, '第二章 再会')
  assert.match(chapters[1].body, /第一章的正文/)
})

test('parse_markdown_metadata', () => {
  const markdown = [
    '---',
    'title: 测试书',
    'author: 张三',
    '---',
    '',
    '# 第一章',
    '',
    '你好 **世界**。',
    '',
    '## 第二章',
    '',
    '- 条目一',
  ].join('\n')
  const book = parseBook(Buffer.from(markdown, 'utf8'), 'md', 'E:\\Books\\demo.md')
  assert.equal(book.title, '测试书')
  assert.equal(book.author, '张三')
  assert.equal(book.chapters.length, 2)
  assert.equal(book.chapters[0].title, '第一章')
  assert.equal(book.chapters[0].blocks[0].type, 'p')
  assert.equal(book.chapters[1].blocks[0].type, 'li')
})

test('parse_markdown_uses_filename_title', () => {
  const markdown = [
    '# 一级标题不是书名',
    '',
    '正文。',
    '',
    '## 第一节',
    '',
    '更多正文。',
  ].join('\n')
  const book = parseBook(Buffer.from(markdown, 'utf8'), 'md', join('Books', 'My Notes.md'))
  assert.equal(book.title, 'My Notes')
  assert.equal(book.chapters[0].title, '一级标题不是书名')
})

test('decode_legacy_chinese', () => {
  const gb18030 = Buffer.from([0xb5, 0xda, 0xd2, 0xbb, 0xd5, 0xc2])
  assert.equal(decodeText(gb18030), '第一章')
})

test('decode_invalid_text_rejected', () => {
  assert.throws(() => decodeText(Buffer.from([0x81, 0x30])), (error: unknown) => {
    assert.ok(error instanceof ReaderError)
    assert.equal(error.code, 'invalid-text')
    assert.match(error.message, /无法识别文本编码/)
    return true
  })
})

test('decode_bom_failure_is_a_business_error', () => {
  assert.throws(() => decodeText(Buffer.from([0xef, 0xbb, 0xbf, 0xff])), (error: unknown) => {
    assert.ok(error instanceof ReaderError)
    assert.equal(error.code, 'invalid-text')
    assert.match(error.message, /无法识别文本编码/)
    return true
  })
})

test('decode_replacement_character_rejected', () => {
  assert.throws(() => decodeText(Buffer.from('正文\uFFFD正文', 'utf8')), (error: unknown) => {
    assert.ok(error instanceof ReaderError)
    assert.equal(error.code, 'invalid-text')
    assert.match(error.message, /替换字符/)
    return true
  })
})

test('decode_excess_control_characters_rejected', () => {
  assert.throws(() => decodeText(Buffer.from('abc\u0001\u0002\u0003', 'utf8')), (error: unknown) => {
    assert.ok(error instanceof ReaderError)
    assert.equal(error.code, 'invalid-text')
    assert.match(error.message, /控制字符过多/)
    return true
  })
})

test('parse_cache_reparses_when_content_key_changes', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-cache-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const dataDir = join(root, 'data')
  const file = join(root, 'book.txt')
  const fixed = new Date('2020-01-01T00:00:00Z')
  await writeFile(file, '第一章 开始\n\n内容甲', 'utf8')
  await utimes(file, fixed, fixed)
  const firstInfo = await stat(file)
  const bookFor = (contentKey: string) => ({
    id: 'book1',
    title: 'book',
    path: file,
    format: 'txt',
    supported: true,
    size: firstInfo.size,
    mtimeMs: firstInfo.mtimeMs,
    contentKey,
  }) as any
  const parser = createBookParser({ dataDir })
  const first = await parser.ensureParsed(bookFor('key-a'))
  assert.match(first.chapters[0].blocks.map(block => block.text).join('\n'), /内容甲/)

  await writeFile(file, '第一章 开始\n\n内容乙', 'utf8')
  await utimes(file, fixed, fixed)
  const secondInfo = await stat(file)
  assert.equal(secondInfo.size, firstInfo.size)
  assert.equal(secondInfo.mtimeMs, firstInfo.mtimeMs)
  const second = await parser.ensureParsed(bookFor('key-b'))
  assert.match(second.chapters[0].blocks.map(block => block.text).join('\n'), /内容乙/)
  assert.equal(second.source.contentKey, 'key-b')
})

test('parse_cache_reparses_without_source_content_key', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-cache-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const dataDir = join(root, 'data')
  const file = join(root, 'book.txt')
  const fixed = new Date('2020-01-01T00:00:00Z')
  await writeFile(file, '第一章 开始\n\n真实内容', 'utf8')
  await utimes(file, fixed, fixed)
  const info = await stat(file)
  const book = {
    id: 'book2',
    title: 'book',
    path: file,
    format: 'txt',
    supported: true,
    size: info.size,
    mtimeMs: info.mtimeMs,
    contentKey: 'key-a',
  } as any
  const parser = createBookParser({ dataDir })
  const record = await parser.ensureParsed(book)
  const stale = {
    ...record,
    chapters: [{ ...record.chapters[0], blocks: [{ type: 'p', text: '旧缓存' }], chars: 3 }],
    source: { path: file, mtimeMs: info.mtimeMs, size: info.size },
  }
  await writeFile(cachePath(dataDir, book.id), JSON.stringify(stale), 'utf8')
  const fresh = await parser.ensureParsed(book)
  assert.match(fresh.chapters[0].blocks[0].text, /真实内容/)
  assert.equal(fresh.source.contentKey, 'key-a')
})

test('format_of_known_suffixes', () => {
  assert.equal(formatOf('a.EPUB'), 'epub')
  assert.equal(formatOf('b.markdown'), 'md')
  assert.equal(formatOf('c.txt'), 'txt')
  assert.equal(formatOf('d.log'), null)
})
test('parse_markdown_image_block', () => {
  const markdown = [
    '# 图片',
    '',
    '![系统架构](images/arch.png)',
    '',
    '正文。',
  ].join('\n')
  const book = parseBook(Buffer.from(markdown, 'utf8'), 'md', 'book.md')
  const blocks = book.chapters[0].blocks
  assert.deepEqual(blocks[0], { type: 'image', text: '系统架构', src: 'images/arch.png', alt: '系统架构' })
  assert.equal(blocks[1].type, 'p')
})

test('markdown_fence_info_string_keeps_chapter_split', () => {
  const markdown = [
    '# 第一章',
    '',
    '```js title',
    '# 不是标题',
    '```',
    '',
    '~~~js title',
    '# 也不是标题',
    '~~~',
    '',
    '# 第二章',
    '',
    '正文。',
  ].join('\n')
  const book = parseBook(Buffer.from(markdown, 'utf8'), 'md', 'book.md')
  assert.deepEqual(book.chapters.map(chapter => chapter.title), ['第一章', '第二章'])
  const blocks = book.chapters[0].blocks
  assert.equal(blocks.some(block => block.type === 'h'), false)
  const codes = blocks.filter(block => block.type === 'code')
  assert.deepEqual(codes.map(block => block.text), ['# 不是标题', '# 也不是标题'])
  assert.deepEqual(codes.map(block => block.lang), ['js', 'js'])
})

test('markdown_fence_allows_at_most_three_leading_spaces', () => {
  const indented = parseBook(Buffer.from([
    '# 第一章',
    '',
    '正文。',
    '',
    '    ```ts',
    '# 仍是标题',
    '    ```',
  ].join('\n'), 'utf8'), 'md', 'book.md')
  assert.deepEqual(indented.chapters.map(chapter => chapter.title), ['第一章', '仍是标题'])
  assert.equal(indented.chapters[0].blocks.some(block => block.type === 'code'), false)

  const allowed = parseBook(Buffer.from([
    '# 第一章',
    '',
    '   ```ts',
    '# 不是标题',
    '    ```',
    '   ```',
  ].join('\n'), 'utf8'), 'md', 'book.md')
  assert.deepEqual(allowed.chapters.map(chapter => chapter.title), ['第一章'])
  // 4 空格缩进的行不是闭合围栏，仍是代码内容。
  assert.equal(allowed.chapters[0].blocks.find(block => block.type === 'code')?.text, '# 不是标题\n    ```')
})

test('markdown_tilde_fence_keeps_chapter_split', () => {
  const markdown = [
    '# 第一章',
    '',
    '~~~md',
    '# 不是标题',
    '~~~   ',
    '',
    '# 第二章',
    '',
    '正文。',
  ].join('\n')
  const book = parseBook(Buffer.from(markdown, 'utf8'), 'md', 'book.md')
  assert.deepEqual(book.chapters.map(chapter => chapter.title), ['第一章', '第二章'])
  assert.equal(book.chapters[0].blocks.find(block => block.type === 'code')?.text, '# 不是标题')

  const longFence = [
    '# 第一章',
    '',
    '~~~',
    '# 仍是代码',
    '~~~~',
    '',
    '# 第二章',
  ].join('\n')
  const split = parseBook(Buffer.from(longFence, 'utf8'), 'md', 'book.md')
  assert.deepEqual(split.chapters.map(chapter => chapter.title), ['第一章', '第二章'])
  assert.equal(split.chapters[0].blocks.find(block => block.type === 'code')?.text, '# 仍是代码')
})

test('markdown_fence_in_list_keeps_chapters', () => {
  // 列表容器把内容抬进 2 个空格：围栏前的 4 个空格仍在容器内合法，代码里的标题不切章。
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
  const book = parseBook(Buffer.from(markdown, 'utf8'), 'md', 'book.md')
  assert.deepEqual(book.chapters.map(chapter => chapter.title), ['第一章', '第二章'])
  const codes = book.chapters[0].blocks.filter(block => block.type === 'code')
  assert.deepEqual(codes.map(block => block.text), ['# 假标题\nconst a = 1'])
  assert.equal(book.chapters[0].blocks.some(block => block.type === 'h'), false)
})

test('table_row_ending_list_keeps_top_level_fence', () => {
  // 列表内开始的表格由无缩进末行结束列表：其后的顶层 4 空格围栏不是代码，第二章正常切出。
  const markdown = [
    '# 第一章',
    '',
    '- 列表项：',
    '',
    '  | 名称 | 数量 |',
    '  | --- | --- |',
    '| 苹果 | 2 |',
    '',
    '    ```ts',
    '# 第二章',
    '    ```',
  ].join('\n')
  const book = parseBook(Buffer.from(markdown, 'utf8'), 'md', 'book.md')
  assert.deepEqual(book.chapters.map(chapter => chapter.title), ['第一章', '第二章'])
  assert.equal(book.chapters[0].blocks.some(block => block.type === 'table'), true)
  assert.equal(book.chapters[0].blocks.some(block => block.type === 'code'), false)
})

test('shallow_paragraph_leaves_container', () => {
  // 列表后 1 空格的顶层段落已退出容器：其后的 4 空格围栏不是代码，后续标题照旧切章。
  const markdown = [
    '# 第一章',
    '',
    '- 列表项',
    '',
    ' 一段顶层段落',
    '',
    '    ```ts',
    '# 仍是标题',
    '    ```',
  ].join('\n')
  const book = parseBook(Buffer.from(markdown, 'utf8'), 'md', 'book.md')
  assert.deepEqual(book.chapters.map(chapter => chapter.title), ['第一章', '仍是标题'])
  assert.equal(book.chapters[0].blocks.some(block => block.type === 'code'), false)
})

test('list_style_table_header_keeps_chapters', () => {
  // 以列表标记开头的表头由表格消费，不能把后续 4 空格围栏当成列表内代码。
  const markdown = [
    '# 第一章',
    '',
    '- 名称 | 数量',
    '  | --- | --- |',
    '  | 苹果 | 2 |',
    '',
    '    ```ts',
    '# 第二章',
    '    ```',
  ].join('\n')
  const book = parseBook(Buffer.from(markdown, 'utf8'), 'md', 'book.md')
  assert.deepEqual(book.chapters.map(chapter => chapter.title), ['第一章', '第二章'])
  assert.equal(book.chapters[0].blocks[0].type, 'table')
  assert.equal(book.chapters[0].blocks.some(block => block.type === 'code'), false)
})

test('markdown_chapter_split_keeps_plain_fence_rules', () => {
  // 顶层 4 空格缩进不是围栏，标题照旧切章。
  const topLevel = parseBook(Buffer.from([
    '# 第一章',
    '',
    '正文。',
    '',
    '    ```ts',
    '# 仍是标题',
    '    ```',
  ].join('\n'), 'utf8'), 'md', 'book.md')
  assert.deepEqual(topLevel.chapters.map(chapter => chapter.title), ['第一章', '仍是标题'])

  // 顶层普通围栏里的标题仍被忽略。
  const fenced = parseBook(Buffer.from([
    '# 第一章',
    '',
    '```ts',
    '# 假标题',
    '```',
    '',
    '# 第二章',
  ].join('\n'), 'utf8'), 'md', 'book.md')
  assert.deepEqual(fenced.chapters.map(chapter => chapter.title), ['第一章', '第二章'])
  assert.deepEqual(fenced.chapters[0].blocks.map(block => block.type), ['code'])
})

test('nested_list_table_row_fallback_keeps_outer_fence_chapters', () => {
  // 嵌套列表表格数据行退到外层缩进后，外层 4 空格围栏仍是代码，假标题不切章。
  const markdown = [
    '# 第一章', '', '- 外层项', '  - 内层项', '    | 名称 | 数量 |',
    '    | --- | --- |', '  | 苹果 | 2 |', '', '    ```ts', '# 假标题',
    'const a = 1', '    ```', '', '# 第二章',
  ].join('\n')
  const book = parseBook(Buffer.from(markdown, 'utf8'), 'md', 'book.md')
  assert.deepEqual(book.chapters.map(chapter => chapter.title), ['第一章', '第二章'])
  assert.deepEqual(book.chapters[0].blocks.filter(block => block.type === 'code').map(block => block.text), ['# 假标题\nconst a = 1'])
  assert.equal(book.chapters[0].blocks.some(block => block.type === 'h'), false)
  const top = parseBook(Buffer.from('# 第一章\n\n    ```ts\n# 仍是标题', 'utf8'), 'md', 'book.md')
  assert.deepEqual(top.chapters.map(chapter => chapter.title), ['第一章', '仍是标题'])
})
