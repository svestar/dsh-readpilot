import type { Book } from '../library/book.ts'
import type { BookCacheRecord } from '../reading/cache-store.ts'
import type { EmbeddingClient } from './embeddings.ts'
import { EmbeddingError } from './embeddings.ts'
import { buildSemanticIndex, captureSemanticIndexGeneration, loadSemanticIndex } from './index-store.ts'
import { semanticConfigFingerprint } from './semantic-config.ts'
import type { SemanticSearchSettings } from './settings.ts'
import { ReaderError } from '../../lib/errors.ts'

export interface SemanticIndexBuildStatus {
  running: boolean
  total: number
  done: number
  indexed: number
  skipped: number
  failed: number
  error: string | null
  startedAt: string | null
  finishedAt: string | null
}

export interface SemanticIndexBuilderDependencies {
  dataDir: string
  books(): Promise<Book[]>
  ensureParsed(book: Book): Promise<BookCacheRecord>
  client(): Promise<EmbeddingClient>
  settings: { read(): Promise<SemanticSearchSettings> }
  now?(): number
}

function idle(): SemanticIndexBuildStatus {
  return {
    running: false,
    total: 0,
    done: 0,
    indexed: 0,
    skipped: 0,
    failed: 0,
    error: null,
    startedAt: null,
    finishedAt: null,
  }
}

/** Current library membership for a book identity; shared with search-triggered builds. */
export function isLibraryMember(books: readonly Book[], book: Book): boolean {
  return books.some(candidate =>
    candidate.id === book.id
    && candidate.contentKey === book.contentKey
    && candidate.path === book.path)
}

/** Sequential, cancellable bulk indexer for the current library. */
export function createSemanticIndexBuilder(deps: SemanticIndexBuilderDependencies) {
  const clock = deps.now ?? (() => Date.now())
  let status = idle()
  let cancelRequested = false
  let running: Promise<void> | null = null
  let starting: Promise<SemanticIndexBuildStatus> | null = null

  const snapshot = (): SemanticIndexBuildStatus => ({ ...status })
  const isMember = async (book: Book): Promise<boolean> => isLibraryMember(await deps.books(), book)

  async function run(books: readonly Book[]): Promise<void> {
    try {
      const client = await deps.client()
      for (const book of books) {
        if (cancelRequested) {
          status.error = 'cancelled'
          break
        }
        const settings = await deps.settings.read()
        if (!settings.enabled || !settings.consentedAt) {
          status.error = 'disabled'
          break
        }
        const configFingerprint = semanticConfigFingerprint(settings.consentedConfigKey ?? '')
        try {
          const generation = captureSemanticIndexGeneration(deps.dataDir, book.id)
          if (!await isMember(book)) {
            status.skipped += 1
          } else {
            const parsed = await deps.ensureParsed(book)
            const existing = await loadSemanticIndex(deps.dataDir, book, client.model, configFingerprint)
            if (existing) {
              status.skipped += 1
            } else if (!await isMember(book)) {
              status.skipped += 1
            } else {
              let persistSkipped = false
              await buildSemanticIndex({
                dataDir: deps.dataDir,
                book,
                chapters: parsed.chapters,
                client,
                configFingerprint,
                generation,
                onPersistSkipped: () => { persistSkipped = true },
              })
              if (persistSkipped) status.skipped += 1
              else status.indexed += 1
            }
          }
        } catch (error) {
          status.failed += 1
          status.error = error instanceof Error ? error.message : String(error)
          if (error instanceof EmbeddingError) {
            status.done += 1
            break
          }
        }
        status.done += 1
      }
    } catch (error) {
      status.error = error instanceof Error ? error.message : String(error)
    } finally {
      status.running = false
      status.finishedAt = new Date(clock()).toISOString()
      running = null
    }
  }

  async function start(): Promise<SemanticIndexBuildStatus> {
    if (status.running) return snapshot()
    if (starting) return starting
    cancelRequested = false
    const task = (async () => {
      const settings = await deps.settings.read()
      if (!settings.enabled || !settings.consentedAt) {
        throw new ReaderError('semantic-disabled', '语义检索未启用或未同意')
      }
      const books = (await deps.books()).filter(book => book.supported)
      status = {
        ...idle(),
        running: true,
        total: books.length,
        startedAt: new Date(clock()).toISOString(),
      }
      running = run(books)
      void running.catch(() => undefined)
      return snapshot()
    })()
    starting = task.then(
      value => {
        starting = null
        return value
      },
      error => {
        starting = null
        throw error
      },
    )
    return starting
  }

  function cancel(): SemanticIndexBuildStatus {
    cancelRequested = true
    return snapshot()
  }

  /** Cancel and wait for the current book to settle so no write lands afterwards. */
  async function stop(): Promise<void> {
    cancelRequested = true
    if (starting) await starting.catch(() => undefined)
    if (running) await running
  }

  return {
    start,
    cancel,
    stop,
    status: snapshot,
  }
}
