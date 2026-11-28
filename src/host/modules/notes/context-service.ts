import type { BookNoteState, CompanionSettings } from '../../../shared/contracts/companion.ts'
import { effectiveNotesEnabled } from '../../../shared/contracts/companion.ts'
import type { Settings } from '../../../shared/contracts/library.ts'
import type { Book } from '../library/book.ts'
import { buildReadingNotes, type ReadingNote } from './context.ts'
import type { NoteFileStore } from './files/index.ts'
import type { NotesStore } from './store.ts'
import { ReaderError } from '../../lib/errors.ts'

export interface NotesContextDependencies {
  resolveBook(bookId: unknown): Promise<Book>
  notes: NotesStore
  store(): Promise<NoteFileStore>
  currentSettings(): Promise<Settings>
  getSettings(): CompanionSettings
  setSettings(value: CompanionSettings): void
  loadSettings(): Promise<CompanionSettings>
  saveSettings(value: CompanionSettings): Promise<void>
  readings: Map<string, { bookId: string }>
  cache: Map<string, { text: string; characters: number; updatedAt: number }>
}

export function createNotesContext({
  resolveBook,
  notes,
  store,
  currentSettings,
  getSettings,
  setSettings,
  loadSettings,
  saveSettings,
  readings,
  cache,
}: NotesContextDependencies) {
  async function rebuildNotesContext(bookId: string): Promise<number> {
    try {
      const book = await resolveBook(bookId)
      const files = await store()
      const noteFiles = await files.list(book)
      const readingNotes: ReadingNote[] = []
      for (const note of noteFiles) {
        try {
          const value = await files.read(book, note.id)
          readingNotes.push({ id: note.id, kind: note.kind, title: note.title, body: value.body, path: note.path })
        } catch {
          // A single unreadable note must not remove the rest of the context.
        }
      }
      const highlights = (await notes.list(book.id))
        .filter(note => note.kind === 'annotation' && note.note.trim())
        .map(note => ({ quote: note.quote, annotation: note.note }))
      const language = (await currentSettings()).workspaceLanguage ?? 'zh'
      const text = buildReadingNotes({ bookTitle: book.title, notes: readingNotes, highlights, language })
      cache.set(book.id, { text, characters: text.length, updatedAt: Date.now() })
      if (cache.size > 50) {
        const oldest = [...cache.entries()]
          .sort((left, right) => left[1].updatedAt - right[1].updatedAt)
        for (const [id] of oldest.slice(0, cache.size - 50)) cache.delete(id)
      }
      return text.length
    } catch {
      cache.set(bookId, { text: '', characters: 0, updatedAt: Date.now() })
      return 0
    }
  }

  async function setNoteContext({ bookId, enabled }: any = {}): Promise<{ bookId: string; enabled: boolean; characters: number }> {
    const book = await resolveBook(bookId)
    if (typeof enabled !== 'boolean') throw new ReaderError('invalid-context', 'enabled 必须是布尔值')
    setSettings(await loadSettings())
    setSettings({ ...getSettings(), notes: { ...getSettings().notes, [book.id]: enabled } })
    await saveSettings(getSettings())
    if (!enabled) cache.delete(book.id)
    const characters = enabled && effectiveNotesEnabled(getSettings(), book.id)
      ? await rebuildNotesContext(book.id)
      : 0
    return { bookId: book.id, enabled, characters }
  }

  async function setNoteContextState({ bookId, state }: any = {}): Promise<{ bookId: string; state: BookNoteState; effective: boolean; characters: number }> {
    const book = await resolveBook(bookId)
    if (state !== 'inherit' && state !== 'on' && state !== 'off') {
      throw new ReaderError('invalid-context', 'state 必须是 inherit、on 或 off')
    }
    setSettings(await loadSettings())
    const notes = { ...getSettings().notes }
    if (state === 'inherit') delete notes[book.id]
    else notes[book.id] = state === 'on'
    setSettings({ ...getSettings(), notes })
    await saveSettings(getSettings())
    const effective = effectiveNotesEnabled(getSettings(), book.id)
    if (!effective) cache.delete(book.id)
    const characters = effective ? await rebuildNotesContext(book.id) : 0
    return { bookId: book.id, state, effective, characters }
  }

  async function setNotesGlobal({ enabled }: any = {}): Promise<{ enabled: boolean }> {
    if (typeof enabled !== 'boolean') throw new ReaderError('invalid-context', 'enabled 必须是布尔值')
    setSettings(await loadSettings())
    setSettings({ ...getSettings(), notesGlobal: enabled })
    await saveSettings(getSettings())
    const books = [...new Set([...readings.values()].map(reading => reading.bookId))]
    await Promise.all(books.map(async bookId => {
      if (effectiveNotesEnabled(getSettings(), bookId)) await rebuildNotesContext(bookId)
      else cache.delete(bookId)
    }))
    return { enabled }
  }

  async function setAutoApplyNotes({ enabled }: any = {}): Promise<{ enabled: boolean }> {
    if (typeof enabled !== 'boolean') throw new ReaderError('invalid-context', 'enabled 必须是布尔值')
    setSettings(await loadSettings())
    setSettings({ ...getSettings(), autoApplyNotes: enabled })
    await saveSettings(getSettings())
    return { enabled }
  }

  function notesContextFor(sessionId: unknown): string {
    if (typeof sessionId !== 'string' || !sessionId) return ''
    const reading = readings.get(sessionId)
    if (!reading || !effectiveNotesEnabled(getSettings(), reading.bookId)) return ''
    return cache.get(reading.bookId)?.text ?? ''
  }

  return { rebuildNotesContext, setNoteContext, setNoteContextState, setNotesGlobal, setAutoApplyNotes, notesContextFor }
}
