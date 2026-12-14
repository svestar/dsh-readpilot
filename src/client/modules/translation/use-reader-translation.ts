import { React } from '../../runtime.ts'
import { messageOf } from '../../lib/helpers.ts'
import {
  readTranslationNotice,
  readTranslationProvider,
  readTranslationTarget,
  saveTranslationNotice,
  saveTranslationProvider,
  saveTranslationTarget,
  subscribeTranslationNotice,
  translationConsentStep,
} from '../../lib/translation-preferences.ts'
import type {
  TranslationBatchResult,
  TranslationProviderList,
  TranslationResult,
} from '../../../shared/contracts/translation.ts'
import type { TranslationBlockView } from './blocks.ts'
import type { CallRpc, Screen, Selection, TextFn } from '../../lib/types.ts'
import {
  rememberTranslationEnabled,
  subscribeTranslationEnabled,
  translationEnabledForBook,
} from './session-state.ts'

export interface BlockTranslation {
  text: string
  provider: string
  cached: boolean
  loading: boolean
  error: string
}

export interface SelectionTranslation {
  source: string
  text: string
  provider: string
  cached: boolean
  loading: boolean
  error: string
  x: number
  y: number
}

interface ReaderTranslationOptions {
  call: CallRpc
  t: TextFn
  screen: Screen
  selection: Selection | null
  activeSessionId: string | null
}

type PendingTranslation = { kind: 'toggle' } | { kind: 'selection'; source: string; x: number; y: number }

