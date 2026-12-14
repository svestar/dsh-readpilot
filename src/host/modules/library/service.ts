import type {
  ProgressMap,
  PromptSyncState,
  ReaderState,
  Settings,
  WorkspaceLanguage,
} from '../../../shared/contracts/library.ts'
import type { CompanionSettings, SessionMap } from '../../../shared/contracts/companion.ts'
import type { NoteFileRecord } from '../../../shared/contracts/notes.ts'
import type { HostContext } from '../../types.ts'
import { ReaderError } from '../../lib/errors.ts'
import type { Book } from './book.ts'
import { findBookByKey } from './book.ts'
import { createLibraryConfigure } from './configure.ts'
import { createDuplicateService } from './duplicate.ts'
import { createLibraryMetaService, type LibraryMetaService } from './meta-service.ts'
import { createLibraryMetaStore } from './meta-store.ts'
import { createLibraryScan } from './scan.ts'
import { loadSettings, readWorkspaceIdSync, readWorkspaceLanguageSync } from './settings.ts'
import { createLibraryState, createWorkspaceSync } from './state.ts'
import type { ToolPromptLine } from '../tools/prompt-map.ts'

export interface LibraryServiceDependencies {
  dataDir: string
  ctx?: HostContext
  notes(bookId: string): Promise<unknown[]>
  noteFiles(book: { id: string; title: string; path?: string }): Promise<NoteFileRecord[]>
  progress(): Promise<ProgressMap>
  sessions(): Promise<SessionMap>
  companion(): Promise<CompanionSettings>
  archivedSessionIds(): string[]
  toolPromptLines(): readonly ToolPromptLine[]
  removeBookArtifacts?(bookId: string): Promise<void>
  /** Drop derived artifacts for books no longer present after a rescan/configure. */
  pruneBookArtifacts?(bookIds: string[]): Promise<void>
}

export interface LibraryService extends LibraryMetaService {
  books(options?: { fresh?: boolean }): Promise<Book[]>
  resolveBook(bookId: unknown): Promise<Book>
  findBook(key: unknown): Promise<Book | undefined>
  currentSettings(): Promise<Settings>
  workspaceLanguage(): WorkspaceLanguage
  /** 同步返回书库工作区 ID，供角色注入按会话判定。 */
  workspaceId(): string | null
  state(): Promise<ReaderState>
  rescan(): Promise<ReaderState>
  syncPrompt(): Promise<PromptSyncState>
  configure(payload?: { path?: unknown; locale?: unknown }): Promise<ReaderState>
  deleteDuplicate(payload?: { bookId?: unknown }): Promise<ReaderState>
  dispose(): Promise<void>
}

export function createLibraryService(deps: LibraryServiceDependencies): LibraryService {
  let cachedLanguage: WorkspaceLanguage = readWorkspaceLanguageSync(deps.dataDir)
  let cachedWorkspaceId: string | null = readWorkspaceIdSync(deps.dataDir)
  const currentSettings = async () => {
    const settings = await loadSettings(deps.dataDir)
    cachedLanguage = settings.workspaceLanguage ?? 'zh'
    cachedWorkspaceId = settings.workspaceId ?? null
    return settings
  }
  const scan = createLibraryScan({ dataDir: deps.dataDir, ctx: deps.ctx, currentSettings })
  const workspace = createWorkspaceSync(currentSettings, deps.toolPromptLines)
  const metaStore = createLibraryMetaStore(deps.dataDir)

  async function resolveBook(bookId: unknown): Promise<Book> {
    const books = await scan.books()
    const book = books.find(candidate => candidate.id === bookId)
    if (!book) throw new ReaderError('book-not-found', `书库中找不到书籍：${String(bookId)}`)
    return book
  }

  const state = createLibraryState({
    currentSettings,
    books: options => scan.books(options),
    progress: deps.progress,
    sessions: deps.sessions,
    meta: () => metaStore.list(),
    companion: deps.companion,
    archivedSessionIds: deps.archivedSessionIds,
    syncPrompt: settings => workspace.syncFor(settings),
    refreshWatch: dir => scan.refreshWatch(dir),
  })

  const configure = createLibraryConfigure({
    ctx: deps.ctx,
    dataDir: deps.dataDir,
    scan,
    currentSettings,
    state,
  })

  async function pruneArtifacts(): Promise<void> {
    if (!deps.pruneBookArtifacts) return
    const books = await scan.books()
    await deps.pruneBookArtifacts(books.map(book => book.id))
  }

  const deleteDuplicate = createDuplicateService({
    dataDir: deps.dataDir,
    books: options => scan.books(options),
    currentSettings,
    notes: deps.notes,
    noteFiles: deps.noteFiles,
    progress: deps.progress,
    sessions: deps.sessions,
    meta: () => metaStore.list(),
    removeBookArtifacts: deps.removeBookArtifacts,
    invalidate: () => scan.invalidate(),
    state,
  })

  const meta = createLibraryMetaService({ resolveBook, store: metaStore })

  return {
    books: options => scan.books(options),
    resolveBook,
    findBook: async key => findBookByKey(await scan.books(), key),
    currentSettings,
    workspaceLanguage: () => cachedLanguage,
    workspaceId: () => cachedWorkspaceId,
    state,
    rescan: async () => {
      scan.invalidate()
      const next = await state()
      await pruneArtifacts()
      return next
    },
    syncPrompt: () => workspace.syncPrompt(),
    configure: async payload => {
      const next = await configure(payload)
      await pruneArtifacts()
      return next
    },
    deleteDuplicate,
    ...meta,
    dispose: () => scan.dispose(),
  }
}
