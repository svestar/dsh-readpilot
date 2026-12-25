import type { MediaRoute, HostModule } from './types.ts'
import type { CompanionReadingRecord, CompanionSettings } from '../shared/contracts/companion.ts'
import { effectiveNotesEnabled, memoryContextEnabled } from '../shared/contracts/companion.ts'
import type { ReaderState, WorkspaceLanguage } from '../shared/contracts/library.ts'
import { createRouter, type Router } from './router.ts'
import { createMediaModule } from './modules/media/index.ts'
import { createTranslationModule } from './modules/translation/index.ts'
import { createLibraryModule } from './modules/library/index.ts'
import { createReadingModule } from './modules/reading/index.ts'
import { createSearchModule } from './modules/search/index.ts'
import { createNotesModule } from './modules/notes/index.ts'
import { createMemoryModule } from './modules/memory/index.ts'
import { createRoleModule } from './modules/role/index.ts'
import { createLibraryWorkspaceScope } from './modules/role/workspace-scope.ts'
import { createPromptsModule } from './modules/prompts/index.ts'
import { createCompanionModule } from './modules/companion/index.ts'
import { createActionsModule } from './modules/actions/index.ts'
import { createBackupModule, refreshRestoredContexts } from './modules/backup/index.ts'
import { createPrivacyModule } from './modules/privacy/index.ts'
import type { EmbeddingConfig } from './modules/search/embeddings.ts'
import { deleteSemanticIndex, pruneSemanticIndexes } from './modules/search/index-store.ts'
import { createReadingToolService } from './modules/reading/tool-service.ts'
import { createNotesToolService } from './modules/notes/tool-service.ts'
import { createReaderApi as createApiFacade, type ReaderApi } from './api.ts'
import { loadProgress } from './modules/reading/progress-store.ts'
import { loadSessionsQueued } from './modules/companion/session-store.ts'
import { isDataCorruption } from './lib/fs-json.ts'
import { defaultCompanionSettings, loadCompanionSettings, updateCompanionSettings } from './modules/companion/settings-store.ts'
import { findBookByKey } from './modules/library/book.ts'
import { createBookDataProbe } from './modules/library/book-data.ts'
import { reconcileLibraryDirectory } from './modules/library/scan.ts'
import { attachReaderTools } from './modules/tools/attach.ts'

const APP_VERSION = '0.8.0'

export interface CreateAppOptions {
  dataDir: string
  ctx?: any
  maxBookBytes?: number
  /** Optional OpenAI-compatible embedding provider; empty endpoint keeps literal search. */
  semanticSearch?: EmbeddingConfig
}

export interface PluginApp {
  api: ReaderApi
  modules: HostModule[]
  router: Router
  mediaRoutes: MediaRoute[]
  dispose(): Promise<void>
}

