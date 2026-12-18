import type { ReaderState } from '../shared/contracts/library.ts'
import type { SearchResult } from '../shared/contracts/search.ts'
import type { Router } from './router.ts'
import { errorCode, errorRetryable } from './lib/errors.ts'
import type { LibraryService } from './modules/library/service.ts'
import type { ReadingService } from './modules/reading/service.ts'
import type { createSearch } from './modules/search/service.ts'
import type { createNotesService } from './modules/notes/service.ts'
import type { createNotesToolService } from './modules/notes/tool-service.ts'
import type { createReadingToolService } from './modules/reading/tool-service.ts'
import type { MemoryModule } from './modules/memory/index.ts'
import type { RoleModule } from './modules/role/index.ts'
import type { createPromptsModule } from './modules/prompts/index.ts'
import type { createCompanionService } from './modules/companion/service.ts'
import type { createActionsService } from './modules/actions/service.ts'
import type { createBackupService } from './modules/backup/index.ts'
import type { createTranslationService } from './modules/translation/service.ts'
import { bookLookupError, findBookByKey } from './modules/library/book.ts'

export interface ReaderApiDependencies {
  library: LibraryService
  reading: ReadingService
  search: ReturnType<typeof createSearch>
  notes: ReturnType<typeof createNotesService>
  notesTools: ReturnType<typeof createNotesToolService>
  readingTools: ReturnType<typeof createReadingToolService>
  memory: MemoryModule
  role: RoleModule
  prompts: ReturnType<typeof createPromptsModule>['prompts']
  companion: ReturnType<typeof createCompanionService>
  actions: ReturnType<typeof createActionsService>
  backup: ReturnType<typeof createBackupService>
  translation: ReturnType<typeof createTranslationService>
  router: Router
  libraryMeta(): Promise<any>
  state(): Promise<ReaderState>
  dispose(): Promise<void>
}

