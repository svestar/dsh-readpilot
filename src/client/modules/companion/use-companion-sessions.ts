import { React } from '../../runtime.ts'
import { messageOf } from '../../lib/helpers.ts'
import { sameBinding } from './session-recovery.ts'
import { useBackgroundGate } from './background-gate.ts'
import { companionSessionTitle } from './session-title.ts'
import { invalidateConversationFavoriteBindings } from './ConversationFavorite.ts'
import type { BindingToken } from './session-recovery.ts'
import type { CompanionSessionSummary } from '../../../shared/contracts/companion.ts'
import type { WorkspaceLanguage } from '../../../shared/contracts/library.ts'
import type { CallRpc, Screen, TextFn } from '../../lib/types.ts'
import type { StateSetter } from '../../runtime.ts'

/** Book conversations live in the library workspace so DSH's composer is ready immediately. */
export function companionSessionLocation(
  workspaceId: string | null | undefined,
): { workspaceId: string } | null {
  return workspaceId ? { workspaceId } : null
}

interface CompanionSessionsOptions {
  runtime: any
  call: CallRpc
  t: TextFn
  screen: Screen
  workspaceId: string | null
  workspaceLanguage: WorkspaceLanguage
  activeSessionId: string | null
  boundSessionId: string | null
  /** 当前绑定快照：选择流程的每个 await 之后都要复核，过期选择静默作废。 */
  bindingToken: () => BindingToken
  chatOpen: boolean
  bindSession: (sessionId: string | null) => any
  rememberSession: (bookId: string, sessionId: string) => void
  forgetSession: (bookId: string) => void
  newConversation: boolean
  startNewConversation: () => void
  clearNewConversation: () => void
  setChatOpen: StateSetter<boolean>
  setChatTab: StateSetter<string>
  setDraft: StateSetter<string>
  setChatError: StateSetter<string>
}

