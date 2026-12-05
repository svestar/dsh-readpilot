import type { SearchResult } from '../../../shared/contracts/search.ts'
import type { ReadResult } from '../../../shared/contracts/read-result.ts'
import type { WorkspaceLanguage } from '../../../shared/contracts/library.ts'
import type { ReaderAction, ReaderActionInput } from '../../../shared/contracts/actions.ts'

/** Narrow reading surface used by reader_* tools. */
export interface ReadingPort {
  open(payload?: any): Promise<any>
  digest(payload?: any): Promise<any>
  context(payload?: any): Promise<any>
  read(payload?: any): Promise<ReadResult>
}

/** Narrow retrieval surface used by reader_search. */
export interface SearchPort {
  search(payload?: any): Promise<SearchResult>
}

/** Narrow notes surface used by reader_note/reader_notes. */
export interface NotesPort {
  note(payload?: any): Promise<any>
  noteFiles(payload?: any): Promise<any>
  createDraft(payload?: any): Promise<any>
  language(): Promise<WorkspaceLanguage>
  queueRefresh(input: ReaderActionInput): Promise<ReaderAction>
  receipt(input: any): Promise<unknown>
}

/** Narrow navigation surface used by reader_goto/reader_open_panel/reader_mark. */
export interface ActionsPort {
  open(payload?: any): Promise<any>
  chapter(payload?: any): Promise<any>
  note(payload?: any): Promise<any>
  queue(input: ReaderActionInput): Promise<ReaderAction>
  action(payload?: any): Promise<{ action: ReaderAction }>
  language(): Promise<WorkspaceLanguage>
}

/** Narrow library surface used by reader_books/reader_tag/reader_status. */
export interface LibraryPort {
  books(): Promise<any>
  meta(): Promise<{ tags: Record<string, string[]>; status: Record<string, string> }>
  setTags(input: { bookId: string; tags: string[] }): Promise<{ bookId: string; tags: string[] }>
  setStatus(input: { bookId: string; status: string | null }): Promise<{ bookId: string; status: string | null }>
  queue(input: ReaderActionInput): Promise<ReaderAction>
  receipt(input: any): Promise<unknown>
  language(): Promise<WorkspaceLanguage>
}

/** Narrow memory surface used by reader_memory. */
export interface MemoryPort {
  memory(payload?: any): Promise<any>
}
