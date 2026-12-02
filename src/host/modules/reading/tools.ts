import type { ToolDefinition } from '../../types.ts'
import { OUTPUT_SCHEMA, outputOf } from '../tools/shared.ts'
import type { ReaderToolApi } from '../tools/facade.ts'

export function createReadingTools(api: ReaderToolApi): ToolDefinition[] {
  return [
    {
      name: 'reader_open',
      description:
        'Open one book for this conversation and return metadata plus its table of contents. This only loads data for the model; it does not change the reader panel. The tool result card has a jump button that opens the sidebar reader. TOC page values are the reader\'s PDF page numbers, not the book\'s printed page numbers. Use the returned chapter ids with reader_read. The book may be addressed by id or by title.',
      prompt: {
        core: true,
        summary: { zh: '按 id 或标题打开书籍并返回目录', en: 'open a book by id or title and return its TOC' },
      },
      parameters: {
        type: 'object',
        properties: {
          book: { type: 'string', description: 'Book id or title from reader_books.' },
        },
        required: ['book'],
        additionalProperties: false,
      },
      output: { schema: OUTPUT_SCHEMA, render: (_args, value) => outputOf(value) },
      async execute(args) {
        return await api.toolOpen(args ?? {})
      },
    },
    {
      name: 'reader_digest',
      description:
        'Return an extractive whole-book digest: every chapter title plus selected key excerpts under a character budget. Use it when the user explicitly asks for a whole-book summary or to read the whole book. It is not full text; disclose the extractive coverage and use reader_read for details in specific chapters. Do not loop reader_read over every chapter just to write a whole-book summary.',
      prompt: {
        core: true,
        summary: { zh: '全书章节的抽取式摘要，不是全文', en: 'an extractive whole-book digest, not the full text' },
      },
      parameters: {
        type: 'object',
        properties: {
          book: { type: 'string', description: 'Book id or title from reader_books.' },
          maxChars: { type: 'number', description: 'Total excerpt budget, default 12000, capped at 30000.' },
          perChapterChars: { type: 'number', description: 'Per-chapter excerpt budget, default 600, capped at 2000.' },
        },
        required: ['book'],
        additionalProperties: false,
      },
      output: { schema: OUTPUT_SCHEMA, render: (_args, value) => outputOf(value) },
      async execute(args) {
        return await api.toolDigest(args ?? {})
      },
    },
    {
      name: 'reader_context',
      description:
        'Return the current or most recently read book, its reading position and recent actions. The result is a compact overview, not a full dump: `toc` is a small window around the current chapter with `tocTotal`; `annotations` is an index of the three most recent annotations with `annotationsTotal` and optional `quoteTruncated`. Call reader_open for the full table of contents and reader_note list for full annotations. TOC page values are the reader\'s PDF page numbers, not the book\'s printed page numbers. recentActions includes status "undone_by_user" when the user undid a prior action; check it before assuming an action failed. When the user says "this page" or "this passage", read the `visible` field first: it holds the text of the blocks currently on screen with block locators. `visible` is null for visual pages (PDF or EPUB original) and when the reader has not measured the layout yet. Call this first when the user says "this book" or asks about what they are reading. Read-only.',
      prompt: {
        core: true,
        summary: { zh: '当前/最近书籍、进度、目录、可见页文本、批注索引', en: 'current/recent book, progress, TOC, visible page text and an annotation index' },
      },
      parameters: {
        type: 'object',
        properties: {
          book: { type: 'string', description: 'Optional book id or title; omit for the most recently read book.' },
        },
        additionalProperties: false,
      },
      output: { schema: OUTPUT_SCHEMA, render: (_args, value) => outputOf(value) },
      async execute(args, exec) {
        return await api.toolContext({ ...(args ?? {}), sessionId: exec?.agent?.session?.id })
      },
    },
    {
      name: 'reader_read',
      description:
        'Read a bounded passage from one chapter, either by character offset or by block range. offset is a 0-based character offset; limit defaults to 4000 and is capped at 8000. blockStart/blockEnd are 0-based inclusive block indexes; use them with the visibleRange from reader_context and do not combine them with offset. Continue with nextOffset while hasMore is true, or with nextBlock when a block range was cut short. Quote the locator when citing the passage.',
      prompt: {
        core: true,
        summary: { zh: '读取章节正文；续读用 nextOffset', en: 'read chapter text; continue with nextOffset' },
      },
      parameters: {
        type: 'object',
        properties: {
          book: { type: 'string', description: 'Book id or title from reader_books.' },
          chapter: { type: 'string', description: 'Chapter id or exact title from reader_open. Omit for the first chapter.' },
          offset: { type: 'number', description: '0-based character offset inside the chapter text. Defaults to 0. Cannot be combined with blockStart/blockEnd.' },
          blockStart: { type: 'number', description: '0-based first block index (inclusive). Use with blockEnd instead of offset.' },
          blockEnd: { type: 'number', description: '0-based last block index (inclusive). Defaults to blockStart.' },
          limit: { type: 'number', description: 'Maximum characters to return. Defaults to 4000, capped at 8000.' },
        },
        required: ['book'],
        additionalProperties: false,
      },
      output: { schema: OUTPUT_SCHEMA, render: (_args, value) => outputOf(value) },
      async execute(args) {
        return await api.toolRead(args ?? {})
      },
    },
  ]
}
