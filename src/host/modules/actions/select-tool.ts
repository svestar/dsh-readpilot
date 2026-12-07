import type { ToolDefinition } from '../../types.ts'
import type { WorkspaceLanguage } from '../../../shared/contracts/library.ts'
import { buildReaderJumpUrl } from '../../../shared/jump-url.ts'
import { parseLocator, toLocator } from '../../../shared/contracts/location.ts'
import { ReaderError } from '../../lib/errors.ts'
import { OUTPUT_SCHEMA } from '../tools/shared.ts'
import { defineReaderTool } from '../tools/define.ts'
import type { ActionsPort } from '../tools/ports.ts'
import { chapterNotFound, findChapterByKey } from '../reading/chapter-key.ts'
import { blockIndexAtOffset, blockOffsets } from '../reading/block-offsets.ts'
import { chapterText } from '../reading/formats.ts'

function localized(language: WorkspaceLanguage, zh: string, en: string): string {
  return language === 'en' ? en : zh
}

export function createSelectTool(api: ActionsPort): ToolDefinition {
  return defineReaderTool({
    name: 'reader_select',
    description:
      'Select an exact passage in the currently open main reader. Pass a locator from reader_read/reader_search, or book plus chapter, and the exact visible quote. The action is queued for the mounted reader and returns a locator and action receipt; it fails when another book is open, the PDF is scanned, the mode has no text layer, or the quote cannot be found.',
    parameters: {
      type: 'object',
      properties: {
        book: { type: 'string', description: 'Book id or title; omit when locator is given. If both are given they must match.' },
        chapter: { type: 'string', description: 'Chapter id or title; omit when locator is given.' },
        locator: { type: 'string', description: 'bookId:chapterId:offset from reader_read or reader_search.' },
        offset: { type: 'number', description: '0-based character offset inside the chapter when locator is omitted.' },
        quote: { type: 'string', description: 'Exact visible passage to select, 1-2000 characters.' },
      },
      required: ['quote'],
      additionalProperties: false,
    },
    outputSchema: OUTPUT_SCHEMA,
    async execute(args) {
      const language = await api.language()
      const locator = typeof args?.locator === 'string' ? parseLocator(args.locator) : null
      if (args?.locator !== undefined && !locator) {
        throw new ReaderError('invalid-select', localized(language, 'locator 无效', 'Invalid locator'))
      }
      const bookKey = locator?.bookId ?? args?.book
      if (!bookKey) {
        throw new ReaderError(
          'invalid-select',
          localized(language, '需要 book 或 locator', 'book or locator is required'),
        )
      }
      const opened = await api.open({ book: bookKey })
      if (locator && args?.book !== undefined) {
        const explicit = await api.open({ book: args.book })
        if (explicit.bookId !== locator.bookId) {
          throw new ReaderError(
            'invalid-select',
            localized(language, 'locator 与 book 不一致', 'locator does not match the book'),
          )
        }
      }
      const toc: any[] = Array.isArray(opened?.toc) ? opened.toc : []
      const chapterKey = locator?.chapterId ?? args?.chapter
      const hasChapter = typeof chapterKey === 'string' && chapterKey.trim() !== ''
      if (!locator && !hasChapter) {
        throw new ReaderError(
          'invalid-select',
          localized(language, '选中需要 locator 或 chapter', 'Selection requires locator or chapter'),
        )
      }
      const target = hasChapter ? findChapterByKey(toc, chapterKey) : undefined
      if (hasChapter && !target) throw chapterNotFound(language, chapterKey, toc)
      if (locator && args?.chapter !== undefined) {
        const explicit = findChapterByKey(toc, args.chapter)
        if (!explicit || explicit.id !== locator.chapterId) {
          throw new ReaderError(
            'invalid-select',
            localized(language, 'locator 与 chapter 不一致', 'locator does not match the chapter'),
          )
        }
      }
      if (!target) {
        throw new ReaderError(
          'chapter-not-found',
          localized(language, '这本书没有可定位的章节', 'This book has no locatable chapter'),
        )
      }
      const offset = locator
        ? locator.offset
        : Number.isInteger(args?.offset) && args.offset >= 0 ? args.offset : 0
      const content = await api.chapter({ bookId: opened.bookId, chapterId: target.id })
      const blocks = Array.isArray(content?.blocks) ? content.blocks : []
      if (offset > chapterText({ blocks }).length) {
        throw new ReaderError(
          'invalid-select',
          localized(language, 'offset 超出章节范围', 'offset is outside the chapter'),
        )
      }
      const blockIndex = blockIndexAtOffset(blocks, offset)
      const blockStart = blockOffsets(blocks)[blockIndex] ?? 0
      const blockText = typeof blocks[blockIndex]?.text === 'string' ? blocks[blockIndex].text : ''
      const blockOffset = Math.max(0, Math.min(offset - blockStart, blockText.length))
      const quote = typeof args?.quote === 'string' ? args.quote.trim() : ''
      if (!quote || quote.length > 2000) {
        throw new ReaderError(
          'invalid-select',
          localized(language, '选中原文需要 1-2000 个字符', 'Selection quote must be 1-2000 characters'),
        )
      }
      const action = await api.queue({
        type: 'select',
        bookId: opened.bookId,
        bookTitle: opened.title,
        chapterId: target.id,
        offset,
        quote,
        blockIndex,
        blockOffset,
        dedupeKey: `select:${opened.bookId}:${target.id}:${offset}:${quote}`,
      })
      return {
        state: action.state,
        actionId: action.id,
        queued: action.state === 'queued',
        bookId: opened.bookId,
        bookTitle: opened.title,
        chapterId: target.id,
        chapterTitle: target.title,
        offset,
        blockIndex,
        blockOffset,
        locator: toLocator({ bookId: opened.bookId, chapterId: target.id, offset }),
        jumpUrl: buildReaderJumpUrl(opened.bookId, target.id, offset),
        quote,
        message: localized(
          language,
          '选中已排队，阅读器会在 1 秒内响应。',
          'Selection queued; the reader will respond within a second.',
        ),
      }
    },
  })
}
