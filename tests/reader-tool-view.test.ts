import test from 'node:test'
import assert from 'node:assert/strict'
import { parseReaderBooksResult, parseReaderOpenResult, parseReaderSearchResult, readerToolResultText } from '../src/client/modules/reader/ReaderToolView.ts'
import { pickSearchRows, type SearchToolRowShape } from '../src/client/modules/reader/search-tool-rows.ts'

test('reader_books_tool_result_parses', () => {
  const value = parseReaderBooksResult(JSON.stringify({
    libraryDir: 'E:\\Books',
    books: [
      { id: 'b1', title: 'A', format: 'txt', size: 2048, progress: { chapterTitle: '第一章' } },
      { id: 'b2', title: 'B', format: 'pdf', size: 4096 },
      { title: '' },
      'not a book',
    ],
  }))
  assert.deepEqual(value, {
    books: [
      { id: 'b1', title: 'A', format: 'txt', size: 2048, progress: '第一章' },
      { id: 'b2', title: 'B', format: 'pdf', size: 4096, progress: '' },
    ],
  })
  assert.equal(parseReaderBooksResult('not json'), null)
  assert.equal(parseReaderBooksResult('{}'), null)
  assert.equal(parseReaderBooksResult(''), null)
})

test('reader_tool_result_text_reads_single_text_block', () => {
  assert.equal(readerToolResultText({ content: [{ type: 'text', text: 'hello' }] }), 'hello')
  assert.equal(readerToolResultText({ content: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }] }), null)
  assert.equal(readerToolResultText({ content: [{ type: 'image' }] }), null)
  assert.equal(readerToolResultText(null), null)
})

test('reader_search_tool_result_parses', () => {
  const value = parseReaderSearchResult(JSON.stringify({
    matches: [
      { bookId: 'b1', bookTitle: 'Book', chapterId: 'c1', chapterTitle: 'One', offset: 12, snippet: '片段' },
      { bookId: '', chapterId: 'c2', offset: 1, snippet: 'invalid' },
    ],
    truncated: true,
  }))
  assert.deepEqual(value, {
    matches: [
      { bookId: 'b1', bookTitle: 'Book', chapterId: 'c1', chapterTitle: 'One', offset: 12, snippet: '片段' },
    ],
    annotations: [],
    notes: [],
    metadata: [],
    truncated: true,
  })
  assert.equal(parseReaderSearchResult('{}'), null)
  assert.equal(parseReaderSearchResult('not json'), null)
})

test('reader_search_tool_result_parses_notes_and_metadata', () => {
  const value = parseReaderSearchResult(JSON.stringify({
    matches: [
      {
        kind: 'annotation',
        bookId: 'b1',
        bookTitle: 'Book',
        chapterId: 'c1',
        chapterTitle: 'One',
        noteId: 'n1',
        noteKind: 'annotation',
        snippet: '批注片段',
        source: { location: { bookId: 'b1', chapterId: 'c1', offset: 5 } },
      },
      {
        kind: 'note',
        bookId: 'b1',
        bookTitle: 'Book',
        noteId: 'n2',
        noteKind: 'topic',
        title: '主题笔记',
        snippet: '长笔记片段',
      },
      { kind: 'metadata', bookId: 'b1', bookTitle: 'Book', field: 'author', value: '作者' },
      { kind: 'metadata', bookId: 'b1', bookTitle: 'Book', field: 'bad', value: '无效' },
    ],
    truncated: false,
  }))

  assert.deepEqual(value?.annotations, [{
    bookId: 'b1',
    bookTitle: 'Book',
    chapterId: 'c1',
    chapterTitle: 'One',
    offset: 5,
    snippet: '批注片段',
    noteKind: 'annotation',
  }])
  assert.deepEqual(value?.notes, [{
    bookId: 'b1',
    bookTitle: 'Book',
    title: '主题笔记',
    noteKind: 'topic',
    snippet: '长笔记片段',
  }])
  assert.deepEqual(value?.metadata, [{
    bookId: 'b1',
    bookTitle: 'Book',
    field: 'author',
    value: '作者',
  }])
})

test('reader_search_tool_rows_keep_one_per_target', () => {
  const textRows: SearchToolRowShape[] = Array.from({ length: 6 }, (_, index) => ({
    key: `t${index}`,
    index,
    target: 'text',
  }))
  const annotationRows: SearchToolRowShape[] = [
    { key: 'a0', index: 0, target: 'annotations' },
    { key: 'a1', index: 1, target: 'annotations' },
  ]
  const groups = [
    { target: 'text' as const, rows: textRows },
    { target: 'annotations' as const, rows: annotationRows },
    { target: 'notes' as const, rows: [{ key: 'n0', index: 0, target: 'notes' as const }] },
    { target: 'metadata' as const, rows: [{ key: 'm0', index: 0, target: 'metadata' as const }] },
  ]

  const picked = pickSearchRows(groups, 6)
  assert.deepEqual(picked.map(row => row.key), ['t0', 't1', 'a0', 'a1', 'n0', 'm0'])
  assert.deepEqual(
    [...new Set(picked.map(row => row.target))],
    ['text', 'annotations', 'notes', 'metadata'],
  )
  assert.deepEqual(pickSearchRows([groups[0]], 6).map(row => row.key), ['t0', 't1', 't2', 't3', 't4', 't5'])
})

test('reader_open_tool_result_parses', () => {
  const value = parseReaderOpenResult(JSON.stringify({
    bookId: 'b1',
    title: 'Book',
    author: 'Author',
    toc: [{ id: 'c1', title: 'One' }, { title: '' }],
    tocTruncated: true,
  }))
  assert.deepEqual(value, {
    bookId: 'b1',
    title: 'Book',
    author: 'Author',
    toc: [{ id: 'c1', title: 'One' }],
    tocTruncated: true,
  })
  assert.equal(parseReaderOpenResult('{}'), null)
  assert.equal(parseReaderOpenResult('not json'), null)
})
