import { React } from '../../runtime.ts'
import { foldTranscript, messageOf } from '../../lib/helpers.ts'
import { confirmSessionGone, createCompanionSession, dropLostSession, isMissingSessionError, promptWithSessionRecovery, reuseExistingSession, sameBinding, StaleSessionBinding, unbindSession } from './session-recovery.ts'
import { subscribeSessionEvents } from './session-events.ts'
import type { BindingToken, CompanionSessionResult } from './session-recovery.ts'
import { companionSessionTitle, renameCompanionSession } from './session-title.ts'
import { clearQuote, currentQuote, quotePrompt } from './conversation-quote.ts'
import { useChatResize } from './use-chat-resize.ts'
import { useNewConversation } from './use-new-conversation.ts'
import { companionSessionLocation, useCompanionSessions } from './use-companion-sessions.ts'
import { invalidateConversationFavoriteBindings } from './ConversationFavorite.ts'
import type { CallRpc, ChatMessage, Screen, TextFn } from '../../lib/types.ts'
import type { WorkspaceLanguage } from '../../../shared/contracts/library.ts'
import { applyCompanionPolicy } from './policy.ts'

interface ChatBinding {
  sessionId: string
  reference: any
  nativeMode: boolean
  unsubscribe: () => void
}

export type CompanionMode = 'native' | 'fallback'

/** Session reference options for the embedded Conversation; the facet keeps chat assembly live. */
export const COMPANION_RETAIN_OPTIONS = {
  source: 'controllerOperation',
  facets: { conversation: true },
} as const

/** Native rendering owns the transcript; folding is only needed for the fallback. */
export function companionMode(hasProvider: boolean, hasRenderSlot: boolean, nativeFailed: boolean): CompanionMode {
  return hasProvider && hasRenderSlot && !nativeFailed ? 'native' : 'fallback'
}

interface CompanionOptions {
  runtime: any
  call: CallRpc
  t: TextFn
  screen: Screen
  workspaceId: string | null
  workspaceLanguage: WorkspaceLanguage
  activeSessionId: string | null
  nativeMode: boolean
  rememberSession: (bookId: string, sessionId: string) => void
  forgetSession: (bookId: string) => void
}

