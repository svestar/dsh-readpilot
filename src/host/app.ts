import type { MediaRoute, HostModule } from './types.ts'
import type { CompanionReadingRecord, CompanionSettings } from '../shared/contracts/companion.ts'
import { DEFAULT_COMPANION_SETTINGS, effectiveNotesEnabled, memoryContextEnabled } from '../shared/contracts/companion.ts'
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
import { createPromptsModule } from './modules/prompts/index.ts'
import { createCompanionModule } from './modules/companion/index.ts'
import { createActionsModule } from './modules/actions/index.ts'
import { createBackupModule } from './modules/backup/index.ts'
import { buildToolPromptLines, type ToolPromptLine } from './modules/tools/prompt-map.ts'
import { createReadingToolService } from './modules/reading/tool-service.ts'
import { createNotesToolService } from './modules/notes/tool-service.ts'
import { createLibraryTools } from './modules/library/tools.ts'
import { createReadingTools } from './modules/reading/tools.ts'
import { createSearchTools } from './modules/search/tools.ts'
import { createNotesTools } from './modules/notes/tools.ts'
import { createMemoryTools } from './modules/memory/tools.ts'
import { createActionTools } from './modules/actions/tools.ts'
import { createReaderApi as createApiFacade, type ReaderApi } from './api.ts'
import { loadProgress } from './modules/reading/progress-store.ts'
import { loadSessions } from './modules/companion/session-store.ts'
import { loadCompanionSettings, saveCompanionSettings } from './modules/companion/settings-store.ts'
import { loadLibraryIndex, reconcileBooks } from './modules/library/index-store.ts'
import { findBookByKey, scanLibrary } from './modules/library/book.ts'
import { createReaderToolPorts, type ReaderToolSources } from './modules/tools/ports-factory.ts'

const APP_VERSION = '0.7.0'

export interface CreateAppOptions {
  dataDir: string
  ctx?: any
  maxBookBytes?: number
}

export interface PluginApp {
  api: ReaderApi
  modules: HostModule[]
  router: Router
  mediaRoutes: MediaRoute[]
  dispose(): Promise<void>
}

export function createApp({ dataDir, ctx, maxBookBytes }: CreateAppOptions): PluginApp {
  const companionState: { settings: CompanionSettings } = { settings: { ...DEFAULT_COMPANION_SETTINGS } }
  const readings = new Map<string, CompanionReadingRecord>()
  const contexts = new Map<string, { text: string; updatedAt: number; language: WorkspaceLanguage }>()
  const getSettings = () => companionState.settings
  const setSettings = (value: CompanionSettings) => { companionState.settings = value }
  const loadSettings = () => loadCompanionSettings(dataDir)
  const saveSettings = async (value: CompanionSettings) => {
    companionState.settings = value
    await saveCompanionSettings(dataDir, value)
  }

  const archivedSessionIds = (): string[] => {
    const registry = ctx?.get('workspaceRegistry') as { archivedSessionIds?: unknown } | undefined
    const ids = registry?.archivedSessionIds
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : []
  }

  const notesRef: { current?: ReturnType<typeof createNotesModule> } = {}
  const companionRef: { current?: ReturnType<typeof createCompanionModule> } = {}
  const toolPromptLines: ToolPromptLine[] = []

  const libraryModule = createLibraryModule({
    dataDir,
    ctx,
    notes: async bookId => notesRef.current?.service.notes.list(bookId) ?? [],
    noteFiles: async book => {
      const store = await notesRef.current?.service.noteFiles()
      return store ? store.list(book) : []
    },
    progress: () => loadProgress(dataDir),
    sessions: () => loadSessions(dataDir),
    companion: () => loadCompanionSettings(dataDir),
    archivedSessionIds,
    toolPromptLines: () => toolPromptLines,
  })
  const library = libraryModule.service

  const readingModule = createReadingModule({
    dataDir,
    resolveBook: library.resolveBook,
    currentSettings: library.currentSettings,
    maxBookBytes,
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
    setSettings,
    loadSettings,
    saveSettings,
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
    setSettings,
    loadSettings,
    saveSettings,
    readings,
  })

  const roleModule = createRoleModule({
    dataDir,
    resolveBook: library.resolveBook,
    getSettings,
    setSettings,
    loadSettings,
    saveSettings,
    readings,
    workspaceLanguage: () => library.workspaceLanguage(),
  })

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
    getSettings,
    setSettings,
    loadSettings,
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
    resolveBook: library.resolveBook,
    libraryBooks: () => library.books(),
    ensureParsed: book => reading.ensureParsed(book),
    workspaceLanguage: () => library.workspaceLanguage(),
    local: {
      annotations: bookId => notes.notes.list(bookId), noteFiles: () => notes.noteFiles(), libraryMeta: () => library.libraryMeta(),
    },
  })
  const promptsModule = createPromptsModule({ dataDir, workspaceLanguage: () => library.workspaceLanguage() })
  const backupModule = createBackupModule({
    dataDir,
    appVersion: APP_VERSION,
    books: () => library.books(),
    targetBooks: async libraryDir => reconcileBooks(await scanLibrary(libraryDir), await loadLibraryIndex(dataDir)),
    currentSettings: library.currentSettings,
    configureLibrary: payload => library.configure(payload),
  })
  const mediaModule = createMediaModule()
  const translationModule = createTranslationModule({ dataDir, ctx })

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
    mediaModule,
  ]
  toolPromptLines.push(...buildToolPromptLines(modules.flatMap(module => module.tools)))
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

  const toolApi: ReaderToolSources = {
    toolBooks: () => api.toolBooks(),
    toolOpen: payload => api.toolOpen(payload), toolChapter: payload => api.chapter(payload),
    toolDigest: payload => api.toolDigest(payload),
    toolContext: payload => api.toolContext(payload),
    toolRead: payload => api.toolRead(payload),
    toolSearch: payload => api.toolSearch(payload),
    toolNote: payload => api.toolNote(payload),
    toolNoteFiles: payload => api.toolNoteFiles(payload),
    noteDraftCreate: payload => api.noteDraftCreate(payload),
    memoryTool: payload => api.memoryTool(payload),
    libraryMeta: () => api.libraryMeta(),
    setBookTags: payload => api.setBookTags(payload),
    setBookStatus: payload => api.setBookStatus(payload),
    pushReaderAction: input => api.pushReaderAction(input),
    readerAction: payload => actions.readerAction(payload),
    recordReaderReceipt: input => api.recordReaderReceipt(input),
    books: () => library.books(),
    workspaceLanguage: async () => (await library.currentSettings()).workspaceLanguage ?? 'zh',
  }
  const ports = createReaderToolPorts(toolApi)
  libraryModule.module.tools = createLibraryTools(ports.library)
  readingModule.module.tools = createReadingTools(ports.reading)
  searchModule.module.tools = createSearchTools(ports.search)
  notesModule.module.tools = createNotesTools(ports.notes)
  memoryModule.module.tools = createMemoryTools(ports.memory)
  actionsModule.module.tools = createActionTools(ports.actions)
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