/** Catalog, creation and selection of companion conversations for one book. */
export function useCompanionSessions({
  runtime,
  call,
  t,
  screen,
  workspaceId,
  workspaceLanguage,
  activeSessionId,
  boundSessionId,
  bindingToken,
  chatOpen,
  bindSession,
  rememberSession,
  forgetSession,
  newConversation,
  startNewConversation,
  clearNewConversation,
  setChatOpen,
  setChatTab,
  setDraft,
  setChatError,
}: CompanionSessionsOptions) {
  const [conversations, setConversations] = React.useState<CompanionSessionSummary[]>([])
  const [conversationsLoading, setConversationsLoading] = React.useState(false)
  const [conversationsError, setConversationsError] = React.useState('')
  const [bindingBusy, setBindingBusy] = React.useState(false)
  const requestRef = React.useRef(0)
  const bookId = screen.kind === 'book' ? screen.detail.book.id : null
  const bookIdRef = React.useRef<string | null>(bookId)
  bookIdRef.current = bookId

  const refreshConversations = React.useCallback(async (targetBookId?: string): Promise<void> => {
    const requestedBookId = targetBookId ?? bookIdRef.current
    if (!requestedBookId) {
      setConversations([])
      return
    }
    const request = requestRef.current + 1
    requestRef.current = request
    setConversationsLoading(true)
    setConversationsError('')
    try {
      const value = await call('companionSessions', { bookId: requestedBookId })
      if (requestRef.current !== request || bookIdRef.current !== requestedBookId) return
      setConversations(Array.isArray(value?.sessions) ? value.sessions.slice() : [])
    } catch (cause) {
      if (requestRef.current === request && bookIdRef.current === requestedBookId) {
        // 失败时清空旧书或过期列表，避免继续展示与当前请求不符的会话。
        setConversations([])
        setConversationsError(`${t('companionSessionsFailed')}${t('errorSeparator')}${messageOf(cause, t)}`)
      }
    } finally {
      if (requestRef.current === request && bookIdRef.current === requestedBookId) {
        setConversationsLoading(false)
      }
    }
  }, [call, t])

  // 会话列表与首屏无关：首屏渲染完成且面板可见后才取，选择器打开时仍会立刻刷新。
  const gate = useBackgroundGate(bookId)

  React.useEffect(() => {
    // 换书或开关面板时立即清空并让在途请求失效，但不提前发起请求。
    requestRef.current += 1
    setConversations([])
    setConversationsError('')
    setConversationsLoading(false)
  }, [bookId, chatOpen])

  React.useEffect(() => {
    if (!bookId || !chatOpen || !gate) return
    void refreshConversations(bookId)
  }, [bookId, chatOpen, gate, refreshConversations])

  const createConversation = React.useCallback(async (): Promise<boolean> => {
    if (screen.kind !== 'book' || bindingBusy) return false
    if (!workspaceId) {
      setConversationsError(t('chatDisabled'))
      return false
    }
    setConversationsError('')
    startNewConversation()
    setChatTab('chat')
    setChatOpen(true)
    return true
  }, [
    bindingBusy,
    screen,
    setChatOpen,
    setChatTab,
    startNewConversation,
    t,
    workspaceId,
  ])

  const selectConversation = React.useCallback(async (sessionId: string): Promise<boolean> => {
    if (screen.kind !== 'book' || bindingBusy || !sessionId) return false
    if (sessionId === boundSessionId && !newConversation) return true
    const book = screen.detail.book
    const token = bindingToken()
    // 记录发起时的映射预期，宿主据此做 compare-and-set，过期的 session 请求不能提交。
    const expectedSessionId = boundSessionId ?? null
    setBindingBusy(true)
    setConversationsError('')
    try {
      const alive = await call('sessionAlive', { sessionId })
      // 等待期间发送流程可能已新建并绑定会话：过期选择静默作废，不本地绑定也不写映射。
      if (!sameBinding(token, bindingToken())) return false
      if (alive?.alive === false) {
        setConversationsError(t('companionSessionMissing'))
        await refreshConversations(book.id)
        return false
      }
      const binding = await call('session', { bookId: book.id, sessionId, expectedSessionId })
      if (!sameBinding(token, bindingToken())) return false
      if (binding?.conflict === true) {
        const actual = binding.currentSessionId
        if (!sameBinding(token, bindingToken())) return false
        if (actual !== undefined) {
          // 宿主映射已变化：按权威映射对账本地记录与绑定，清除过期预期后再次选择即可成功。
          if (actual) rememberSession(book.id, actual)
          else forgetSession(book.id)
          bindSession(actual)
          setConversationsError(t('companionSessionFailed'))
        }
        return false
      }
      invalidateConversationFavoriteBindings()
      if (!bindSession(sessionId)) throw new Error(t('loadFailed'))
      // 只有本地会话绑定成功后才写入新映射并解除旧书映射，失败时不残留。
      for (const unboundBookId of binding?.unboundBookIds ?? []) forgetSession(unboundBookId)
      rememberSession(book.id, sessionId)
      clearNewConversation()
      setDraft('')
      setChatError('')
      setChatTab('chat')
      setChatOpen(true)
      await refreshConversations(book.id)
      return true
    } catch (cause) {
      if (sameBinding(token, bindingToken())) {
        setConversationsError(`${t('companionSessionFailed')}${t('errorSeparator')}${messageOf(cause, t)}`)
      }
      return false
    } finally {
      if (sameBinding(token, bindingToken())) setBindingBusy(false)
    }
  }, [
    bindSession,
    bindingBusy,
    bindingToken,
    boundSessionId,
    call,
    clearNewConversation,
    forgetSession,
    refreshConversations,
    rememberSession,
    screen,
    setChatError,
    setChatOpen,
    setChatTab,
    setDraft,
    t,
    newConversation,
  ])

  const currentSessionTitle = React.useMemo(() => {
    if (newConversation) {
      return screen.kind === 'book' ? companionSessionTitle(screen.detail.book.title, workspaceLanguage) : ''
    }
    const current = conversations.find(session => session.sessionId === activeSessionId)
    if (current?.title) return current.title
    return screen.kind === 'book' ? companionSessionTitle(screen.detail.book.title, workspaceLanguage) : ''
  }, [activeSessionId, conversations, newConversation, screen, workspaceLanguage])

  return {
    conversations,
    conversationsLoading,
    conversationsError,
    bindingBusy,
    currentSessionTitle,
    refreshConversations,
    createConversation,
    selectConversation,
  }
}
