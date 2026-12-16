import type { Note, Screen } from '../../lib/types.ts'
import { bookmarkContext } from './bookmark-label.ts'
import { bookmarkPosition, currentReadingSpot } from './bookmark-position.ts'

export interface BookmarkTarget {
  chapterId: string
  blockIndex: number
  offset: number
  chapterTitle: string
  pageLabel: string
}

/** 当前页的书签落点；量不到正文块时退回章首。 */
export function bookmarkTarget(
  screen: Screen,
  chapterId: string,
  contentRef: { current: HTMLElement | null },
): BookmarkTarget {
  const spot = bookmarkPosition(currentReadingSpot(contentRef.current))
  const context = bookmarkContext(screen, chapterId)
  return { chapterId, ...spot, chapterTitle: context.chapterTitle, pageLabel: context.pageLabel }
}

/** 同一页的书签：章节与正文落点一致，有 PDF 页码标签时也要一致。 */
export function findCurrentBookmark(bookmarks: readonly Note[], target: BookmarkTarget): Note | undefined {
  return bookmarks.find(note => note.kind === 'bookmark'
    && note.chapterId === target.chapterId
    && note.blockIndex === target.blockIndex
    && note.offset === target.offset
    && (!target.pageLabel || note.annotation === target.pageLabel))
}