export function createReaderApi(deps: ReaderApiDependencies) {
  async function toolBooks(): Promise<any> {
    const snapshot = await deps.state()
    return {
      libraryDir: snapshot.settings.libraryDir,
      books: snapshot.books.map(book => ({
        id: book.id,
        title: book.title,
        format: book.format,
        supported: book.supported,
        size: book.size,
        progress: book.progress,
      })),
    }
  }

  async function toolSearch(payload: any = {}): Promise<SearchResult> {
    if (!payload.book) return deps.search(payload)
    const books = await deps.library.books()
    const found = findBookByKey(books, payload.book)
    if (!found) {
      const language = (await deps.library.currentSettings()).workspaceLanguage ?? 'zh'
      throw bookLookupError(language, payload.book, books)
    }
    return deps.search({ ...payload, bookId: found.id })
  }

  async function handleRpc(endpoint: string, payload?: unknown): Promise<{
    ok: boolean
    value?: any
    error?: { code: string; message: string; retryable: boolean; details: Record<string, unknown> }
  }> {
    try {
      return { ok: true, value: await deps.router.handle(endpoint, payload ?? null) }
    } catch (error) {
      return {
        ok: false,
        error: {
          code: errorCode(error, 'reader-error'),
          message: error instanceof Error ? error.message : String(error),
          retryable: errorRetryable(error),
          details: {},
        },
      }
    }
  }

  return {
    state: () => deps.state(),
    readingProgress: (payload?: any) => deps.reading.readingProgress(payload),
    rescan: () => deps.library.rescan(),
    syncPrompt: () => deps.library.syncPrompt(),
    configureLibrary: (payload?: { path?: unknown; locale?: unknown }) => deps.library.configure(payload),
    deleteDuplicate: (payload?: { bookId?: unknown }) => deps.library.deleteDuplicate(payload),
    backupExport: () => deps.backup.backupExport(),
    backupRestore: async (payload?: any) => {
      const value = await deps.backup.backupRestore(payload)
      await deps.role.handlers.refresh().catch(() => {})
      for (const book of value.state?.books ?? []) {
        await deps.notes.rebuildNotesContext(book.id).catch(() => 0)
        await deps.memory.handlers.rebuildMemory(book.id)
        await deps.companion.refreshCompanionContexts(book.id).catch(() => {})
      }
      return value
    },
    open: (payload?: any) => deps.reading.open(payload),
    chapter: (payload?: any) => deps.reading.chapter(payload),
    saveReadingProgress: (payload?: any) => deps.reading.saveReadingProgress(payload),
    setCompanionSession: (payload?: any) => deps.companion.setCompanionSession(payload),
    companionSessions: (payload?: any) => deps.companion.listCompanionSessions(payload),
    sessionAlive: (payload?: any) => deps.companion.sessionAlive(payload),
    sessionBook: (payload?: any) => deps.companion.sessionBook(payload),
    setCompanionPolicy: (payload?: any) => deps.companion.setCompanionPolicy(payload),
    setCompanionContext: (payload?: any) => deps.companion.setCompanionContext(payload),
    syncCompanionContexts: () => deps.companion.syncCompanionContexts(),
    cleanupBlankCompanionSessions: () => deps.companion.cleanupBlankSessions(),
    markCompanionSessionStarted: (sessionId: unknown) => deps.companion.markSessionStarted(sessionId),
    companionContextOf: (sessionId: unknown) => deps.companion.companionContextOf(sessionId),
    readerGuardOf: (sessionId: unknown) => deps.companion.readerGuardOf(sessionId),
    setNoteContext: (payload?: any) => deps.notes.setNoteContext(payload),
    setNoteContextState: (payload?: any) => deps.notes.setNoteContextState(payload),
    setNotesGlobal: (payload?: any) => deps.notes.setNotesGlobal(payload),
    setAutoApplyNotes: (payload?: any) => deps.notes.setAutoApplyNotes(payload),
    notesContextFor: (sessionId: unknown) => deps.notes.notesContextFor(sessionId),
    memory: (payload?: any) => deps.memory.handlers.memory(payload),
    memoryTool: (payload?: any) => deps.memory.handlers.memoryTool(payload),
    memoryContextFor: (sessionId: unknown) => deps.memory.handlers.memoryContextFor(sessionId),
    role: (payload?: any) => deps.role.handlers.role(payload),
    roleContextOf: (sessionId: unknown) => deps.role.handlers.roleContextFor(sessionId),
    syncRoleContexts: () => deps.role.handlers.refresh(),
    prompts: (payload?: any) => deps.prompts(payload),
    readerActions: (payload?: any) => deps.actions.readerActions(payload),
    readerReceipts: (payload?: any) => deps.actions.readerReceipts(payload),
    pushReaderAction: (action: any) => deps.actions.pushReaderAction(action),
    recordReaderReceipt: (input: any) => deps.actions.recordReaderReceipt(input),
    noteDrafts: (payload?: any) => deps.notes.noteDrafts(payload),
    noteDraftCreate: (payload?: any) => deps.notes.noteDraftCreate(payload),
    favoriteConversation: (payload?: any) => deps.notes.favoriteConversation(payload),
    toolNoteFiles: (payload?: any) => deps.notes.toolNoteFiles(payload),
    openNoteFile: (payload?: any) => deps.notes.openNoteFile(payload),
    exportNotes: (payload?: any) => deps.notes.exportNotes(payload),
    exportNotesArchive: (payload?: any) => deps.notes.exportNotesArchive(payload),
    translationProviders: () => deps.translation.translationProviders(),
    translate: (payload?: any) => deps.translation.translate(payload),
    translateBatch: (payload?: any) => deps.translation.translateBatch(payload),
    translationCancel: () => deps.translation.translationCancel(),
    translationCacheClear: () => deps.translation.translationCacheClear(),
    search: (payload?: any) => deps.search(payload),
    libraryMeta: () => deps.libraryMeta(),
    setBookTags: (payload?: any) => deps.library.setBookTags(payload),
    setBookStatus: (payload?: any) => deps.library.setBookStatus(payload),
    setBookRating: (payload?: any) => deps.library.setBookRating(payload),
    toolBooks,
    toolOpen: (payload?: any) => deps.readingTools.toolOpen(payload),
    toolDigest: (payload?: any) => deps.readingTools.toolDigest(payload),
    toolContext: (payload?: any) => deps.readingTools.toolContext(payload),
    toolRead: (payload?: any) => deps.readingTools.toolRead(payload),
    toolSearch,
    toolNote: (payload?: any) => deps.notesTools.toolNote(payload),
    pageView: (payload?: any) => deps.reading.pageView(payload),
    // 媒体路由内部使用 cacheControl 设置响应头；RPC/API 返回值只暴露共享契约字段。
    pdfPage: async (payload?: any) => {
      const { png, contentType } = await deps.reading.pdfPage(payload)
      return { png, contentType }
    },
    cover: async (payload?: any) => {
      const { bytes, contentType } = await deps.reading.cover(payload)
      return { bytes, contentType }
    },
    epubDocument: async (payload?: any) => {
      const { html, contentType } = await deps.reading.epubDocument(payload)
      return { html, contentType }
    },
    epubAsset: async (payload?: any) => {
      const { bytes, contentType } = await deps.reading.epubAsset(payload)
      return { bytes, contentType }
    },
    bookAsset: (payload?: any) => deps.reading.bookAsset(payload),
    handleRpc,
    dispose: () => deps.dispose(),
  }
}

export type ReaderApi = ReturnType<typeof createReaderApi>
