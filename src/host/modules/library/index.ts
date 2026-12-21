import type { HostModule, HostModuleOptions } from '../../types.ts'
import { createLibraryHandlers } from './handlers.ts'
import { createLibraryService, type LibraryService, type LibraryServiceDependencies } from './service.ts'

export interface LibraryModuleOptions extends HostModuleOptions {
  notes: LibraryServiceDependencies['notes']
  noteFiles: LibraryServiceDependencies['noteFiles']
  progress: LibraryServiceDependencies['progress']
  sessions: LibraryServiceDependencies['sessions']
  sessionsStrict?: LibraryServiceDependencies['sessionsStrict']
  companion: LibraryServiceDependencies['companion']
  archivedSessionIds: LibraryServiceDependencies['archivedSessionIds']
  bookHasExtraData?: LibraryServiceDependencies['bookHasExtraData']
  removeBookArtifacts?: LibraryServiceDependencies['removeBookArtifacts']
  pruneBookArtifacts?: LibraryServiceDependencies['pruneBookArtifacts']
}

export function createLibraryModule(options: LibraryModuleOptions): { module: HostModule; service: LibraryService } {
  const service = createLibraryService({
    dataDir: options.dataDir,
    ctx: options.ctx,
    notes: options.notes,
    noteFiles: options.noteFiles,
    progress: options.progress,
    sessions: options.sessions,
    sessionsStrict: options.sessionsStrict,
    companion: options.companion,
    archivedSessionIds: options.archivedSessionIds,
    bookHasExtraData: options.bookHasExtraData,
    removeBookArtifacts: options.removeBookArtifacts,
    pruneBookArtifacts: options.pruneBookArtifacts,
  })
  return {
    service,
    module: {
      id: 'library',
      handlers: createLibraryHandlers(service),
      tools: [],
      dispose: () => service.dispose(),
    },
  }
}
