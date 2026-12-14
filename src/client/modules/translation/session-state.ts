const enabledByBook = new Map<string, boolean>()
const listeners = new Set<() => void>()

function notify(): void {
  for (const listener of [...listeners]) listener()
}

/**
 * Bilingual mode lasts for one mounted reading view. The module-level map keeps
 * it across transient panel unmounts (for example switching to another chat
 * panel and back), while a real book open clears the entry.
 */
export function translationEnabledForBook(bookId: string | null): boolean {
  return bookId ? enabledByBook.get(bookId) === true : false
}

export function rememberTranslationEnabled(bookId: string | null, value: boolean): void {
  if (!bookId) return
  if (enabledByBook.get(bookId) === value) return
  enabledByBook.set(bookId, value)
  notify()
}

export function forgetTranslationEnabled(bookId: string | null): void {
  if (!bookId || !enabledByBook.has(bookId)) return
  enabledByBook.delete(bookId)
  notify()
}

/** Keep the main and sidebar readers of one book on the same bilingual state. */
export function subscribeTranslationEnabled(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
