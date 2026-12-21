import { readFile } from 'node:fs/promises'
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
import { DataCorruptionError, writeJson } from '../../lib/fs-json.ts'
import { enqueueWrite } from '../../lib/write-queue.ts'

const BOOK_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/

function isMemoryMode(value: unknown): value is MemoryMode {
  return value === 'off' || value === 'on'
}

/** 归一化全局记忆模式；旧版 `ask` 迁移为 `off`，其余非法值返回 undefined。 */
export function memoryModeOf(value: unknown): MemoryMode | undefined {
  if (isMemoryMode(value)) return value
  // `ask` was the old default; memory is opt-in, so the legacy value maps to off.
  return value === 'ask' ? 'off' : undefined
}

/** 归一化本书角色来源；旧版布尔 true 迁移为 `book`，false 等价于跟随全局。 */
export function roleBookSourceOf(value: unknown): RoleBookSource | undefined {
  if (value === true) return 'book'
  return value === 'book' || value === 'default' ? value : undefined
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
    mode: memoryModeOf(record.mode) ?? 'off',
    books: bookStatesOf(record.books),
  }
  if (Object.keys(bookReaders).length > 0) memory.bookReaders = bookReaders
  return memory
}

function roleBookSourcesOf(raw: unknown): Record<string, RoleBookSource> {
  const books: Record<string, RoleBookSource> = {}
  if (!raw || typeof raw !== 'object') return books
  for (const [bookId, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!BOOK_ID_PATTERN.test(bookId)) continue
    const source = roleBookSourceOf(value)
    if (source) books[bookId] = source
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
export interface CompanionSettingsReadOptions {
  /** 测试注入点；生产调用使用 fs.readFile。 */
  readText?(path: string): Promise<string>
  /** 数据探测用：内容损坏时抛 DataCorruptionError，而不是当成默认设置，避免授权破坏性删除。 */
  strict?: boolean
}

export function updateCompanionSettings(
  dataDir: string,
  mutate: (current: CompanionSettings) => CompanionSettings,
  options: CompanionSettingsReadOptions = {},
): Promise<CompanionSettings> {
  return enqueueWrite(companionSettingsPath(dataDir), async () => {
    const current = await loadCompanionSettings(dataDir, options)
    const next = mutate(current)
    if (next !== current) await saveCompanionSettings(dataDir, next)
    return next
  })
}

export function companionSettingsPath(dataDir: string): string {
  return join(dataDir, 'companion.json')
}

export function defaultCompanionSettings(): CompanionSettings {
  return structuredClone(DEFAULT_COMPANION_SETTINGS)
}

export async function loadCompanionSettings(
  dataDir: string,
  options: CompanionSettingsReadOptions = {},
): Promise<CompanionSettings> {
  const readText = options.readText ?? (path => readFile(path, 'utf8'))
  let text: string
  try {
    text = await readText(companionSettingsPath(dataDir))
  } catch (error) {
    if ((error as NodeJS.ErrnoException | null)?.code === 'ENOENT') {
      return defaultCompanionSettings()
    }
    throw error
  }
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch (cause) {
    // 数据探测按损坏处理；其余路径仍按默认值降级，避免阅读器因单个文件无法解析而不可用。
    if (options.strict) throw new DataCorruptionError(companionSettingsPath(dataDir), cause)
    return defaultCompanionSettings()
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
