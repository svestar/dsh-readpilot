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
  /** Wire locator derived from `location.chapterId` and `location.offset`. */
  locator?: string
}

export interface KnowledgeSourceInput {
  location: DocumentLocation
  bookTitle: string
  chapterTitle?: string
  quote?: string
  jumpUrl?: string
}

/** Build a source and derive the legacy locator whenever the location allows it. */
export function buildKnowledgeSource(input: KnowledgeSourceInput): KnowledgeSource {
  const source: KnowledgeSource = {
    location: input.location,
    bookTitle: input.bookTitle,
  }
  if (input.chapterTitle) source.chapterTitle = input.chapterTitle
  if (input.quote && input.quote.trim()) source.quote = input.quote
  if (input.jumpUrl) source.jumpUrl = input.jumpUrl
  const { bookId, chapterId, offset } = input.location
  if (chapterId && Number.isInteger(offset) && (offset as number) >= 0) {
    source.locator = toLocator({ bookId, chapterId, offset: offset as number })
  }
  return source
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
