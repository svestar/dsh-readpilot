import type { CompanionSettings } from '../../../shared/contracts/companion.ts'
import { memoryBookEnabled, memoryReaderEnabledForBook } from '../../../shared/contracts/companion.ts'
import { ReaderError } from '../../lib/errors.ts'

/** 本书覆盖的三种写入：本书记忆、全局记忆、整体跟随；返回写入后的设置。 */
export function applyBookOverride(settings: CompanionSettings, bookId: string, payload: any): CompanionSettings {
  if (payload.action === 'setBook') {
    const state = payload.state
    if (state !== 'inherit' && state !== 'on' && state !== 'off') {
      throw new ReaderError('invalid-memory', '单书状态必须是 inherit、on 或 off')
    }
    const booksById = { ...settings.memory.books }
    if (state === 'inherit') delete booksById[bookId]
    else booksById[bookId] = state
    return { ...settings, memory: { ...settings.memory, books: booksById } }
  }
  if (payload.action === 'setBookReader') {
    const state = payload.state
    if (state !== 'inherit' && state !== 'on' && state !== 'off') {
      throw new ReaderError('invalid-memory', '单书全局记忆状态必须是 inherit、on 或 off')
    }
    const readersById = { ...(settings.memory.bookReaders ?? {}) }
    if (state === 'inherit') delete readersById[bookId]
    else readersById[bookId] = state
    return { ...settings, memory: { ...settings.memory, bookReaders: readersById } }
  }
  if (typeof payload.follow !== 'boolean') {
    throw new ReaderError('invalid-memory', 'follow 必须是布尔值')
  }
  const readersById = { ...(settings.memory.bookReaders ?? {}) }
  const booksById = { ...settings.memory.books }
  if (payload.follow) {
    // 跟随全局：清掉两处本书覆盖，之后改全局会自动带着这一本走。
    delete readersById[bookId]
    delete booksById[bookId]
  } else {
    // 自定义：把当前生效值写成显式覆盖，切过去不改变正在用的组合。
    readersById[bookId] = memoryReaderEnabledForBook(settings, bookId) ? 'on' : 'off'
    booksById[bookId] = memoryBookEnabled(settings, bookId) ? 'on' : 'off'
  }
  return { ...settings, memory: { ...settings.memory, bookReaders: readersById, books: booksById } }
}
