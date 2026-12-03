import type { WorkspaceLanguage } from '../../../shared/contracts/library.ts'
import type { ReaderToolApi } from './facade.ts'
import type { ActionsPort, LibraryPort, MemoryPort, NotesPort, ReadingPort, SearchPort } from './ports.ts'

export function createReaderToolPorts(
  api: ReaderToolApi,
  language: () => Promise<WorkspaceLanguage>,
): {
  reading: ReadingPort
  search: SearchPort
  notes: NotesPort
  actions: ActionsPort
  library: LibraryPort
  memory: MemoryPort
} {
  return {
    reading: {
      open: payload => api.toolOpen(payload),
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
      open: payload => api.toolOpen(payload),
      note: payload => api.toolNote(payload),
      queue: input => api.pushReaderAction(input),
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
