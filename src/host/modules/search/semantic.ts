import type { SearchMatch, SearchUnreadableBook } from '../../../shared/contracts/search.ts'
import type { Book } from '../library/book.ts'
import type { BookCacheRecord } from '../reading/cache-store.ts'
import { chapterText } from '../reading/formats.ts'
import { buildReaderJumpUrl } from '../../../shared/jump-url.ts'
import { buildKnowledgeSource, toLocator } from '../../../shared/contracts/location.ts'
import { EmbeddingError, type EmbeddingClient } from './embeddings.ts'
import { isLibraryMember } from './index-build.ts'
import {
  buildSemanticIndex, captureSemanticIndexGeneration, loadSemanticIndex, type SemanticIndex,
} from './index-store.ts'
import { SearchProviderError } from './provider.ts'
import type { SearchProvider, SearchProviderRequest, SearchProviderResult } from './provider.ts'
import { semanticConfigFingerprint } from './semantic-config.ts'
import { createSemanticSearchSettings } from './settings.ts'

const MAX_SEARCH_PARSE_BYTES = 128 * 1024 * 1024
const MAX_SEARCH_PARSE_MS = 3000

export interface SemanticSearchDependencies {
  dataDir: string
  client(): Promise<EmbeddingClient>
  ensureParsed(book: Book): Promise<BookCacheRecord>
  books(): Promise<Book[]>
}

function cosine(left: number[], right: number[]): number {
  let dot = 0
  let leftNorm = 0
  let rightNorm = 0
  for (let index = 0; index < left.length; index += 1) {
    dot += left[index] * right[index]
    leftNorm += left[index] * left[index]
    rightNorm += right[index] * right[index]
  }
  if (leftNorm === 0 || rightNorm === 0) return 0
  return dot / (Math.sqrt(leftNorm) * Math.sqrt(rightNorm))
}

function providerError(error: unknown): never {
  if (error instanceof SearchProviderError) throw error
  const reason = error instanceof Error ? error.message : String(error)
  throw new SearchProviderError(reason, error instanceof EmbeddingError ? error.retryable : false)
}

/** Transient local read failure; retryable so search can fall back to literal results. */
function readFailure(scope: string, error: unknown): SearchProviderError {
  const reason = error instanceof Error ? error.message : String(error)
  return new SearchProviderError(`${scope}: ${reason}`, true)
}

/** Embedding-backed retrieval; the caller decides whether it is active. */
export function createSemanticSearchProvider({
  dataDir,
  client,
  ensureParsed,
  books,
}: SemanticSearchDependencies): SearchProvider {
  return {
    name: 'semantic',
    degradesToLiteral: true,
    async search(request: SearchProviderRequest): Promise<SearchProviderResult> {
      const matches: SearchMatch[] = []
      const unreadableBooks: SearchUnreadableBook[] = []
      let unreadable = false
      let limited = false
      let scanned = 0
      let parsedBytes = 0
      const startedAt = Date.now()
      const candidates: Array<{ match: SearchMatch; score: number }> = []
      const buildAllowed = !request.applyBudget
      if (request.books.length === 0) {
        return { matches, limited, unreadable, unreadableBooks, scanned }
      }

      let embedding: EmbeddingClient
      let queryVector: number[]
      let configFingerprint: string
      try {
        embedding = await client()
        const vectors = await embedding.embed([request.query])
        queryVector = vectors[0]
      } catch (error) {
        providerError(error)
      }
      try {
        const settings = await createSemanticSearchSettings(dataDir).read()
        configFingerprint = semanticConfigFingerprint(settings.consentedConfigKey ?? '')
      } catch (error) {
        throw readFailure('semantic settings read failed', error)
      }

      for (const book of request.books) {
        if (request.applyBudget && (
          parsedBytes + book.size > MAX_SEARCH_PARSE_BYTES
          || Date.now() - startedAt > MAX_SEARCH_PARSE_MS
        )) {
          limited = true
          break
        }
        parsedBytes += book.size
        scanned += 1
        let parsed: BookCacheRecord
        try {
          parsed = await ensureParsed(book)
        } catch {
          unreadable = true
          unreadableBooks.push({ bookId: book.id, bookTitle: book.title })
          continue
        }
        let index: SemanticIndex | null = null
        try {
          index = await loadSemanticIndex(dataDir, book, embedding.model, configFingerprint)
        } catch {
          index = null
        }
        if (!index && buildAllowed) {
          const generation = captureSemanticIndexGeneration(dataDir, book.id)
          try {
            let members: Book[]
            try {
              members = await books()
            } catch (error) {
              throw readFailure('library membership read failed', error)
            }
            if (!isLibraryMember(members, book)) {
              limited = true
              continue
            }
            // A chapter-scoped request must not send or persist the whole book.
            const chapters = request.chapterId
              ? parsed.chapters.filter(chapter => chapter.id === request.chapterId)
              : parsed.chapters
            let persistSkipped = false
            index = await buildSemanticIndex({
              dataDir,
              book,
              chapters,
              client: embedding,
              configFingerprint,
              persist: !request.chapterId,
              generation,
              onPersistSkipped: () => { persistSkipped = true },
            })
            if (persistSkipped) {
              limited = true
              continue
            }
          } catch (error) {
            providerError(error)
          } finally {
            generation.release()
          }
        }
        if (!index) {
          limited = true
          continue
        }
        if (index.chunks.length === 0) continue
        if (index.dimensions !== queryVector.length) {
          throw new SearchProviderError(
            `semantic index dimensions ${index.dimensions} do not match the query ${queryVector.length}`,
          )
        }
        const chapters = new Map(parsed.chapters.map(chapter => [chapter.id, chapter]))
        const chapterTexts = new Map<string, string>()
        for (const chunk of index.chunks) {
          if (request.chapterId && chunk.chapterId !== request.chapterId) continue
          const chapter = chapters.get(chunk.chapterId)
          if (!chapter) continue
          let text = chapterTexts.get(chapter.id)
          if (text === undefined) {
            text = chapterText(chapter)
            chapterTexts.set(chapter.id, text)
          }
          const slice = text.slice(chunk.offset, chunk.offset + chunk.length)
          if (!slice.trim()) continue
          const score = cosine(queryVector, chunk.vector)
          if (!Number.isFinite(score)) continue
          const snippetStart = Math.max(0, chunk.offset - request.contextBefore)
          const snippetEnd = Math.min(text.length, chunk.offset + chunk.length + request.contextAfter)
          const jumpUrl = buildReaderJumpUrl(book.id, chapter.id, chunk.offset)
          candidates.push({
            score,
            match: {
              bookId: book.id,
              bookTitle: book.title,
              chapterId: chapter.id,
              chapterTitle: chapter.title,
              offset: chunk.offset,
              snippet: text.slice(snippetStart, snippetEnd).replace(/\s+/g, ' ').trim(),
              locator: toLocator({ bookId: book.id, chapterId: chapter.id, offset: chunk.offset }),
              jumpUrl,
              source: buildKnowledgeSource({
                location: { bookId: book.id, chapterId: chapter.id, offset: chunk.offset },
                bookTitle: book.title,
                chapterTitle: chapter.title,
                quote: slice,
                jumpUrl,
              }),
            },
          })
        }
        if (index.truncated) limited = true
      }
      candidates.sort((left, right) => right.score - left.score)
      for (const candidate of candidates) {
        if (matches.length >= request.maxResults) {
          limited = true
          break
        }
        matches.push(candidate.match)
      }
      return { matches, limited, unreadable, unreadableBooks, scanned }
    },
  }
}