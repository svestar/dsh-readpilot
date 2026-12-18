import { join } from 'node:path'
import type {
  BookMemoryState,
  CompanionMemorySettings,
  CompanionRoleSettings,
  CompanionSettings,
  MemoryMode,
} from '../../../shared/contracts/companion.ts'
import type { RoleBookSource } from '../../../shared/contracts/role.ts'
import { DEFAULT_COMPANION_SETTINGS } from '../../../shared/contracts/companion.ts'
import { readJson, writeJson } from '../../lib/fs-json.ts'
import { enqueueWrite } from '../../lib/write-queue.ts'

const BOOK_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/

function isMemoryMode(value: unknown): value is MemoryMode {
  return value === 'off' || value === 'on'
}

function isBookMemoryState(value: unknown): value is BookMemoryState {
  return value === 'inherit' || value === 'on' || value === 'off'
}

function booleanMapOf(raw: unknown): Record<string, boolean> {
  const values: Record<string, boolean> = {}
  if (!raw || typeof raw !== 'object') return values
  for (const [bookId, enabled] of Object.entries(raw as Record<string, unknown>)) {
    if (BOOK_ID_PATTERN.test(bookId) && typeof enabled === 'boolean') values[bookId] = enabled
  }
  return values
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

function roleBookSourcesOf(raw: unknown): Record<string, RoleBookSource> {
  const books: Record<string, RoleBookSource> = {}
  if (!raw || typeof raw !== 'object') return books
  for (const [bookId, source] of Object.entries(raw as Record<string, unknown>)) {
    if (!BOOK_ID_PATTERN.test(bookId)) continue
    // 旧版本存布尔：true 表示使用本书角色，false 表示跟随全局。
    if (source === true) books[bookId] = 'book'
    else if (source === 'book' || source === 'default') books[bookId] = source
  }
  return books
}

function rolesOf(raw: unknown): CompanionRoleSettings {
  if (!raw || typeof raw !== 'object') return { enabled: true, books: {}, playPrompt: true, playPrompts: {} }
  const record = raw as Record<string, unknown>
  return {
    enabled: record.enabled !== false,
    books: roleBookSourcesOf(record.books),
    playPrompt: record.playPrompt !== false,
    playPrompts: booleanMapOf(record.playPrompts),
  }
}

/**
 * 串行化 companion.json 的读改写，避免并发修改不同字段时互相覆盖。
 * 返回更新后的设置；mutate 抛错或返回原对象时不落盘。
 */
export function updateCompanionSettings(
  dataDir: string,
  mutate: (current: CompanionSettings) => CompanionSettings,
): Promise<CompanionSettings> {
  return enqueueWrite(companionSettingsPath(dataDir), async () => {
    const current = await loadCompanionSettings(dataDir)
    const next = mutate(current)
    if (next !== current) await saveCompanionSettings(dataDir, next)
    return next
  })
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
    notes: booleanMapOf(record.notes),
    notesGlobal: record.notesGlobal === true,
    memory: memoryOf(record.memory),
    roles: rolesOf(record.roles),
    autoApplyNotes: record.autoApplyNotes === true,
  }
}

export async function saveCompanionSettings(dataDir: string, value: CompanionSettings): Promise<void> {
  await writeJson(companionSettingsPath(dataDir), value)
}
