/** Canonical position inside one book. */
export interface DocumentLocation {
  bookId: string
  chapterId?: string
  page?: number
  blockIndex?: number
  offset?: number
  quote?: string
  contentVersion?: string
}

/** A location that can be cited back to the source. */
export interface KnowledgeSource {
  location: DocumentLocation
  bookTitle: string
  chapterTitle?: string
  quote?: string
  jumpUrl?: string
}

export interface LocatorTarget {
  bookId: string
  chapterId: string
  offset: number
}

/** Wire form used by tools and jump links. */
export function toLocator(location: LocatorTarget): string {
  if (!location.bookId || !location.chapterId || !Number.isInteger(location.offset) || location.offset < 0) {
    throw new Error('invalid DocumentLocation for locator')
  }
  return `${location.bookId}:${location.chapterId}:${location.offset}`
}

/** Parse the legacy `bookId:chapterId:offset` locator without guessing. */
export function parseLocator(value: string): LocatorTarget | null {
  const parts = value.trim().split(':')
  if (parts.length !== 3) return null
  const [bookId, chapterId, rawOffset] = parts
  if (!bookId || !chapterId || !/^\d+$/.test(rawOffset)) return null
  return { bookId, chapterId, offset: Number(rawOffset) }
}
