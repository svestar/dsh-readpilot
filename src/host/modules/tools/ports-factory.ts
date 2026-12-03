import type { WorkspaceLanguage } from '../../../shared/contracts/library.ts'
import type { ReaderToolApi } from './facade.ts'
import type { ActionsPort, NotesPort, ReadingPort, SearchPort } from './ports.ts'

export function createReaderToolPorts(
  api: ReaderToolApi,
  language: () => Promise<WorkspaceLanguage>,
): { reading: ReadingPort; search: SearchPort; notes: NotesPort; actions: ActionsPort } {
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
  }
}
