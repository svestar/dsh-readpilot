import type { CompanionSettings } from '../../../shared/contracts/companion.ts'
import type { RoleBookSource, RoleScope, RoleState } from '../../../shared/contracts/role.ts'
import type { WorkspaceLanguage } from '../../../shared/contracts/library.ts'
import type { Book } from '../library/book.ts'
import { ReaderError } from '../../lib/errors.ts'
import { CardStoreError } from '../../lib/card-store.ts'
import { buildRoleContext } from './context.ts'
import { defaultRoleText } from './defaults.ts'
import { resolveRole } from './resolve.ts'
import type { RoleStore } from './store.ts'

export interface RoleHandlerDeps {
  resolveBook(bookId: unknown): Promise<Book>
  store: RoleStore
  getSettings(): CompanionSettings
  setSettings(value: CompanionSettings): void
  loadSettings(): Promise<CompanionSettings>
  saveSettings(value: CompanionSettings): Promise<void>
  readings: Map<string, { bookId: string }>
  workspaceLanguage(): WorkspaceLanguage
  /** 会话是否属于书库工作区；未绑书的对话也能拿到全局角色。 */
  inLibraryWorkspace(sessionId: string): boolean
}

function roleScope(value: unknown): RoleScope {
  return value === 'global' ? 'global' : 'book'
}

function bookSourceOf(settings: CompanionSettings, bookId: string): RoleBookSource {
  return settings.roles.books[bookId] ?? 'inherit'
}

/** 边界提示本书优先，未单独设置时跟随全局。 */
function playPromptOf(settings: CompanionSettings, bookId: string): boolean {
  return settings.roles.playPrompts[bookId] ?? settings.roles.playPrompt
}

