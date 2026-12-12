import { join } from 'node:path'
import type {
  BookMemoryState,
  CompanionMemorySettings,
  CompanionRoleSettings,
  CompanionSettings,
  MemoryMode,
} from '../../../shared/contracts/companion.ts'
import { DEFAULT_COMPANION_SETTINGS } from '../../../shared/contracts/companion.ts'
import { readJson, writeJson } from '../../lib/fs-json.ts'

const BOOK_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/

function isMemoryMode(value: unknown): value is MemoryMode {
  return value === 'off' || value === 'on'
}

function isBookMemoryState(value: unknown): value is BookMemoryState {
  return value === 'inherit' || value === 'on' || value === 'off'
}

function notesOf(raw: unknown): Record<string, boolean> {
  const notes: Record<string, boolean> = {}
  if (!raw || typeof raw !== 'object') return notes
  for (const [bookId, enabled] of Object.entries(raw as Record<string, unknown>)) {
    if (BOOK_ID_PATTERN.test(bookId) && typeof enabled === 'boolean') notes[bookId] = enabled
  }
  return notes
}

function bookStatesOf(raw: unknown): Record<string, BookMemoryState> {
  const states: Record<string, BookMemoryState> = {}
  if (!raw || typeof raw !== 'object') return states
  for (const [bookId, state] of Object.entries(raw as Record<string, unknown>)) {
    if (BOOK_ID_PATTERN.test(bookId) && isBookMemoryState(state)) states[bookId] = state
  }
  return states
}

function memoryOf(raw: unknown): CompanionMemorySettings {
  if (!raw || typeof raw !== 'object') return { mode: 'off', books: {} }
  const record = raw as Record<string, unknown>
  const bookReaders = bookStatesOf(record.bookReaders)
  const memory: CompanionMemorySettings = {
    // `ask` was the old default; memory is opt-in, so the legacy value maps to off.
    mode: isMemoryMode(record.mode) ? record.mode : 'off',
    books: bookStatesOf(record.books),
  }
  if (Object.keys(bookReaders).length > 0) memory.bookReaders = bookReaders
  return memory
}

function rolesOf(raw: unknown): CompanionRoleSettings {
  if (!raw || typeof raw !== 'object') return { enabled: true, books: {} }
  const record = raw as Record<string, unknown>
  const books: Record<string, boolean> = {}
  if (record.books && typeof record.books === 'object') {
    for (const [bookId, enabled] of Object.entries(record.books as Record<string, unknown>)) {
      if (BOOK_ID_PATTERN.test(bookId) && typeof enabled === 'boolean') books[bookId] = enabled
    }
  }
  return { enabled: record.enabled !== false, books }
}

export function companionSettingsPath(dataDir: string): string {
  return join(dataDir, 'companion.json')
}

export async function loadCompanionSettings(dataDir: string): Promise<CompanionSettings> {
  let value: unknown
  try {
    value = await readJson<unknown>(companionSettingsPath(dataDir), {})
  } catch {
    // 损坏的配置文件按默认值处理，避免阅读器因单个文件无法解析而不可用。
    return { ...DEFAULT_COMPANION_SETTINGS }
  }
  const record = value && typeof value === 'object' ? value as Record<string, unknown> : {}
  return {
    notes: notesOf(record.notes),
    notesGlobal: record.notesGlobal === true,
    memory: memoryOf(record.memory),
    roles: rolesOf(record.roles),
    autoApplyNotes: record.autoApplyNotes === true,
  }
}

export async function saveCompanionSettings(dataDir: string, value: CompanionSettings): Promise<void> {
  await writeJson(companionSettingsPath(dataDir), value)
}
