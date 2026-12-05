import { buildKnowledgeSource } from '../../../shared/contracts/location.ts'
import type { KnowledgeSource } from '../../../shared/contracts/location.ts'
import type { NoteRecord } from '../../../shared/contracts/notes.ts'
import { buildReaderJumpUrl } from '../../../shared/jump-url.ts'
import type { Book } from '../library/book.ts'
import { blockOffsets } from '../reading/block-offsets.ts'

interface NoteChapter {
  id: string
  title: string
  blocks: readonly { text: string }[]
}

/** Notes store block-relative offsets; `start` is already a chapter offset. */
function chapterOffset(chapter: NoteChapter | undefined, record: NoteRecord): number | undefined {
  if (Number.isInteger(record.start) && (record.start as number) >= 0) return record.start
  if (!chapter) return undefined
  const blockStart = blockOffsets(chapter.blocks)[record.blockIndex]
  return blockStart === undefined ? undefined : blockStart + record.offset
}

export function buildNoteSource(book: Book, chapter: NoteChapter | undefined, record: NoteRecord): KnowledgeSource {
  const offset = chapterOffset(chapter, record)
  return buildKnowledgeSource({
    location: {
      bookId: book.id,
      chapterId: record.chapterId,
      blockIndex: record.blockIndex,
      ...(offset === undefined ? {} : { offset }),
    },
    bookTitle: book.title,
    ...(chapter ? { chapterTitle: chapter.title } : {}),
    quote: record.quote,
    jumpUrl: buildReaderJumpUrl(book.id, record.chapterId, offset),
  })
}

export function chaptersById(chapters: readonly NoteChapter[]): Map<string, NoteChapter> {
  return new Map<string, NoteChapter>(chapters.map(chapter => [chapter.id, chapter]))
}
