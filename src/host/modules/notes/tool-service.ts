import type { Book } from '../library/book.ts'
import { bookLookupError } from '../library/book.ts'
import type { WorkspaceLanguage } from '../../../shared/contracts/library.ts'
import type { NotesStore } from './store.ts'
import type { ReadingService } from '../reading/service.ts'
import type { ReaderReceiptInput } from '../../../shared/contracts/actions.ts'
import { chapterNotFound, findChapterByKey } from '../reading/chapter-key.ts'
import { blockIndexAtOffset, blockOffsets } from '../reading/block-offsets.ts'
import { chapterText } from '../reading/formats.ts'
import { parseLocator } from '../../../shared/contracts/location.ts'
import { ReaderError } from '../../lib/errors.ts'
import { buildNoteSource, chaptersById } from './source.ts'

function localized(language: WorkspaceLanguage, zh: string, en: string): string {
  return language === 'en' ? en : zh
}

function positionAtChapterOffset(
  blocks: readonly { text: string }[],
  chapterOffset: number,
): { blockIndex: number; offset: number } {
  const index = blockIndexAtOffset(blocks, chapterOffset)
  const start = blockOffsets(blocks)[index] ?? 0
  const blockLength = blocks[index]?.text.length ?? 0
  return {
    blockIndex: index,
    offset: Math.max(0, Math.min(chapterOffset - start, blockLength)),
  }
}

export interface NotesToolDependencies {
  books(): Promise<Book[]>
  findBook(books: Book[], key: unknown): Book | undefined
  notes: NotesStore
  reading: Pick<ReadingService, 'ensureParsed'>
  recordReaderReceipt(input: ReaderReceiptInput): Promise<unknown>
  recentActions(bookId: string): Array<{
    id: string
    type: string
    summary: string
    createdAt: number
    undoable: boolean
    status: string
    undoneAt?: number
  }>
  notesEnabled(bookId: string): boolean
  rebuildNotesContext(bookId: string): Promise<number>
  workspaceLanguage(): Promise<WorkspaceLanguage>
}

