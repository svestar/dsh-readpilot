import type { WorkspaceLanguage } from '../../../shared/contracts/library.ts'
import type { ReaderAction, ReaderActionInput } from '../../../shared/contracts/actions.ts'
import type { Book } from '../library/book.ts'
import type { ActionsPort, LibraryPort, MemoryPort, NotesPort, ReadingPort, SearchPort } from './ports.ts'

/** Assembly-only source adapter; tools never import this interface. */
export interface ReaderToolSources {
  toolBooks(): Promise<any>
  toolOpen(payload?: any): Promise<any>
  toolChapter(payload?: any): Promise<any>
  toolDigest(payload?: any): Promise<any>
  toolContext(payload?: any): Promise<any>
  toolRead(payload?: any): Promise<any>
  toolSearch(payload?: any): Promise<any>
  toolNote(payload?: any): Promise<any>
  toolNoteFiles(payload?: any): Promise<any>
  noteDraftCreate(payload?: any): Promise<any>
  memoryTool(payload?: any): Promise<any>
  libraryMeta(): Promise<{ tags: Record<string, string[]>; status: Record<string, string> }>
  setBookTags(payload: { bookId: string; tags: string[] }): Promise<{ bookId: string; tags: string[] }>
  setBookStatus(payload: { bookId: string; status: string | null }): Promise<{ bookId: string; status: string | null }>
  pushReaderAction(input: ReaderActionInput): Promise<ReaderAction>
  readerAction(payload?: any): Promise<{ action: ReaderAction }>
  recordReaderReceipt(input: any): Promise<unknown>
  books(): Promise<Book[]>
  workspaceLanguage(): Promise<WorkspaceLanguage>
}

export function createReaderToolPorts(
  api: ReaderToolSources,
): {
  reading: ReadingPort
  search: SearchPort
  notes: NotesPort
  actions: ActionsPort
  library: LibraryPort
  memory: MemoryPort
} {
  const language = () => api.workspaceLanguage()
  return {
    reading: {
      open: payload => api.toolOpen({ book: payload?.book }),
      digest: payload => api.toolDigest(payload),
      context: payload => api.toolContext(payload),
      read: payload => api.toolRead(payload),
    },
    search: {
      search: payload => api.toolSearch(payload),
    },
    notes: {
      note: payload => api.toolNote(payload),
      noteFiles: payload => api.toolNoteFiles(payload),
      createDraft: payload => api.noteDraftCreate(payload),
      language,
      queueRefresh: input => api.pushReaderAction(input),
      receipt: input => api.recordReaderReceipt(input),
    },
    actions: {
      open: payload => api.toolOpen({ book: payload?.book, fullToc: true }),
      chapter: payload => api.toolChapter(payload),
      note: payload => api.toolNote(payload),
      queue: input => api.pushReaderAction(input),
      action: payload => api.readerAction(payload),
      language,
    },
    library: {
      books: () => api.toolBooks(),
      meta: () => api.libraryMeta(),
      setTags: input => api.setBookTags(input),
      setStatus: input => api.setBookStatus(input),
      queue: input => api.pushReaderAction(input),
      receipt: input => api.recordReaderReceipt(input),
      language,
    },
    memory: {
      memory: payload => api.memoryTool(payload),
    },
  }
}
