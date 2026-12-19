import { React, h } from '../../runtime.ts'
import type { CallRpc, TextFn } from '../../lib/types.ts'

interface ConversationFavoriteProps {
  t: TextFn
  call: CallRpc
  sessionId: string
  messageId: string
}

type FavoriteStatus = 'idle' | 'saving' | 'saved' | 'error'

interface FavoriteBookBinding {
  bookId: string
  title?: string
}

/** 成功绑定查询的缓存寿命：宿主或别的窗口解绑后，重挂载最终会重新核对。 */
export const CONVERSATION_FAVORITE_CACHE_TTL_MS = 30_000
/** 成功缓存保留的会话上限；超出时淘汰最早的已落定条目，避免长会话列表累积。 */
export const CONVERSATION_FAVORITE_CACHE_MAX_ENTRIES = 64

interface CachedLookup {
  version: string
  value?: FavoriteBookBinding
  expiresAt?: number
  pending?: Promise<FavoriteBookBinding | null>
}

interface BindingChannel {
  version: number
  listeners: Set<() => void>
}

let bindingVersion = 0
const bindingChannels = new Map<string, BindingChannel>()
const bookLookups = new Map<string, CachedLookup>()

function bindingChannel(sessionId: string): BindingChannel {
  let channel = bindingChannels.get(sessionId)
  if (!channel) {
    channel = { version: 0, listeners: new Set() }
    bindingChannels.set(sessionId, channel)
  }
  return channel
}

function bindingVersionOf(sessionId: string): string {
  return `${bindingVersion}:${bindingChannels.get(sessionId)?.version ?? 0}`
}

function releaseEmptyChannel(sessionId: string): void {
  const channel = bindingChannels.get(sessionId)
  if (channel && channel.listeners.size === 0) bindingChannels.delete(sessionId)
}

/** 清理已过期的成功缓存，并回收没有监听者的会话频道。 */
function pruneExpiredLookups(now = Date.now()): void {
  for (const [sessionId, entry] of [...bookLookups]) {
    if (entry.pending || (entry.expiresAt ?? 0) > now) continue
    bookLookups.delete(sessionId)
    releaseEmptyChannel(sessionId)
  }
}

function storeLookup(sessionId: string, entry: CachedLookup): void {
  bookLookups.delete(sessionId)
  bookLookups.set(sessionId, entry)
  while (bookLookups.size > CONVERSATION_FAVORITE_CACHE_MAX_ENTRIES) {
    const oldest = [...bookLookups].find(([id, item]) => id !== sessionId && !item.pending)
    if (!oldest) break
    bookLookups.delete(oldest[0])
    releaseEmptyChannel(oldest[0])
  }
}

/** 会话绑定变更后清空成功缓存并通知已挂载的收藏按钮重新查询。 */
export function invalidateConversationFavoriteBindings(): void {
  bindingVersion += 1
  bookLookups.clear()
  for (const [sessionId, channel] of [...bindingChannels]) {
    for (const listener of [...channel.listeners]) listener()
    if (channel.listeners.size === 0) bindingChannels.delete(sessionId)
  }
}

/** 单个会话绑定已失效（如收藏返回 not-reading-session）时只清理并通知该会话。 */
export function invalidateConversationFavoriteBinding(sessionId: string): void {
  bookLookups.delete(sessionId)
  const channel = bindingChannels.get(sessionId)
  if (!channel) return
  channel.version += 1
  for (const listener of [...channel.listeners]) listener()
  if (channel.listeners.size === 0) bindingChannels.delete(sessionId)
}

/** 订阅指定会话的绑定版本变化；返回取消订阅函数。 */
export function subscribeConversationFavoriteBindings(sessionId: string, listener: () => void): () => void {
  const channel = bindingChannel(sessionId)
  channel.listeners.add(listener)
  return () => {
    channel.listeners.delete(listener)
    if (channel.listeners.size === 0 && bindingChannels.get(sessionId) === channel) {
      pruneExpiredLookups()
      if (!bookLookups.has(sessionId)) bindingChannels.delete(sessionId)
    }
  }
}

function lookupBook(call: CallRpc, sessionId: string): Promise<FavoriteBookBinding | null> {
  pruneExpiredLookups()
  const version = bindingVersionOf(sessionId)
  const hit = bookLookups.get(sessionId)
  if (hit?.version === version) {
    if (hit.value && (hit.expiresAt ?? 0) > Date.now()) return Promise.resolve(hit.value)
    if (hit.pending) return hit.pending
  }
  const request = Promise.resolve()
    .then(() => call('sessionBook', { sessionId }))
    .then(value => {
      if (!value || typeof value.bookId !== 'string') return null
      return { bookId: value.bookId, ...(typeof value.title === 'string' ? { title: value.title } : {}) }
    })
    .catch(() => null)
    .then(result => {
      if (bookLookups.get(sessionId)?.pending === request) {
        if (result && bindingVersionOf(sessionId) === version) {
          storeLookup(sessionId, { version, value: result, expiresAt: Date.now() + CONVERSATION_FAVORITE_CACHE_TTL_MS })
        } else {
          bookLookups.delete(sessionId)
        }
      }
      return result
    })
  storeLookup(sessionId, { version, pending: request })
  return request
}

/** Star one finalized companion answer as a topic long note. */
export function ConversationFavorite({ t, call, sessionId, messageId }: ConversationFavoriteProps) {
  const [version, setVersion] = React.useState(() => bindingVersionOf(sessionId))
  const [lookup, setLookup] = React.useState<{ sessionId: string; version: string; book: FavoriteBookBinding | null } | null>(null)
  const [status, setStatus] = React.useState<FavoriteStatus>('idle')
  const [error, setError] = React.useState('')

  React.useEffect(() => {
    const sync = () => setVersion(bindingVersionOf(sessionId))
    sync()
    return subscribeConversationFavoriteBindings(sessionId, sync)
  }, [sessionId])

  React.useEffect(() => {
    let cancelled = false
    const requestedVersion = bindingVersionOf(sessionId)
    lookupBook(call, sessionId).then(value => {
      if (!cancelled) setLookup({ sessionId, version: requestedVersion, book: value })
    })
    return () => { cancelled = true }
  }, [call, sessionId, version])

  const book = lookup && lookup.sessionId === sessionId && lookup.version === bindingVersionOf(sessionId)
    ? lookup.book
    : null
  if (!book) return null

  const save = async () => {
    if (status === 'saving' || status === 'saved') return
    setStatus('saving')
    setError('')
    try {
      await call('favoriteConversation', { sessionId, messageId })
      setStatus('saved')
    } catch (cause) {
      if ((cause as { code?: unknown } | null)?.code === 'not-reading-session') {
        setStatus('idle')
        setError('')
        invalidateConversationFavoriteBinding(sessionId)
        return
      }
      setStatus('error')
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  const label = status === 'saving'
    ? t('favoriteConversationSaving')
    : status === 'saved'
      ? t('favoriteConversationSaved')
      : status === 'error' ? t('retry') : t('favoriteConversation')
  const title = status === 'error' && error ? error : t('favoriteConversationHint')

  return h('button', {
    type: 'button',
    className: 'dsh-readpilot-chat-favorite',
    'data-state': status,
    title,
    'aria-label': title,
    disabled: status === 'saving' || status === 'saved',
    onClick: () => void save(),
  }, label)
}