export function createNotesToolService(deps: NotesToolDependencies) {
  /** Sources are optional metadata; list/update must still work when a book cannot be parsed. */
  async function chaptersOf(book: Book) {
    try {
      return chaptersById((await deps.reading.ensureParsed(book)).chapters)
    } catch {
      return null
    }
  }

  async function toolNote({ action, book, chapter, blockIndex, offset, chapterOffset, quote, note, color, noteId, locator, kind, sessionId }: any = {}): Promise<any> {
    const language = await deps.workspaceLanguage()
    const books = await deps.books()
    const parsedLocator = typeof locator === 'string' ? parseLocator(locator) : null
    if (locator !== undefined && !parsedLocator) {
      throw new ReaderError('invalid-note', localized(language, 'locator 无效', 'Invalid locator'))
    }
    if (parsedLocator && action !== 'add') {
      throw new ReaderError('invalid-note', localized(language, 'locator 只用于 add', 'locator is only supported for add'))
    }
    const found = deps.findBook(books, parsedLocator?.bookId ?? book)
    if (!found) {
      throw bookLookupError(language, parsedLocator?.bookId ?? book, books)
    }
    if (action === 'list') {
      const records = await deps.notes.list(found.id)
      const chapters = records.length > 0 ? await chaptersOf(found) : null
      return {
        bookId: found.id,
        bookTitle: found.title,
        notes: records.map(record => ({
          ...record,
          source: buildNoteSource(found, chapters?.get(record.chapterId), record),
        })),
        recentActions: deps.recentActions(found.id),
      }
    }
    if (action === 'update' || action === 'delete') {
      const id = typeof noteId === 'string' ? noteId : ''
      if (!id) throw new ReaderError('invalid-note', localized(language, 'noteId 不能为空', 'noteId is required'))
      const previous = (await deps.notes.list(found.id)).find(item => item.id === id)
      if (action === 'delete') {
        const deleted = await deps.notes.remove(found.id, id)
        if (!deleted) {
          throw new ReaderError('note-not-found', localized(language, '批注不存在', 'Annotation not found'))
        }
        if (previous) {
          await deps.recordReaderReceipt({
            type: 'annotation.delete',
            bookId: found.id,
            bookTitle: found.title,
            sessionId,
            summary: localized(
              language,
              `删除批注：${previous.quote.slice(0, 40) || previous.note.slice(0, 40)}`,
              `Deleted annotation: ${previous.quote.slice(0, 40) || previous.note.slice(0, 40)}`,
            ),
            undo: { kind: 'restoreNote', bookId: found.id, note: previous },
          })
        }
        if (deps.notesEnabled(found.id)) await deps.rebuildNotesContext(found.id)
        return { bookId: found.id, bookTitle: found.title, noteId: id, deleted }
      }
      const patch: Record<string, string> = {}
      if (typeof note === 'string') patch.note = note
      if (typeof quote === 'string') patch.quote = quote
      if (typeof color === 'string') patch.color = color
      if (Object.keys(patch).length === 0) {
        throw new ReaderError(
          'invalid-note',
          localized(language, '更新批注需要 note、quote 或 color', 'Updating an annotation needs note, quote or color'),
        )
      }
      const record = await deps.notes.update(found.id, id, patch)
      if (previous) {
        await deps.recordReaderReceipt({
          type: 'annotation.update',
          bookId: found.id,
          bookTitle: found.title,
          sessionId,
          summary: localized(
            language,
            `修改批注：${previous.quote.slice(0, 40) || id}`,
            `Updated annotation: ${previous.quote.slice(0, 40) || id}`,
          ),
          undo: { kind: 'restoreNote', bookId: found.id, note: previous },
        })
      }
      if (deps.notesEnabled(found.id)) await deps.rebuildNotesContext(found.id)
      const chapters = await chaptersOf(found)
      return {
        bookId: found.id,
        bookTitle: found.title,
        noteId: id,
        note: record,
        source: buildNoteSource(found, chapters?.get(record.chapterId), record),
      }
    }
    if (action !== 'add') {
      throw new ReaderError(
        'invalid-note-action',
        localized(language, `未知笔记操作：${String(action)}`, `Unknown note action: ${String(action)}`),
      )
    }
    const noteKind = kind === 'bookmark' ? 'bookmark' : 'annotation'
    if (noteKind !== 'bookmark' && (typeof quote !== 'string' || !quote.trim())) {
      throw new ReaderError('invalid-note', localized(language, '批注需要引用原文', 'An annotation needs quoted text'))
    }
    if (parsedLocator && book !== undefined && deps.findBook(books, book)?.id !== found.id) {
      throw new ReaderError('invalid-note', localized(language, 'locator 与 book 不一致', 'locator does not match the book'))
    }
    const parsed = await deps.reading.ensureParsed(found)
    let target
    if (parsedLocator) {
      target = parsed.chapters.find(item => item.id === parsedLocator.chapterId)
      if (!target) throw chapterNotFound(language, parsedLocator.chapterId, parsed.chapters)
      if (chapter !== undefined) {
        const explicit = findChapterByKey(parsed.chapters, chapter)
        if (!explicit || explicit.id !== target.id) {
          throw new ReaderError('invalid-note', localized(language, 'locator 与 chapter 不一致', 'locator does not match the chapter'))
        }
      }
    } else {
      target = findChapterByKey(parsed.chapters, chapter)
      if (!target) {
        throw chapterNotFound(language, chapter, parsed.chapters)
      }
    }
    if (chapterOffset !== undefined) {
      if (!Number.isInteger(chapterOffset) || chapterOffset < 0) {
        throw new ReaderError('invalid-note', localized(language, 'offset 必须是非负整数', 'offset must be a non-negative integer'))
      }
      if (chapterOffset > chapterText(target).length) {
        throw new ReaderError('invalid-note', localized(language, 'offset 超出章节', 'offset is outside the chapter'))
      }
    }
    let position: { blockIndex: number; offset: number }
    if (parsedLocator) {
      if (!target.blocks.length || parsedLocator.offset > chapterText(target).length) {
        throw new ReaderError('invalid-note', localized(language, 'locator 位置超出章节', 'locator is outside the chapter'))
      }
      position = positionAtChapterOffset(target.blocks, parsedLocator.offset)
    } else if (chapterOffset !== undefined) {
      position = positionAtChapterOffset(target.blocks, chapterOffset)
    } else if (blockIndex === undefined && offset !== undefined) {
      if (!Number.isInteger(offset) || offset < 0) {
        throw new ReaderError('invalid-note', localized(language, 'offset 必须是非负整数', 'offset must be a non-negative integer'))
      }
      if (offset > chapterText(target).length) {
        throw new ReaderError('invalid-note', localized(language, 'offset 超出章节', 'offset is outside the chapter'))
      }
      position = positionAtChapterOffset(target.blocks, offset)
    } else if (blockIndex === undefined) {
      position = { blockIndex: 0, offset: 0 }
    } else {
      const index = blockIndex
      const block = Number.isInteger(index) && index >= 0 ? target.blocks[index] : undefined
      if (!block) {
        throw new ReaderError('invalid-note', localized(language, 'blockIndex 超出章节块范围', 'blockIndex is outside the chapter blocks'))
      }
      const blockOffset = offset === undefined ? 0 : offset
      if (!Number.isInteger(blockOffset) || blockOffset < 0 || blockOffset > (block.text?.length ?? 0)) {
        throw new ReaderError('invalid-note', localized(language, 'offset 超出块范围', 'offset is outside the block'))
      }
      position = { blockIndex: index, offset: blockOffset }
    }
    const label = noteKind === 'bookmark'
      ? (typeof note === 'string' && note.trim() ? note.trim() : target.title)
      : (typeof note === 'string' ? note : '')
    if (noteKind === 'bookmark' && !label.trim()) {
      throw new ReaderError('invalid-note', localized(language, '书签需要标签', 'A bookmark needs a label'))
    }
    const record = await deps.notes.add(found.id, {
      kind: noteKind,
      ...(noteKind === 'annotation' ? { color } : {}),
      chapterId: target.id,
      blockIndex: position.blockIndex,
      offset: position.offset,
      quote: noteKind === 'bookmark' ? '' : (typeof quote === 'string' ? quote : ''),
      note: label,
    })
    if (deps.notesEnabled(found.id)) await deps.rebuildNotesContext(found.id)
    const receipt = await deps.recordReaderReceipt({
      type: noteKind === 'bookmark' ? 'bookmark.add' : 'annotation.add',
      bookId: found.id,
      bookTitle: found.title,
      sessionId,
      summary: noteKind === 'bookmark'
        ? localized(language, `新增书签：${label}`, `Added bookmark: ${label}`)
        : localized(
          language,
          `新增批注：${record.quote.slice(0, 40) || '划线'}`,
          `Added annotation: ${record.quote.slice(0, 40) || 'highlight'}`,
        ),
      undo: { kind: 'deleteNote', bookId: found.id, noteId: record.id },
    })
    return {
      bookId: found.id,
      bookTitle: found.title,
      chapterId: target.id,
      chapterTitle: target.title,
      note: record,
      source: buildNoteSource(found, target, record),
      receipt,
    }
  }

  return { toolNote }
}
