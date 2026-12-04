import type { CompanionSettings } from '../../../shared/contracts/companion.ts'
import {
  memoryBookEnabled,
  memoryContextEnabled,
  memoryReaderEnabled,
} from '../../../shared/contracts/companion.ts'
import type { Settings } from '../../../shared/contracts/library.ts'
import type { Book } from '../library/book.ts'
import { bookLookupError } from '../library/book.ts'
import { buildReadingMemory } from './context.ts'
import { MemoryStoreError } from './store.ts'
import type { MemoryStore } from './store.ts'
import { ReaderError } from '../../lib/errors.ts'

export interface MemoryHandlerDeps {
  resolveBook(bookId: unknown): Promise<Book>
  books(): Promise<Book[]>
  findBook(books: Book[], key: unknown): Book | undefined
  store: MemoryStore
  librarySettings(): Promise<Settings>
  getSettings(): CompanionSettings
  setSettings(value: CompanionSettings): void
  loadSettings(): Promise<CompanionSettings>
  saveSettings(value: CompanionSettings): Promise<void>
  readings: Map<string, { bookId: string }>
  cache: Map<string, { text: string; characters: number; updatedAt: number }>
}

function memoryScope(value: unknown): 'book' | 'reader' {
  return value === 'reader' ? 'reader' : 'book'
}

/** Cross-book cards follow the global switch; the book card follows the per-book state. */
function scopeActive(settings: CompanionSettings, bookId: string, scope: 'book' | 'reader'): boolean {
  if (scope === 'book') return memoryBookEnabled(settings, bookId)
  return memoryReaderEnabled(settings)
}

