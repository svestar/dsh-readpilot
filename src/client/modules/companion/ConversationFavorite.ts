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

interface CachedLookup {
  version: number
  value?: FavoriteBookBinding
  pending?: Promise<FavoriteBookBinding | null>
}

let bindingVersion = 0
const bindingListeners = new Set<() => void>()
const bookLookups = new Map<string, CachedLookup>()

/** 会话绑定变更后清空成功缓存并通知已挂载的收藏按钮重新查询。 */
export function invalidateConversationFavoriteBindings(): void {
  bindingVersion += 1
  bookLookups.clear()
  for (const listener of [...bindingListeners]) listener()
}

/** 订阅绑定版本变化；返回取消订阅函数。 */
export function subscribeConversationFavoriteBindings(listener: () => void): () => void {
  bindingListeners.add(listener)
  return () => { bindingListeners.delete(listener) }
}

function lookupBook(call: CallRpc, sessionId: string): Promise<FavoriteBookBinding | null> {
  const version = bindingVersion
  const hit = bookLookups.get(sessionId)
  if (hit?.version === version) {
    if (hit.value) return Promise.resolve(hit.value)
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
        if (result && bindingVersion === version) bookLookups.set(sessionId, { version, value: result })
        else bookLookups.delete(sessionId)
      }
      return result
    })
  bookLookups.set(sessionId, { version, pending: request })
  return request
}

/** Star one finalized companion answer as a topic long note. */
export function ConversationFavorite({ t, call, sessionId, messageId }: ConversationFavoriteProps) {
  const [version, setVersion] = React.useState(bindingVersion)
  const [lookup, setLookup] = React.useState<{ version: number; book: FavoriteBookBinding | null } | null>(null)
  const [status, setStatus] = React.useState<FavoriteStatus>('idle')
  const [error, setError] = React.useState('')

  React.useEffect(() => subscribeConversationFavoriteBindings(() => {
    setVersion(bindingVersion)
  }), [])

  React.useEffect(() => {
    let cancelled = false
    lookupBook(call, sessionId).then(value => {
      if (!cancelled) setLookup({ version, book: value })
    })
    return () => { cancelled = true }
  }, [call, sessionId, version])

  const book = lookup && lookup.version === version ? lookup.book : null
  if (!book) return null

  const save = async () => {
    if (status === 'saving' || status === 'saved') return
    setStatus('saving')
    setError('')
    try {
      await call('favoriteConversation', { sessionId, messageId })
      setStatus('saved')
    } catch (cause) {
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
