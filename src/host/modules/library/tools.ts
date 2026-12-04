import type { ToolDefinition } from '../../types.ts'
import type { WorkspaceLanguage } from '../../../shared/contracts/library.ts'
import { bookLookupError, findBookByKey } from './book.ts'
import { BOOKS_OUTPUT_SCHEMA, OUTPUT_SCHEMA } from '../tools/shared.ts'
import { defineReaderTool } from '../tools/define.ts'
import type { LibraryPort } from '../tools/ports.ts'

function localized(language: WorkspaceLanguage, zh: string, en: string): string {
  return language === 'en' ? en : zh
}

export function createLibraryTools(api: LibraryPort): ToolDefinition[] {
  return [
    defineReaderTool({
      name: 'reader_books',
      description:
        'List the configured ebook library and each book\'s reading progress. Call this first to find a book id or title before reader_open or reader_read.',
      prompt: {
        core: true,
        summary: { zh: '列出书库与阅读进度', en: 'list the library and reading progress' },
      },
      parameters: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
      outputSchema: BOOKS_OUTPUT_SCHEMA,
      async execute() {
        return await api.books()
      },
    }),
    defineReaderTool({
      name: 'reader_tag',
      description:
        'Replace a book\'s tags and queue a library refresh. Returns the normalized tags and action receipt.',
      parameters: {
        type: 'object',
        properties: {
          book: { type: 'string', description: 'Book id or title.' },
          tags: { type: 'array', items: { type: 'string' }, description: 'Complete replacement tag list.' },
        },
        required: ['book', 'tags'],
        additionalProperties: false,
      },
      outputSchema: OUTPUT_SCHEMA,
      async execute(args) {
        const language = await api.language()
        const books = await api.books()
        const list = books?.books ?? []
        const found = findBookByKey(list, args?.book)
        if (!found) throw bookLookupError(language, args?.book, list)
        const meta = await api.meta()
        const previous = meta.tags[found.id] ?? []
        const result = await api.setTags({ bookId: found.id, tags: args?.tags })
        const action = await api.queue({ type: 'libraryRefresh', dedupeKey: 'libraryRefresh' })
        await api.receipt({
          type: 'tag.update',
          bookId: found.id,
          bookTitle: found.title,
          summary: localized(language, `修改标签：${found.title}`, `Updated tags: ${found.title}`),
          undo: { kind: 'setTags', bookId: found.id, tags: previous },
        })
        return {
          state: action.state,
          write: 'succeeded' as const,
          actionId: action.id,
          queued: action.state === 'queued',
          bookId: found.id,
          tags: result.tags,
          message: localized(language, '标签已保存，书库将在 1 秒内刷新。', 'Tags saved; the library will refresh within a second.'),
        }
      },
    }),
    defineReaderTool({
      name: 'reader_status',
      description:
        'Set a book reading status (want/reading/done/none) and queue a library refresh. Returns the normalized status and action receipt.',
      parameters: {
        type: 'object',
        properties: {
          book: { type: 'string', description: 'Book id or title.' },
          status: { type: 'string', enum: ['want', 'reading', 'done', 'none'], description: 'Reading status; none clears it.' },
        },
        required: ['book', 'status'],
        additionalProperties: false,
      },
      outputSchema: OUTPUT_SCHEMA,
      async execute(args) {
        const language = await api.language()
        const books = await api.books()
        const list = books?.books ?? []
        const found = findBookByKey(list, args?.book)
        if (!found) throw bookLookupError(language, args?.book, list)
        const meta = await api.meta()
        const previous = meta.status[found.id] ?? null
        const status = args?.status === 'none' ? null : args?.status
        const result = await api.setStatus({ bookId: found.id, status })
        const action = await api.queue({ type: 'libraryRefresh', dedupeKey: 'libraryRefresh' })
        await api.receipt({
          type: 'status.update',
          bookId: found.id,
          bookTitle: found.title,
          summary: localized(language, `修改阅读状态：${found.title}`, `Updated reading status: ${found.title}`),
          undo: { kind: 'setStatus', bookId: found.id, status: previous },
        })
        return {
          state: action.state,
          write: 'succeeded' as const,
          actionId: action.id,
          queued: action.state === 'queued',
          bookId: found.id,
          status: result.status,
          message: localized(language, '阅读状态已保存，书库将在 1 秒内刷新。', 'Reading status saved; the library will refresh within a second.'),
        }
      },
    }),
  ]
}