export function createMemoryHandlers({
  resolveBook,
  books,
  findBook,
  store,
  librarySettings,
  getSettings,
  setSettings,
  loadSettings,
  saveSettings,
  readings,
  cache,
}: MemoryHandlerDeps) {
  async function rebuildMemory(bookId: string): Promise<number> {
    try {
      const current = getSettings()
      if (!memoryContextEnabled(current, bookId)) {
        cache.delete(bookId)
        return 0
      }
      const [book, settings] = await Promise.all([resolveBook(bookId), librarySettings()])
      const [reader, card] = await Promise.all([store.readReader(), store.readBook(bookId)])
      const text = buildReadingMemory({
        bookTitle: book.title,
        reader: memoryReaderEnabled(current) ? reader.text : '',
        book: memoryBookEnabled(current, bookId) ? card.text : '',
        language: settings.workspaceLanguage ?? 'zh',
      })
      cache.set(bookId, { text, characters: text.length, updatedAt: Date.now() })
      return text.length
    } catch {
      cache.delete(bookId)
      return 0
    }
  }

  async function rebuildAllMemory(): Promise<void> {
    const bookIds = new Set<string>()
    for (const reading of readings.values()) bookIds.add(reading.bookId)
    await Promise.all([...bookIds].map(bookId => rebuildMemory(bookId)))
  }

  async function memoryStatus(book: Book): Promise<any> {
    const settings = getSettings()
    const bookActive = memoryBookEnabled(settings, book.id)
    const readerActive = memoryReaderEnabled(settings)
    const [bookCard, readerCard, bookHistory, readerHistory] = await Promise.all([
      store.readBook(book.id),
      store.readReader(),
      store.listHistory(book.id),
      store.listHistory(null),
    ])
    return {
      mode: settings.memory.mode,
      book: settings.memory.books[book.id] ?? 'inherit',
      effective: bookActive ? 'on' : 'off',
      bookActive,
      readerActive,
      active: bookActive || readerActive,
      bookText: bookCard.text,
      readerText: readerCard.text,
      bookHistory,
      readerHistory,
    }
  }

  async function setGlobalMode(mode: unknown): Promise<{ mode: 'on' | 'off' }> {
    if (mode !== 'off' && mode !== 'on') {
      throw new ReaderError('invalid-memory', '记忆模式必须是 off 或 on')
    }
    const nextMode: 'on' | 'off' = mode === 'on' ? 'on' : 'off'
    setSettings(await loadSettings())
    const next = { ...getSettings(), memory: { ...getSettings().memory, mode: nextMode } }
    setSettings(next)
    await saveSettings(next)
    await rebuildAllMemory()
    return { mode: nextMode }
  }

  async function memory(payload: any = {}): Promise<any> {
    if (payload.action === 'setMode' && !payload.bookId) return setGlobalMode(payload.mode)
    const book = await resolveBook(payload.bookId)
    setSettings(await loadSettings())
    const settings = () => getSettings()
    try {
      if (payload.action === 'setMode') {
        const mode = payload.mode
        if (mode !== 'off' && mode !== 'on') {
          throw new ReaderError('invalid-memory', '记忆模式必须是 off 或 on')
        }
        const next = { ...settings(), memory: { ...settings().memory, mode } }
        setSettings(next)
        await saveSettings(next)
        await rebuildAllMemory()
        return memoryStatus(book)
      }
      if (payload.action === 'setBook') {
        const state = payload.state
        if (state !== 'inherit' && state !== 'on' && state !== 'off') {
          throw new ReaderError('invalid-memory', '单书状态必须是 inherit、on 或 off')
        }
        const booksById = { ...settings().memory.books }
        if (state === 'inherit') delete booksById[book.id]
        else booksById[book.id] = state
        const next = { ...settings(), memory: { ...settings().memory, books: booksById } }
        setSettings(next)
        await saveSettings(next)
        await rebuildMemory(book.id)
        return memoryStatus(book)
      }
      if (payload.action === 'write') {
        const text = typeof payload.text === 'string' ? payload.text : ''
        const scope = memoryScope(payload.scope)
        if (!scopeActive(settings(), book.id, scope)) throw new ReaderError('memory-off', '记忆已关闭')
        if (scope === 'reader') {
          await store.writeReader(text)
          await rebuildAllMemory()
        } else {
          await store.writeBook(book.id, text)
          await rebuildMemory(book.id)
        }
        return memoryStatus(book)
      }
      if (payload.action === 'undo') {
        const scope = memoryScope(payload.scope)
        if (scope === 'reader') {
          await store.undo(null)
          await rebuildAllMemory()
        } else {
          await store.undo(book.id)
          await rebuildMemory(book.id)
        }
        return memoryStatus(book)
      }
      if (payload.action === 'clear') {
        const scope = memoryScope(payload.scope)
        if (scope === 'reader') {
          await store.clearReader()
          await rebuildAllMemory()
        } else {
          await store.clearBook(book.id)
          await rebuildMemory(book.id)
        }
        return memoryStatus(book)
      }
      if (payload.action === 'historyRestore' || payload.action === 'historyRemove' || payload.action === 'historyClear') {
        const scope = memoryScope(payload.scope)
        const cardId = scope === 'reader' ? null : book.id
        if (payload.action === 'historyRestore') {
          if (!scopeActive(settings(), book.id, scope)) throw new ReaderError('memory-off', '记忆已关闭')
          await store.restoreHistory(cardId, String(payload.id ?? ''))
        } else if (payload.action === 'historyRemove') {
          await store.removeHistory(cardId, String(payload.id ?? ''))
        } else {
          await store.clearHistory(cardId)
        }
        if (scope === 'book') await rebuildMemory(book.id)
        else await rebuildAllMemory()
        return memoryStatus(book)
      }
      if (payload.action === 'status' || payload.action === undefined) return memoryStatus(book)
      throw new ReaderError('invalid-memory-action', `未知记忆操作：${String(payload.action)}`)
    } catch (error) {
      if (error instanceof MemoryStoreError) throw new ReaderError(error.code, error.message)
      throw error
    }
  }

  async function memoryTool(payload: any = {}): Promise<any> {
    const list = await books()
    const found = findBook(list, payload.book)
    if (!found) {
      const language = (await librarySettings()).workspaceLanguage ?? 'zh'
      throw bookLookupError(language, payload.book, list)
    }
    setSettings(await loadSettings())
    const bookActive = memoryBookEnabled(getSettings(), found.id)
    const readerActive = memoryReaderEnabled(getSettings())
    const effective = bookActive ? 'on' : 'off'
    const scope = memoryScope(payload.scope)
    try {
      if (payload.action === 'read') {
        const [reader, card] = await Promise.all([store.readReader(), store.readBook(found.id)])
        return {
          bookId: found.id,
          bookTitle: found.title,
          effective,
          bookActive,
          readerActive,
          active: bookActive || readerActive,
          bookCard: card.text,
          readerCard: reader.text,
        }
      }
      if (payload.action === 'forget') {
        if (!scopeActive(getSettings(), found.id, scope)) throw new ReaderError('memory-off', '记忆已关闭')
        if (scope === 'reader') {
          await store.clearReader()
          await rebuildAllMemory()
        } else {
          await store.clearBook(found.id)
          await rebuildMemory(found.id)
        }
        return { forgotten: true, scope }
      }
      if (payload.action === 'update') {
        if (!scopeActive(getSettings(), found.id, scope)) throw new ReaderError('memory-off', '记忆已关闭')
        const text = typeof payload.text === 'string' ? payload.text.trim() : ''
        if (!text) throw new ReaderError('invalid-memory', '记忆内容不能为空')
        const mode = payload.mode === 'replace' ? 'replace' : 'append'
        const current = scope === 'reader'
          ? (await store.readReader()).text
          : (await store.readBook(found.id)).text
        const preview = mode === 'append' && current.trim() ? `${current.trim()}\n\n${text}` : text
        if (scope === 'reader') {
          await store.writeReader(preview)
          await rebuildAllMemory()
        } else {
          await store.writeBook(found.id, preview)
          await rebuildMemory(found.id)
        }
        return { saved: true, scope, characters: preview.length }
      }
      throw new ReaderError('invalid-memory-action', `未知记忆操作：${String(payload.action)}`)
    } catch (error) {
      if (error instanceof MemoryStoreError) throw new ReaderError(error.code, error.message)
      throw error
    }
  }

  function memoryContextFor(sessionId: unknown): string {
    if (typeof sessionId !== 'string' || !sessionId) return ''
    const reading = readings.get(sessionId)
    if (!reading) return ''
    if (!memoryContextEnabled(getSettings(), reading.bookId)) return ''
    return cache.get(reading.bookId)?.text ?? ''
  }

  return { rebuildMemory, rebuildAllMemory, memoryStatus, memory, memoryTool, memoryContextFor, setGlobalMode }
}
