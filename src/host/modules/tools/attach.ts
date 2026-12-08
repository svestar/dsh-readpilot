import type { ReaderApi } from '../../api.ts'
import type { HostModule } from '../../types.ts'
import type { LibraryService } from '../library/service.ts'
import type { createActionsService } from '../actions/service.ts'
import { createReaderToolPorts, type ReaderToolSources } from './ports-factory.ts'
import { createLibraryTools } from '../library/tools.ts'
import { createReadingTools } from '../reading/tools.ts'
import { createSearchTools } from '../search/tools.ts'
import { createNotesTools } from '../notes/tools.ts'
import { createMemoryTools } from '../memory/tools.ts'
import { createActionTools } from '../actions/tools.ts'

export interface ToolModuleSlots {
  library: HostModule
  reading: HostModule
  search: HostModule
  notes: HostModule
  memory: HostModule
  actions: HostModule
}

/** Build the narrow tool ports from the public API and attach every tool set. */
export function attachReaderTools(
  api: ReaderApi,
  slots: ToolModuleSlots,
  library: LibraryService,
  actions: ReturnType<typeof createActionsService>,
): void {
  const workspaceLanguage = async () => (await library.currentSettings()).workspaceLanguage ?? 'zh'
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
    workspaceLanguage,
  }
  const ports = createReaderToolPorts(toolApi)
  slots.library.tools = createLibraryTools(ports.library)
  slots.reading.tools = createReadingTools(ports.reading)
  slots.search.tools = createSearchTools(ports.search)
  slots.notes.tools = createNotesTools(ports.notes)
  slots.memory.tools = createMemoryTools(ports.memory)
  slots.actions.tools = createActionTools(ports.actions)
}