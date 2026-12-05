import type { CompanionSettings } from '../../../shared/contracts/companion.ts'
import { effectiveNotesEnabled } from '../../../shared/contracts/companion.ts'
import type { LibraryMeta, Settings } from '../../../shared/contracts/library.ts'
import type { OpenResult } from '../../../shared/contracts/reading.ts'
import type { Book } from '../library/book.ts'
import type { Chapter } from '../reading/formats.ts'
import { createNoteDraftStore } from './drafts.ts'
import { createDraftHandlers } from './draft-handlers.ts'
import { createNotesContext } from './context-service.ts'
import { createNotesExport } from './export-service.ts'
import { createFavoriteHandler } from './favorite.ts'
import { createNoteFileHandlers } from './note-file-handlers.ts'
import { createNotesHandlers } from './notes-handlers.ts'
import { createNotesStore } from './store.ts'

export interface NotesServiceOptions {
  dataDir: string
  ctx?: any
  sessionBook?(sessionId: string): Promise<{ bookId: string; title: string } | null>
  resolveBook(bookId: unknown): Promise<Book>
  books(): Promise<Book[]>
  currentSettings(): Promise<Settings>
  openBook(bookId: string): Promise<OpenResult>
  ensureParsed(book: Book): Promise<{ chapters: Chapter[] }>
  libraryMeta(): Promise<LibraryMeta>
  getSettings(): CompanionSettings
  setSettings(value: CompanionSettings): void
  loadSettings(): Promise<CompanionSettings>
  saveSettings(value: CompanionSettings): Promise<void>
  readings: Map<string, { bookId: string }>
}

export function createNotesService(options: NotesServiceOptions) {
  const notes = createNotesStore(options.dataDir)
  const cache = new Map<string, { text: string; characters: number; updatedAt: number }>()
  const refreshNotes = async (bookId: string): Promise<void> => {
    if (effectiveNotesEnabled(options.getSettings(), bookId)) await rebuildNotesContext(bookId)
  }

  const noteFiles = createNoteFileHandlers({
    settings: options.currentSettings,
    books: options.books,
    resolveBook: options.resolveBook,
    refreshNotes,
  })

  const context = createNotesContext({
    resolveBook: options.resolveBook,
    notes,
    store: noteFiles.store,
    currentSettings: options.currentSettings,
    getSettings: options.getSettings,
    setSettings: options.setSettings,
    loadSettings: options.loadSettings,
    saveSettings: options.saveSettings,
    readings: options.readings,
    cache,
  })

  const { rebuildNotesContext } = context

  const favorites = createFavoriteHandler({
    ctx: options.ctx,
    sessionBook: options.sessionBook ?? (async () => null),
    resolveBook: options.resolveBook,
    store: noteFiles.store,
    refreshNotes,
  })

  const { handleNotes } = createNotesHandlers({
    resolveBook: options.resolveBook,
    notes,
    refresh: async bookId => (effectiveNotesEnabled(options.getSettings(), bookId) ? rebuildNotesContext(bookId) : 0),
  })

  const { noteDrafts, noteDraftCreate } = createDraftHandlers({
    books: options.books,
    resolveBook: options.resolveBook,
    loadSettings: options.loadSettings,
    workspaceLanguage: async () => (await options.currentSettings()).workspaceLanguage ?? 'zh',
    store: async () => createNoteDraftStore(options.dataDir, await noteFiles.store()),
    refreshNotes: async bookId => (effectiveNotesEnabled(options.getSettings(), bookId) ? rebuildNotesContext(bookId) : 0),
  })

  const exporter = createNotesExport({
    resolveBook: options.resolveBook,
    openBook: options.openBook,
    ensureParsed: options.ensureParsed,
    store: noteFiles.store,
    notes,
    libraryMeta: options.libraryMeta,
    currentSettings: options.currentSettings,
  })

  return {
    notes,
    noteFiles: noteFiles.store,
    handleNotes,
    handleNoteFiles: noteFiles.handleNoteFiles,
    toolNoteFiles: noteFiles.toolNoteFiles,
    favoriteConversation: favorites.favoriteConversation,
    noteDrafts,
    noteDraftCreate,
    rebuildNotesContext,
    setNoteContext: context.setNoteContext,
    setNoteContextState: context.setNoteContextState,
    setAutoApplyNotes: context.setAutoApplyNotes,
    notesContextFor: context.notesContextFor,
    exportNotes: exporter.exportNotes,
    exportNotesArchive: exporter.exportNotesArchive,
    setNotesGlobal: context.setNotesGlobal,
    openNoteFile: exporter.openNoteFile,
  }
}