export function createRoleHandlers({
  resolveBook,
  store,
  getSettings,
  setSettings,
  loadSettings,
  saveSettings,
  readings,
  workspaceLanguage,
  inLibraryWorkspace,
}: RoleHandlerDeps) {
  let globalText = ''
  let bookTexts = new Map<string, string>()

  async function refresh(): Promise<void> {
    const [all, settings] = await Promise.all([store.readAll(), loadSettings()])
    setSettings(settings)
    globalText = all.global.text
    bookTexts = new Map(Object.entries(all.books).map(([bookId, card]) => [bookId, card.text]))
  }

  /** Freeze the inherited default into a per-book value on first open. */
  async function ensureBookPlayPrompt(bookId: string): Promise<void> {
    const settings = await loadSettings()
    setSettings(settings)
    if (settings.roles.playPrompts[bookId] !== undefined) return
    const playPrompts = { ...settings.roles.playPrompts, [bookId]: settings.roles.playPrompt }
    const next = { ...settings, roles: { ...settings.roles, playPrompts } }
    setSettings(next)
    await saveSettings(next)
  }

  async function roleStatus(book: Book): Promise<RoleState> {
    const settings = getSettings()
    const [global, card, globalHistory, bookHistory] = await Promise.all([
      store.read('global'),
      store.read('book', book.id),
      store.listHistory('global'),
      store.listHistory('book', book.id),
    ])
    const language = workspaceLanguage()
    const resolved = resolveRole({
      enabled: settings.roles.enabled,
      bookSource: bookSourceOf(settings, book.id),
      globalText: global.text,
      bookText: card.text,
      language,
    })
    return {
      enabled: settings.roles.enabled,
      bookSource: bookSourceOf(settings, book.id),
      playPrompt: playPromptOf(settings, book.id),
      globalPlayPrompt: settings.roles.playPrompt,
      bookId: book.id,
      globalText: global.text,
      bookText: card.text,
      defaultText: defaultRoleText(language),
      effectiveText: resolved.text,
      effectiveSource: resolved.source,
      globalHistory,
      bookHistory,
    }
  }

  async function setGlobalEnabled(enabled: unknown): Promise<{ enabled: boolean }> {
    if (typeof enabled !== 'boolean') throw new ReaderError('invalid-role', 'enabled 必须是布尔值')
    setSettings(await loadSettings())
    const next = { ...getSettings(), roles: { ...getSettings().roles, enabled } }
    setSettings(next)
    await saveSettings(next)
    return { enabled }
  }

  /** 全局边界提示：作为未绑书对话的注入值与本书初始值。 */
  async function setGlobalPlayPrompt(enabled: unknown): Promise<{ playPrompt: boolean }> {
    if (typeof enabled !== 'boolean') throw new ReaderError('invalid-role', 'enabled 必须是布尔值')
    setSettings(await loadSettings())
    const next = { ...getSettings(), roles: { ...getSettings().roles, playPrompt: enabled } }
    setSettings(next)
    await saveSettings(next)
    return { playPrompt: enabled }
  }

  async function role(payload: any = {}): Promise<any> {
    if (payload.action === 'setEnabled' && !payload.bookId) return setGlobalEnabled(payload.enabled)
    if (payload.action === 'setPlayPrompt' && !payload.bookId) return setGlobalPlayPrompt(payload.enabled)
    const book = await resolveBook(payload.bookId)
    await ensureBookPlayPrompt(book.id)
    try {
      if (payload.action === 'status' || payload.action === undefined) {
        await refresh()
        return roleStatus(book)
      }
      if (payload.action === 'setEnabled') {
        if (typeof payload.enabled !== 'boolean') throw new ReaderError('invalid-role', 'enabled 必须是布尔值')
        const next = { ...getSettings(), roles: { ...getSettings().roles, enabled: payload.enabled } }
        setSettings(next)
        await saveSettings(next)
        return roleStatus(book)
      }
      if (payload.action === 'setBookSource') {
        const source = payload.source
        if (source !== 'inherit' && source !== 'default' && source !== 'book') {
          throw new ReaderError('invalid-role', 'source 必须是 inherit、default 或 book')
        }
        const books = { ...getSettings().roles.books }
        if (source === 'inherit') delete books[book.id]
        else books[book.id] = source
        const next = { ...getSettings(), roles: { ...getSettings().roles, books } }
        setSettings(next)
        await saveSettings(next)
        return roleStatus(book)
      }
      if (payload.action === 'setPlayPrompt') {
        if (typeof payload.enabled !== 'boolean') throw new ReaderError('invalid-role', 'enabled 必须是布尔值')
        const playPrompts = { ...getSettings().roles.playPrompts }
        playPrompts[book.id] = payload.enabled
        const next = { ...getSettings(), roles: { ...getSettings().roles, playPrompts } }
        setSettings(next)
        await saveSettings(next)
        return roleStatus(book)
      }
      if (payload.action === 'write') {
        const scope = roleScope(payload.scope)
        await store.write(scope, typeof payload.text === 'string' ? payload.text : '', scope === 'book' ? book.id : undefined)
        await refresh()
        return roleStatus(book)
      }
      if (payload.action === 'clear') {
        const scope = roleScope(payload.scope)
        await store.clear(scope, scope === 'book' ? book.id : undefined)
        await refresh()
        return roleStatus(book)
      }
      if (payload.action === 'undo') {
        const scope = roleScope(payload.scope)
        await store.undo(scope, scope === 'book' ? book.id : undefined)
        await refresh()
        return roleStatus(book)
      }
      if (payload.action === 'historyRestore') {
        const scope = roleScope(payload.scope)
        await store.restoreHistory(scope, String(payload.id ?? ''), scope === 'book' ? book.id : undefined)
        await refresh()
        return roleStatus(book)
      }
      if (payload.action === 'historyRemove') {
        const scope = roleScope(payload.scope)
        await store.removeHistory(scope, String(payload.id ?? ''), scope === 'book' ? book.id : undefined)
        return roleStatus(book)
      }
      if (payload.action === 'historyClear') {
        const scope = roleScope(payload.scope)
        await store.clearHistory(scope, scope === 'book' ? book.id : undefined)
        return roleStatus(book)
      }
      throw new ReaderError('invalid-role-action', `未知角色操作：${String(payload.action)}`)
    } catch (error) {
      if (error instanceof CardStoreError) throw new ReaderError(error.code, error.message)
      throw error
    }
  }

  function roleContextFor(sessionId: unknown): string {
    if (typeof sessionId !== 'string') return ''
    const settings = getSettings()
    const language = workspaceLanguage()
    const bookId = readings.get(sessionId)?.bookId
    if (bookId) {
      const resolved = resolveRole({
        enabled: settings.roles.enabled,
        bookSource: bookSourceOf(settings, bookId),
        globalText,
        bookText: bookTexts.get(bookId) ?? '',
        language,
      })
      return buildRoleContext({ ...resolved, language, playPrompt: playPromptOf(settings, bookId) })
    }
    // 书库工作区里未绑定书的对话：按全局角色解析，未自定义时就是默认角色。
    if (!inLibraryWorkspace(sessionId)) return ''
    const resolved = resolveRole({
      enabled: settings.roles.enabled,
      bookSource: 'inherit',
      globalText,
      bookText: '',
      language,
    })
    return buildRoleContext({ ...resolved, language, playPrompt: settings.roles.playPrompt })
  }

  return { role, roleContextFor, refresh, ensureBookPlayPrompt, setGlobalEnabled, setGlobalPlayPrompt }
}
