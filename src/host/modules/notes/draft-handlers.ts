import type { CompanionSettings } from '../../../shared/contracts/companion.ts'
import type { WorkspaceLanguage } from '../../../shared/contracts/library.ts'
import type { NoteDraftRecord } from '../../../shared/contracts/notes.ts'
import type { Book } from '../library/book.ts'
import { resolveBookWithLanguage } from '../library/book.ts'
import { NoteDraftError } from './drafts.ts'
import type { NoteDraftStore } from './drafts.ts'
import { NoteFileError } from './files/index.ts'
import { ReaderError } from '../../lib/errors.ts'

export interface DraftHandlerDependencies {
  books(): Promise<Book[]>
  resolveBook(bookId: unknown): Promise<Book>
  updateSettings(mutate: (current: CompanionSettings) => CompanionSettings): Promise<CompanionSettings>
  workspaceLanguage(): Promise<WorkspaceLanguage>
  store(): Promise<NoteDraftStore>
  refreshNotes(bookId: string): Promise<number>
}

export function createDraftHandlers({
  books,
  resolveBook,
  updateSettings,
  workspaceLanguage,
  store,
  refreshNotes,
}: DraftHandlerDependencies) {
  async function noteDrafts(payload: any = {}): Promise<any> {
    const book = await resolveBook(payload.bookId)
    const drafts = await store()
    try {
      if (payload.action === 'list') return { drafts: await drafts.list(book) }
      if (payload.action === 'apply') {
        const content = await drafts.apply(book, String(payload.draftId ?? ''))
        try {
          await refreshNotes(book.id)
        } catch (error) {
          console.warn('dsh-readpilot: note refresh failed after draft apply', error)
        }
        return content
      }
      if (payload.action === 'reject') {
        return { rejected: await drafts.reject(book, String(payload.draftId ?? '')) }
      }
      throw new ReaderError('invalid-draft-action', `未知草稿操作：${String(payload.action)}`)
    } catch (error) {
      if (error instanceof NoteDraftError) throw new ReaderError(error.code, error.message)
      if (error instanceof NoteFileError) throw new ReaderError(error.code, error.message)
      throw error
    }
  }

  async function noteDraftCreate(payload: any = {}): Promise<{
    draft: NoteDraftRecord
    autoApplied?: boolean
    note?: { id: string; title: string }
    characters?: number
    error?: string
  }> {
    const list = await books()
    const found = await resolveBookWithLanguage(list, payload.book, workspaceLanguage)
    const settings = await updateSettings(current => current)
    const drafts = await store()
    try {
      const draft = await drafts.create(found, {
        action: payload.action,
        noteId: payload.id,
        title: payload.title,
        kind: payload.kind,
        body: payload.body,
        text: payload.text,
      })
      if (!settings.autoApplyNotes) return { draft }
      try {
        const content = await drafts.apply(found, draft.id)
        try {
          await refreshNotes(found.id)
        } catch (error) {
          console.warn('dsh-readpilot: note refresh failed after draft apply', error)
        }
        return {
          draft,
          autoApplied: true,
          note: { id: content.note.id, title: content.note.title },
          characters: content.body.length,
        }
      } catch (error) {
        console.warn('dsh-readpilot: note auto-apply failed', error)
        return {
          draft,
          autoApplied: false,
          error: error instanceof NoteDraftError || error instanceof NoteFileError
            ? error.code : 'draft-apply-failed',
        }
      }
    } catch (error) {
      if (error instanceof NoteDraftError) throw new ReaderError(error.code, error.message)
      if (error instanceof NoteFileError) throw new ReaderError(error.code, error.message)
      throw error
    }
  }

  return { noteDrafts, noteDraftCreate }
}
