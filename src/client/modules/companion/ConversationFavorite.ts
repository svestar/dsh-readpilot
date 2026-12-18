import { React, h } from '../../runtime.ts'
import type { CallRpc, TextFn } from '../../lib/types.ts'

interface ConversationFavoriteProps {
  t: TextFn
  call: CallRpc
  sessionId: string
  messageId: string
}

type FavoriteStatus = 'idle' | 'saving' | 'saved' | 'error'

const bookCache = new Map<string, { bookId: string; title?: string }>()
const pendingBookCache = new Map<string, Promise<{ bookId: string; title?: string } | null>>()

function lookupBook(call: CallRpc, sessionId: string): Promise<{ bookId: string; title?: string } | null> {
  const cached = bookCache.get(sessionId)
  if (cached) return Promise.resolve(cached)
  const pending = pendingBookCache.get(sessionId)
  if (pending) return pending
  const request = Promise.resolve()
    .then(() => call('sessionBook', { sessionId }))
    .then(value => {
      if (!value || typeof value.bookId !== 'string') return null
      const book = { bookId: value.bookId, ...(typeof value.title === 'string' ? { title: value.title } : {}) }
      // 只缓存成功绑定结果；未绑定或查询失败时下次挂载会重新查询。
      bookCache.set(sessionId, book)
      return book
    })
    .catch(() => null)
    .finally(() => { pendingBookCache.delete(sessionId) })
  pendingBookCache.set(sessionId, request)
  return request
}

/** Star one finalized companion answer as a topic long note. */
export function ConversationFavorite({ t, call, sessionId, messageId }: ConversationFavoriteProps) {
  const [book, setBook] = React.useState<{ bookId: string } | null | undefined>(undefined)
  const [status, setStatus] = React.useState<FavoriteStatus>('idle')
  const [error, setError] = React.useState('')

  React.useEffect(() => {
    let cancelled = false
    setBook(undefined)
    lookupBook(call, sessionId).then(value => {
      if (!cancelled) setBook(value)
    })
    return () => { cancelled = true }
  }, [call, sessionId])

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