export function useReaderTranslation({
  call,
  t,
  screen,
  selection,
  activeSessionId,
}: ReaderTranslationOptions) {
  const bookId = screen.kind === 'book' ? screen.detail.book.id : null
  const chapterId = screen.kind === 'book' ? screen.content.chapterId : ''
  const chapterKey = `${bookId ?? ''}\u0000${chapterId}`
  const [enabled, setEnabledState] = React.useState(() => translationEnabledForBook(bookId))
  const [targetLanguage, setTargetLanguageState] = React.useState(readTranslationTarget)
  const [provider, setProviderState] = React.useState(readTranslationProvider)
  const [consented, setConsented] = React.useState(readTranslationNotice)
  const [providers, setProviders] = React.useState<TranslationProviderList>({ available: false, providers: [] })
  const [blocks, setBlocks] = React.useState<Record<number, BlockTranslation>>({})
  const [selectionResult, setSelectionResult] = React.useState<SelectionTranslation | null>(null)
  const [panelError, setPanelError] = React.useState('')
  const [noticeOpen, setNoticeOpen] = React.useState(false)
  const pendingRef = React.useRef<PendingTranslation | null>(null)
  const selectionRequestRef = React.useRef(0)
  const versionRef = React.useRef(0)
  const viewKeyRef = React.useRef('')

  const refreshProviders = React.useCallback(async () => {
    try {
      const value = await call('translationProviders')
      setProviders({
        available: value?.available === true,
        providers: Array.isArray(value?.providers) ? value.providers : [],
      })
    } catch {
      setProviders({ available: false, providers: [] })
    }
  }, [call])

  React.useEffect(() => {
    void refreshProviders()
  }, [refreshProviders])

  React.useEffect(() => {
    setEnabledState(translationEnabledForBook(bookId))
    setBlocks({})
    setSelectionResult(null)
    return subscribeTranslationEnabled(() => {
      setEnabledState(translationEnabledForBook(bookId))
    })
  }, [bookId])

  React.useEffect(() => {
    setConsented(readTranslationNotice())
    return subscribeTranslationNotice(() => {
      setConsented(readTranslationNotice())
    })
  }, [])

  React.useEffect(() => {
    if (enabled) return
    versionRef.current += 1
    selectionRequestRef.current += 1
    setBlocks({})
    setSelectionResult(null)
    setPanelError('')
  }, [enabled])

  React.useEffect(() => {
    versionRef.current += 1
    selectionRequestRef.current += 1
    setBlocks({})
    setSelectionResult(null)
    setPanelError('')
  }, [chapterKey])

  React.useEffect(() => {
    setSelectionResult(null)
  }, [bookId])

  const providerArg = provider
  const requestArgs = React.useCallback((text: string) => ({
    text,
    targetLanguage,
    provider: providerArg,
    ...(activeSessionId ? { sessionId: activeSessionId } : {}),
  }), [activeSessionId, providerArg, targetLanguage])

  const setTargetLanguage = React.useCallback((value: string) => {
    setTargetLanguageState(value)
    saveTranslationTarget(value)
    versionRef.current += 1
    selectionRequestRef.current += 1
    setBlocks({})
    setSelectionResult(null)
  }, [])

  const setProvider = React.useCallback((value: string) => {
    setProviderState(value)
    saveTranslationProvider(value)
    versionRef.current += 1
    selectionRequestRef.current += 1
    setBlocks({})
    setSelectionResult(null)
  }, [])

  const setEnabled = React.useCallback((value: boolean) => {
    setEnabledState(value)
    rememberTranslationEnabled(bookId, value)
  }, [bookId])

  React.useEffect(() => {
    if (!consented && translationEnabledForBook(bookId)) setEnabled(false)
  }, [bookId, consented, setEnabled])

  const runSelection = React.useCallback(async (source: string, x: number, y: number): Promise<void> => {
    const result: SelectionTranslation = {
      source,
      text: '',
      provider: '',
      cached: false,
      loading: true,
      error: '',
      x,
      y,
    }
    setSelectionResult(result)
    const version = versionRef.current
    const request = selectionRequestRef.current + 1
    selectionRequestRef.current = request
    try {
      const value: TranslationResult = await call('translate', requestArgs(source))
      if (versionRef.current !== version || selectionRequestRef.current !== request) return
      setSelectionResult({
        source,
        text: value?.text ?? '',
        provider: value?.provider ?? '',
        cached: value?.cached === true,
        loading: false,
        error: '',
        x,
        y,
      })
    } catch (cause) {
      if (versionRef.current !== version || selectionRequestRef.current !== request) return
      setSelectionResult({ ...result, loading: false, error: messageOf(cause, t) })
    }
  }, [call, requestArgs])

  const toggleEnabled = React.useCallback(() => {
    const step = translationConsentStep(readTranslationNotice(), enabled)
    if (step === 'disable') {
      setEnabled(false)
      return
    }
    if (step === 'translate') {
      setEnabled(true)
      return
    }
    pendingRef.current = { kind: 'toggle' }
    setNoticeOpen(true)
  }, [enabled, setEnabled])

  const translateSelection = React.useCallback(async (): Promise<void> => {
    const source = selection?.text?.trim() ?? ''
    if (!source) return
    if (!readTranslationNotice()) {
      pendingRef.current = { kind: 'selection', source, x: selection?.x ?? 0, y: selection?.y ?? 0 }
      setNoticeOpen(true)
      return
    }
    await runSelection(source, selection?.x ?? 0, selection?.y ?? 0)
  }, [runSelection, selection])

  const grantConsent = React.useCallback(() => {
    setConsented(true)
    saveTranslationNotice(true)
  }, [])

  const confirmNotice = React.useCallback(() => {
    const pending = pendingRef.current
    pendingRef.current = null
    setNoticeOpen(false)
    // 只有明确写明“同意”的动作才记录同意外发原文；设置里不再有可以顺手确认的入口。
    grantConsent()
    if (!pending) return
    if (pending.kind === 'toggle') setEnabled(true)
    else void runSelection(pending.source, pending.x, pending.y)
  }, [grantConsent, runSelection, setEnabled])

  const revokeConsent = React.useCallback(() => {
    // 撤销同意要立刻停止外发：关掉当前书的双语、丢弃选区译文，并清掉同意记录。
    setConsented(false)
    saveTranslationNotice(false)
    setEnabled(false)
    selectionRequestRef.current += 1
    setSelectionResult(null)
    void call('translationCancel').catch(() => {})
  }, [call, setEnabled])

  const dismissNotice = React.useCallback(() => {
    pendingRef.current = null
    setNoticeOpen(false)
  }, [])

  const closeSelection = React.useCallback(() => {
    selectionRequestRef.current += 1
    setSelectionResult(null)
  }, [])

  const setViewKey = React.useCallback((key: string) => {
    viewKeyRef.current = key
  }, [])

  const dropLoading = React.useCallback((usable: TranslationBlockView[]) => {
    setBlocks(current => {
      const next = { ...current }
      for (const block of usable) {
        if (next[block.index]?.loading) delete next[block.index]
      }
      return next
    })
  }, [])

  const translateAll = React.useCallback(async (list: TranslationBlockView[], viewKey = ''): Promise<void> => {
    const usable = list.filter(block => block.text.trim()).slice(0, 80)
    if (usable.length === 0 || !readTranslationNotice()) return
    const version = versionRef.current
    setPanelError('')
    setBlocks(current => {
      const next = { ...current }
      for (const block of usable) {
        next[block.index] = { text: '', provider: '', cached: false, loading: true, error: '' }
      }
      return next
    })
    try {
      const value: TranslationBatchResult = await call('translateBatch', {
        targetLanguage,
        provider: providerArg,
        ...(activeSessionId ? { sessionId: activeSessionId } : {}),
        items: usable.map(block => ({ id: String(block.index), text: block.text })),
      })
      if (versionRef.current !== version) return
      if (viewKeyRef.current !== viewKey) {
        dropLoading(usable)
        return
      }
      setBlocks(current => {
        const next = { ...current }
        for (const item of value?.items ?? []) {
          const index = Number(item.id)
          if (!Number.isInteger(index)) continue
          next[index] = {
            text: item.text ?? '',
            provider: item.provider ?? '',
            cached: item.cached === true,
            loading: false,
            error: item.error ?? '',
          }
        }
        return next
      })
    } catch (cause) {
      if (versionRef.current !== version) return
      if (viewKeyRef.current !== viewKey) {
        dropLoading(usable)
        return
      }
      setPanelError(t('translationFailed') + `${t('errorSeparator')}${messageOf(cause, t)}`)
      setBlocks(current => {
        const next = { ...current }
        for (const block of usable) {
          const previous = next[block.index]
          if (previous?.loading) next[block.index] = { ...previous, loading: false, error: messageOf(cause, t) }
        }
        return next
      })
    }
  }, [activeSessionId, call, dropLoading, providerArg, t, targetLanguage])

  const clearCache = React.useCallback(async (): Promise<void> => {
    setPanelError('')
    try {
      await call('translationCacheClear')
      setBlocks({})
      setSelectionResult(null)
    } catch (cause) {
      setPanelError(t('translationFailed') + `${t('errorSeparator')}${messageOf(cause, t)}`)
    }
  }, [call, t])

  const pending = React.useMemo(
    () => Object.values(blocks).some(block => block.loading),
    [blocks],
  )

  return {
    enabled,
    pending,
    targetLanguage,
    provider,
    providers,
    consented,
    noticeOpen,
    blocks,
    selectionResult,
    panelError,
    setEnabled,
    toggleEnabled,
    setTargetLanguage,
    setProvider,
    confirmNotice,
    grantConsent,
    revokeConsent,
    dismissNotice,
    translateSelection,
    closeSelection,
    setViewKey,
    translateAll,
    clearCache,
  }
}