export function useCompanion({
  runtime,
  call,
  t,
  screen,
  workspaceId,
  workspaceLanguage,
  activeSessionId,
  nativeMode,
  rememberSession,
  forgetSession,
}: CompanionOptions) {
  const [chatOpen, setChatOpen] = React.useState<boolean>(() => (typeof window !== 'undefined' ? window.innerWidth > 1100 : true))

  const chat = useChatResize()

  const [draft, setDraft] = React.useState('')
  const [sending, setSending] = React.useState(false)
  const [chatError, setChatError] = React.useState('')
  const [entries, setEntries] = React.useState<any[]>([])
  const [hasMore, setHasMore] = React.useState(false)
  const [eventSeq, setEventSeq] = React.useState(0)
  const [loadingEarlier, setLoadingEarlier] = React.useState(false)
  const [chatBinding, setChatBinding] = React.useState<any>(null)
  const [chatTab, setChatTab] = React.useState('chat')
  const chatRef = React.useRef<ChatBinding | null>(null)
  const chatBodyRef = React.useRef<HTMLDivElement | null>(null)
  const chatInputRef = React.useRef<HTMLTextAreaElement | null>(null)
  const bindEpoch = React.useRef(0)
  const mounted = React.useRef(true)

  const disposeChat = React.useCallback(() => {
    const current = chatRef.current
    chatRef.current = null
    if (!current) return
    try {
      current.unsubscribe()
    } catch {
      // The event source may already be disposed with its session.
    }
    try {
      current.reference.release()
    } catch {
      // The session may already be gone.
    }
  }, [])

  const releaseChat = React.useCallback(() => {
    // 绑定目标已清空：此前发起的异步会话确认全部过期，不能再动新的绑定。
    bindEpoch.current += 1
    disposeChat()
    setChatBinding(null)
    setEntries([])
    setHasMore(false)
  }, [disposeChat])

  const bookId = screen.kind === 'book' ? screen.detail.book.id : null
  const bookIdRef = React.useRef<string | null>(bookId); const activeSessionIdRef = React.useRef<string | null>(activeSessionId)
  bookIdRef.current = bookId; activeSessionIdRef.current = activeSessionId
  /** 发起异步确认时的绑定快照；回来时必须仍匹配，否则结果属于已经过期的绑定。 */
  const bindingOf = React.useCallback((): BindingToken => ({ epoch: bindEpoch.current, sessionId: chatRef.current?.sessionId ?? null, bookId: bookIdRef.current }), [])
  const boundAs = React.useCallback((token: BindingToken) => sameBinding(token, bindingOf()), [bindingOf])
  const {
    newConversation,
    startNewConversation,
    clearNewConversation,
  } = useNewConversation({
    bookId,
    releaseChat,
    setDraft,
    setChatError,
  })

  const invalidateSession = React.useCallback((bookId: string, sessionId: string) => {
    setChatError(t('chatSessionLost'))
    forgetSession(bookId)
    void unbindSession({ call, bookId, expectedSessionId: sessionId }).then(() => { invalidateConversationFavoriteBindings() })
  }, [call, forgetSession, t])

  /** retain 的 `unknown session` 可能只是会话列表未就绪：确认消失了才解绑，否则按加载失败处理。 */
  const reportSessionFailure = React.useCallback((sessionId: string, bookId: string | null, error: unknown) => {
    const fail = () => setChatError(`${t('loadFailed')}${t('errorSeparator')}${messageOf(error, t)}`)
    if (!bookId || !isMissingSessionError(error)) return fail()
    // 确认是异步的：期间可能已切到别的会话、别的书或已卸载，过期结果（stale）什么都不做。
    const token = bindingOf()
    void confirmSessionGone(call, sessionId, () => boundAs(token)).then(result => {
      if (result === 'gone') { releaseChat(); invalidateSession(bookId, sessionId) }
      if (result === 'alive') fail()
    })
  }, [bindingOf, boundAs, call, invalidateSession, releaseChat, t])

  const bindSession = React.useCallback((sessionId: string | null) => {
    if (!sessionId) {
      releaseChat()
      return null
    }
    if (chatRef.current?.sessionId === sessionId && chatRef.current.nativeMode === nativeMode) {
      return chatRef.current.reference
    }
    releaseChat()
    setChatError('')
    let reference: any
    try {
      reference = runtime.sessions.retain(sessionId, COMPANION_RETAIN_OPTIONS)
    } catch (error) {
      reportSessionFailure(sessionId, screen.kind === 'book' ? screen.detail.book.id : null, error)
      return null
    }
    const source = reference.binding.eventSource
    const record: ChatBinding = { sessionId, reference, nativeMode, unsubscribe: () => {} }
    record.unsubscribe = subscribeSessionEvents(source, { nativeMode, setEventSeq, setEntries, setHasMore })
    chatRef.current = record
    setChatBinding(record)
    reference.ready.catch((error: unknown) => {
      if (chatRef.current === record) {
        reportSessionFailure(sessionId, screen.kind === 'book' ? screen.detail.book.id : null, error)
      }
    })
    return reference
  }, [nativeMode, releaseChat, reportSessionFailure, runtime, screen])
  React.useEffect(() => {
    if (newConversation || !activeSessionId) { // 已释放过不重复重置代次，避免对账的 activeSessionId 变化打断新建重试。
      if (chatRef.current) releaseChat()
      return
    }
    bindSession(activeSessionId)
  }, [activeSessionId, bindSession, releaseChat, newConversation])
  React.useEffect(() => () => {
    // 卸载后旧实例的确认必须失效：否则迟到的 sessionAlive 会解绑新挂载实例刚建立的映射。
    mounted.current = false
    bindEpoch.current += 1
    disposeChat()
  }, [disposeChat])

  // 引用属于当前书：换书或回到书库时清掉，避免把上一本书的原文带给下一个问题。
  React.useEffect(() => {
    clearQuote()
  }, [bookId])

  const conversationState = useCompanionSessions({
    runtime,
    call,
    t,
    screen,
    workspaceId,
    workspaceLanguage,
    activeSessionId,
    boundSessionId: chatBinding?.sessionId ?? activeSessionId,
    bindingToken: bindingOf,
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
  })

  const lastEntrySeq = entries.length > 0 ? entries[entries.length - 1]?.event?.seq ?? null : null

  React.useEffect(() => {
    const element = chatBodyRef.current
    if (element) element.scrollTop = element.scrollHeight
  }, [lastEntrySeq, sending, chatBinding, chatOpen, chatTab])

  const sessionSnapshot = React.useSyncExternalStore(
    React.useCallback((callback: () => void) => {
      const reference = chatBinding?.reference
      return reference ? reference.binding.session.subscribe(callback) : () => {}
    }, [chatBinding]),
    React.useCallback(() => chatBinding?.reference?.binding.session.getSnapshot() ?? null, [chatBinding]),
  )
  const running = Boolean(sessionSnapshot?.running)
  const messages: ChatMessage[] = React.useMemo(
    () => nativeMode ? [] : foldTranscript(entries).slice(-50),
    [entries, nativeMode],
  )

  const ensureSession = React.useCallback(async (options?: { fresh?: boolean }): Promise<CompanionSessionResult> => {
    if (screen.kind !== 'book') throw new Error(t('chatDisabled'))
    const location = companionSessionLocation(workspaceId)
    if (!location) throw new Error(t('chatDisabled'))
    const book = screen.detail.book
    // fresh 用于旧会话已确认删除之后：此时不能再 bind 旧 id（sessionAlive 可能仍返回 alive）。
    const reusable = !options?.fresh && !newConversation
    const existing = reusable ? chatRef.current?.sessionId ?? activeSessionId ?? undefined : undefined
    const mapping = () => chatRef.current?.sessionId ?? activeSessionIdRef.current ?? null
    let expectedSessionId = options?.fresh ? null : mapping()
    let token = bindingOf()
    if (existing) {
      const reused = await reuseExistingSession({
        sessionId: existing,
        bookId: book.id,
        call,
        bind: bindSession,
        forget: forgetSession,
        release: releaseChat,
        bindError: t('loadFailed'),
        current: () => boundAs(token),
      })
      if (reused) return { sessionId: existing, reference: chatRef.current?.reference, token: bindingOf() }
      invalidateConversationFavoriteBindings()
      // 复用失败自己解了绑：后面的判断要以解绑后的绑定为基准。
      token = bindingOf()
      expectedSessionId = null
    }
    await call('cleanupBlankSessions', {}).catch(() => {})
    // 等待期间用户可能已换会话或实例已卸载：过期的新建不能写映射、也不能抢占绑定。
    if (!boundAs(token)) throw new StaleSessionBinding()
    if (typeof runtime.sessions.create !== 'function') throw new Error(t('loadFailed'))
    return createCompanionSession({
      bookId: book.id,
      expectedSessionId,
      currentSessionId: mapping,
      call,
      create: () => runtime.sessions.create(location),
      bind: bindSession,
      bindError: t('loadFailed'),
      remember: rememberSession,
      forget: forgetSession,
      clearNewConversation,
      prepare: async (sessionId, reference) => {
        invalidateConversationFavoriteBindings()
        await applyCompanionPolicy(call, sessionId, reference)
        await renameCompanionSession(runtime, sessionId, companionSessionTitle(book.title, workspaceLanguage)).catch(() => {})
      },
      current: () => boundAs(token),
      token: bindingOf,
    })
  }, [activeSessionId, bindingOf, boundAs, bindSession, call, clearNewConversation, forgetSession, newConversation, releaseChat, rememberSession, runtime, screen, t, workspaceId, workspaceLanguage])

  const send = React.useCallback(async () => {
    // 提交快照：成功回调只清空仍等于快照的输入，不能删掉发送期间新写的草稿与引用。
    const submittedQuote = currentQuote()
    const text = quotePrompt(submittedQuote, draft)
    if (!text || sending || screen.kind !== 'book') return
    if (!workspaceId) {
      setChatError(t('chatDisabled'))
      return
    }
    const book = screen.detail.book
    let token = bindingOf()
    setChatError('')
    setSending(true)

    const createSession = async (fresh: boolean) => {
      const created = await ensureSession({ fresh })
      // 旧尝试沿用新建返回的 reference 与 token：按当前绑定重算会把旧草稿发给新会话。
      token = created.token
      return created.reference
    }

    /** 会话确认消失后先解绑、清除映射并释放引用；等待期间换了绑定就作废，不动新绑定。 */
    const dropSession = async () => {
      await dropLostSession({
        call,
        bookId: book.id,
        expectedSessionId: chatRef.current?.sessionId ?? activeSessionId ?? undefined,
        current: () => boundAs(token),
        forget: forgetSession,
        release: releaseChat,
      })
      invalidateConversationFavoriteBindings()
    }

    const runPrompt = async (reference: any) => {
      await reference.ready
      const result = await reference.binding.session.prompt([{ type: 'text', text }], 'queue')
      if (result && result.ok === false) {
        throw Object.assign(new Error(result.error?.message ?? t('sendFailed')), { code: result.error?.code })
      }
    }

    try {
      const current = chatRef.current?.sessionId ?? activeSessionId
      let missing = false
      if (current && await confirmSessionGone(call, current, () => boundAs(token)) === 'gone') {
        missing = true
        setChatError(t('chatSessionLost'))
        await dropSession()
        // 自己的解绑换了绑定：后面的判断以解绑后的状态为基准。
        token = bindingOf()
      }
      // 确认期间用户换了会话：这次发送作废，不向旧会话提问也不写错误。
      if (!boundAs(token)) throw new StaleSessionBinding()
      const bound = chatRef.current?.reference ?? await createSession(missing)
      await promptWithSessionRecovery({
        reference: bound,
        runPrompt,
        dropSession,
        createSession: () => createSession(true),
        current: () => boundAs(token),
      })
      // 成功也是异步回来的：期间换了绑定就只能作废，不能清掉新会话的草稿与引用。
      if (!boundAs(token)) throw new StaleSessionBinding()
      setChatError('')
      setDraft(current => (current === draft ? '' : current))
      if (currentQuote() === submittedQuote) clearQuote()
    } catch (error) {
      // 过期结果（绑定已换、实例已卸载）只属于旧会话，不写错误到当前面板。
      if (error instanceof StaleSessionBinding || !boundAs(token)) return
      setChatError(`${t('sendFailed')}${t('errorSeparator')}${messageOf(error, t)}`)
    } finally {
      if (mounted.current) setSending(false)
    }
  }, [draft, ensureSession, sending, screen, workspaceId, activeSessionId, bindingOf, boundAs, rememberSession, forgetSession, bindSession, releaseChat, runtime, call, t])

  const loadEarlier = React.useCallback(async () => {
    const reference = chatRef.current?.reference
    if (!reference || loadingEarlier) return
    setLoadingEarlier(true)
    setChatError('')
    try {
      await reference.binding.session.loadOlder()
    } catch (error) {
      setChatError(`${t('loadFailed')}${t('errorSeparator')}${messageOf(error, t)}`)
    } finally {
      setLoadingEarlier(false)
    }
  }, [loadingEarlier, t])

  return {
    chatOpen,
    setChatOpen,
    ...chat,
    draft,
    setDraft,
    sending,
    chatError,
    setChatError,
    entries,
    hasMore,
    loadingEarlier,
    chatBinding,
    chatTab,
    setChatTab,
    chatBodyRef,
    chatInputRef,
    running,
    messages,
    eventSeq,
    ...conversationState,
    newConversation,
    send,
    ensureSession,
    loadEarlier,
  }
}
