import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { CompanionSettings } from '../../../shared/contracts/companion.ts'
import { loadCompanionSettings } from '../companion/settings-store.ts'
import { createMemoryStore } from '../memory/store.ts'
import { createRoleStore } from '../role/store.ts'

const BOOK_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/
/** 卡片快照目录：`<kind>/.history/<bookId>/*.md`，由 card-store 的撤销快照写入。 */
const CARD_HISTORY_KINDS = ['memory', 'roles'] as const

/**
 * 按 bookId 存储、又不会随书库索引迁移的用户数据：记忆卡、角色卡、卡片历史、笔记草稿与本书伴读设置。
 * 删除重复书籍前必须连同这些数据一起判定，否则记录按旧 id 残留，将来同路径复用 id 时会挂到新书上。
 */
export function createBookDataProbe(dataDir: string): (bookId: string) => Promise<boolean> {
  const memory = createMemoryStore(dataDir)
  const roles = createRoleStore(dataDir)

  /** 读取失败按“有数据”处理：宁可拒绝删除，也不留下无法挂靠的用户数据。 */
  async function readSafely(read: () => Promise<boolean>): Promise<boolean> {
    try {
      return await read()
    } catch {
      return true
    }
  }

  function hasDrafts(bookId: string): Promise<boolean> {
    return readdir(join(dataDir, 'drafts', bookId)).then(
      entries => entries.some(entry => entry.endsWith('.json')),
      (error: NodeJS.ErrnoException) => error?.code !== 'ENOENT',
    )
  }

  /** 卡片当前内容可能已被清空，历史快照仍在；目录存在且非空即视为有数据，读取失败按有数据。 */
  function hasCardHistory(kind: string, bookId: string): Promise<boolean> {
    return readdir(join(dataDir, kind, '.history', bookId)).then(
      entries => entries.length > 0,
      (error: NodeJS.ErrnoException) => error?.code !== 'ENOENT',
    )
  }

  function hasCompanionSetting(settings: CompanionSettings, bookId: string): boolean {
    return settings.notes[bookId] !== undefined
      || settings.memory.books[bookId] !== undefined
      || settings.memory.bookReaders?.[bookId] !== undefined
      || settings.roles.books[bookId] !== undefined
      || settings.roles.playPrompts[bookId] !== undefined
  }

  return async bookId => {
    if (!BOOK_ID_PATTERN.test(bookId)) return false
    const [hasCard, hasRoleCard, hasDraft, hasSetting, ...hasHistory] = await Promise.all([
      readSafely(async () => (await memory.readBook(bookId)).text.trim().length > 0),
      readSafely(async () => (await roles.read('book', bookId)).text.trim().length > 0),
      hasDrafts(bookId),
      // 损坏的 companion.json 不能降级成默认设置：否则本书的伴读设置会被当成“无数据”。
      readSafely(async () => hasCompanionSetting(await loadCompanionSettings(dataDir, { strict: true }), bookId)),
      ...CARD_HISTORY_KINDS.map(kind => hasCardHistory(kind, bookId)),
    ])
    return hasCard || hasRoleCard || hasDraft || hasSetting || hasHistory.some(Boolean)
  }
}
