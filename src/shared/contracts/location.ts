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