export function createApp({ dataDir, ctx, maxBookBytes, semanticSearch }: CreateAppOptions): PluginApp {
  const companionState: { settings: CompanionSettings } = { settings: defaultCompanionSettings() }
  const readings = new Map<string, CompanionReadingRecord>()
  const contexts = new Map<string, { text: string; updatedAt: number; language: WorkspaceLanguage }>()
  const getSettings = () => companionState.settings
  const updateSettings = async (mutate: (current: CompanionSettings) => CompanionSettings) => {
    const next = await updateCompanionSettings(dataDir, mutate)
    companionState.settings = next
    return next
  }

  const archivedSessionIds = (): string[] => {
    const registry = ctx?.get('workspaceRegistry') as { archivedSessionIds?: unknown } | undefined
    const ids = registry?.archivedSessionIds
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : []
  }

  const notesRef: { current?: ReturnType<typeof createNotesModule> } = {}
  const companionRef: { current?: ReturnType<typeof createCompanionModule> } = {}
  const roleRef: { current?: ReturnType<typeof createRoleModule> } = {}

  const libraryModule = createLibraryModule({
    dataDir,
    ctx,
    notes: async bookId => notesRef.current?.service.notes.list(bookId) ?? [],
    noteFiles: async book => {
      const store = await notesRef.current?.service.noteFiles()
      return store ? store.listProbe(book) : { records: [], certain: true }
    },
    progress: () => loadProgress(dataDir),
    // 会话映射损坏只影响伴读绑定：书库快照照常返回书目，且不改写损坏文件。
    sessions: () => loadSessionsQueued(dataDir).catch(error => {
      if (isDataCorruption(error)) return {}
      throw error
    }),
    // 删除副本前的数据探测不能用降级空对象授权：损坏时按“有数据”处理（见 duplicate）。
    sessionsStrict: () => loadSessionsQueued(dataDir),
    companion: () => loadCompanionSettings(dataDir),
    archivedSessionIds,
    bookHasExtraData: createBookDataProbe(dataDir),
    removeBookArtifacts: bookId => deleteSemanticIndex(dataDir, bookId),
    pruneBookArtifacts: async bookIds => {
      await pruneSemanticIndexes(dataDir, new Set(bookIds))
    },
  })
  const library = libraryModule.service

  const readingModule = createReadingModule({
    dataDir,
    resolveBook: library.resolveBook,
    currentSettings: library.currentSettings,
    maxBookBytes,
    onBookOpened: async bookId => { await roleRef.current?.handlers.ensureBookPlayPrompt(bookId); await companionRef.current?.service.refreshCompanionContexts(bookId) },
  })
  const reading = readingModule.service

  const notesModule = createNotesModule({
    dataDir,
    ctx,
    sessionBook: async sessionId => companionRef.current?.service.sessionBook({ sessionId }) ?? null,
    resolveBook: library.resolveBook,
    books: () => library.books(),
    currentSettings: library.currentSettings,
    openBook: bookId => reading.open({ bookId }),
    ensureParsed: book => reading.ensureParsed(book),
    libraryMeta: () => library.libraryMeta(),
    getSettings,
    updateSettings,
    readings,
  })
  notesRef.current = notesModule
  const notes = notesModule.service

  const memoryModule = createMemoryModule({
    dataDir,
    resolveBook: library.resolveBook,
    books: () => library.books(),
    librarySettings: library.currentSettings,
    getSettings,
    updateSettings,
    readings,
  })

  const roleModule = createRoleModule({
    dataDir,
    resolveBook: library.resolveBook,
    getSettings,
    updateSettings,
    readings,
    workspaceLanguage: () => library.workspaceLanguage(),
    inLibraryWorkspace: createLibraryWorkspaceScope({ ctx, workspaceId: library.workspaceId }),
  })
  roleRef.current = roleModule
  const actionsModule = createActionsModule({
    resolveBook: library.resolveBook,
    notes: notes.notes,
    noteFiles: notes.noteFiles,
    setTags: async (bookId, tags) => (await library.setBookTags({ bookId, tags })).tags,
    setStatus: async (bookId, status) => (await library.setBookStatus({ bookId, status })).status,
    notesEnabled: bookId => effectiveNotesEnabled(getSettings(), bookId),
    rebuildNotesContext: bookId => notes.rebuildNotesContext(bookId),
    refreshCompanionContexts: bookId => companionRef.current?.service.refreshCompanionContexts(bookId) ?? Promise.resolve(),
  })
  const actions = actionsModule.service

  const companionModule = createCompanionModule({
    dataDir,
    ctx,
    books: () => library.books(),
    progress: () => loadProgress(dataDir),
    librarySettings: library.currentSettings,
    workspaceLanguage: () => library.workspaceLanguage(),
    updateSettings,
    notes: {
      enabled: bookId => effectiveNotesEnabled(getSettings(), bookId),
      rebuild: bookId => notes.rebuildNotesContext(bookId),
    },
    memory: {
      enabled: bookId => memoryContextEnabled(getSettings(), bookId),
      rebuild: bookId => memoryModule.handlers.rebuildMemory(bookId),
    },
    recentActions: bookId => actions.recentActionSummary(bookId),
    readings,
    contexts,
  })
  companionRef.current = companionModule
  const companion = companionModule.service

  const searchModule = createSearchModule({
    dataDir,
    resolveBook: library.resolveBook,
    libraryBooks: () => library.books(),
    ensureParsed: book => reading.ensureParsed(book),
    workspaceLanguage: () => library.workspaceLanguage(),
    semantic: semanticSearch,
    local: {
      annotations: bookId => notes.notes.list(bookId), noteFiles: () => notes.noteFiles(), libraryMeta: () => library.libraryMeta(),
    },
  })
  const promptsModule = createPromptsModule({ dataDir, workspaceLanguage: () => library.workspaceLanguage() })
  const backupModule = createBackupModule({
    dataDir,
    appVersion: APP_VERSION,
    books: () => library.books(),
    targetBooks: libraryDir => reconcileLibraryDirectory(dataDir, libraryDir),
    currentSettings: library.currentSettings,
    configureLibrary: payload => library.configure(payload),
    updateSettings,
    refreshContexts: state => refreshRestoredContexts(state, { role: roleModule.handlers, notes, memory: memoryModule.handlers, companion }),
  })
  const mediaModule = createMediaModule()
  const translationModule = createTranslationModule({ dataDir, ctx })
  const privacyModule = createPrivacyModule({
    dataDir,
    semanticBaseConfig: searchModule.semanticBaseConfig,
    semanticSettings: searchModule.semanticSettings,
    builder: searchModule.semanticBuilder,
    translation: translationModule.service,
    books: () => library.books(),
    workspaceLanguage: () => library.workspaceLanguage(),
  })

  const modules: HostModule[] = [
    libraryModule.module,
    readingModule.module,
    searchModule.module,
    notesModule.module,
    memoryModule.module,
    roleModule.module,
    promptsModule.module,
    companionModule.module,
    actionsModule.module,
    backupModule.module,
    translationModule.module,
    privacyModule.module,
    mediaModule,
  ]
  const router = createRouter(modules)
  const state = (): Promise<ReaderState> => library.state()

  const readingTools = createReadingToolService({
    books: () => library.books(),
    findBook: findBookByKey,
    reading,
    notes: (bookId, limit) => notes.notes.summary(bookId, { limit, kind: 'annotation' }),
    recentActions: bookId => actions.recentActionSummary(bookId),
    ensureSessionReading: sessionId => companion.ensureSessionReading(sessionId),
    progress: () => loadProgress(dataDir),
    workspaceLanguage: async () => (await library.currentSettings()).workspaceLanguage ?? 'zh',
  })
  const notesTools = createNotesToolService({
    books: () => library.books(),
    findBook: findBookByKey,
    notes: notes.notes,
    reading,
    recordReaderReceipt: input => actions.recordReaderReceipt(input),
    recentActions: bookId => actions.recentActionSummary(bookId),
    notesEnabled: bookId => effectiveNotesEnabled(getSettings(), bookId),
    rebuildNotesContext: bookId => notes.rebuildNotesContext(bookId),
    workspaceLanguage: async () => (await library.currentSettings()).workspaceLanguage ?? 'zh',
  })

  const api = createApiFacade({
    library,
    reading,
    search: searchModule.search,
    notes,
    notesTools,
    readingTools,
    memory: memoryModule,
    role: roleModule,
    prompts: promptsModule.prompts,
    companion,
    actions,
    backup: backupModule.service,
    translation: translationModule.service,
    router,
    libraryMeta: () => library.libraryMeta(),
    state,
    dispose: () => library.dispose(),
  })

  attachReaderTools(api, {
    library: libraryModule.module,
    reading: readingModule.module,
    search: searchModule.module,
    notes: notesModule.module,
    memory: memoryModule.module,
    actions: actionsModule.module,
  }, library, actions)
  return {
    api,
    modules,
    router,
    mediaRoutes: modules.flatMap(module => module.mediaRoutes ?? []),
    dispose: async () => {
      await api.dispose()
    },
  }
}

export { normalizeReadingView } from '../shared/contracts/companion.ts'
export { noteFilePath } from './modules/notes/files/open.ts'

/** Convenience for tests and embedders that only need the old method surface. */
export function createReaderApi(options: CreateAppOptions): ReaderApi {
  return createApp(options).api
}
