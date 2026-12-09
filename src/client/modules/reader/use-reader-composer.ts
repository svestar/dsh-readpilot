import { React } from '../../runtime.ts'
import { messageOf } from '../../lib/helpers.ts'
import { renderPrompt } from '../../../shared/prompt-render.ts'
import { usePromptPresetActions } from '../companion/use-prompt-preset-actions.ts'
import { attachQuote, clearQuote } from '../companion/conversation-quote.ts'
import { quoteDraft } from './SelectionNote.ts'
import type { PromptPreset } from '../../../shared/contracts/prompts.ts'
import type { BookNoteState } from '../../../shared/contracts/companion.ts'
import { noteBookState as noteBookStateOf } from '../../../shared/contracts/companion.ts'
import type { CallRpc, MutableRef, Note, Screen, Selection, Snapshot, TextFn } from '../../lib/types.ts'
import type { StateSetter } from '../../runtime.ts'

interface ReaderComposerOptions {
  call: CallRpc
  t: TextFn
  screen: Screen
  activeBookId: string | null
  snapshot: Snapshot | null
  setSnapshot: StateSetter<Snapshot | null>
  setError: (value: string) => void
  selection: Selection | null
  setSelection: StateSetter<Selection | null>
  annotations: Note[]
  chat: {
    setDraft: (value: string) => void
    setChatOpen: (value: boolean) => void
    setChatTab: (value: string) => void
    setChatError: (value: string) => void
    chatInputRef: MutableRef<HTMLTextAreaElement | null>
  }
  nativeInputRef: MutableRef<any>
  epubFrameRef: MutableRef<HTMLIFrameElement | null>
}

/** Note-context switches, prompt presets and the composer quote hand-off. */
export function useReaderComposer({
  call,
  t,
  screen,
  activeBookId,
  snapshot,
  setSnapshot,
  setError,
  selection,
  setSelection,
  annotations,
  chat,
  nativeInputRef,
  epubFrameRef,
}: ReaderComposerOptions) {
  const [noteContextBusy, setNoteContextBusy] = React.useState(false)
  const notesGlobal = Boolean(snapshot?.companion?.notesGlobal)
  const storedBookState = activeBookId ? snapshot?.companion?.notes?.[activeBookId] : undefined
  const noteBookState: BookNoteState = snapshot?.companion && activeBookId
    ? noteBookStateOf(snapshot.companion, activeBookId)
    : 'inherit'
  const noteContextEnabled = Boolean(activeBookId && (
    storedBookState === true || (storedBookState !== false && notesGlobal)
  ))
  const setNoteContextState = React.useCallback(async (state: BookNoteState) => {
    if (!activeBookId || noteContextBusy) return
    const bookId = activeBookId
    setNoteContextBusy(true)
    setError('')
    try {
      await call('setNoteContextState', { bookId, state })
      setSnapshot(previous => {
        if (!previous) return previous
        const notes = { ...(previous.companion?.notes ?? {}) }
        if (state === 'inherit') delete notes[bookId]
        else notes[bookId] = state === 'on'
        const companion = previous.companion ?? {
          notes: {},
          notesGlobal: false,
          memory: { mode: 'off' as const, books: {} },
          autoApplyNotes: false,
        }
        return { ...previous, companion: { ...companion, notes } }
      })
    } catch (cause) {
      setError(`${t('noteContextFailed')}${t('errorSeparator')}${messageOf(cause, t)}`)
    } finally {
      setNoteContextBusy(false)
    }
  }, [activeBookId, call, noteContextBusy, setError, setSnapshot, t])

  const setNotesGlobalMode = React.useCallback(async (enabled: boolean) => {
    if (noteContextBusy) return
    setNoteContextBusy(true)
    setError('')
    try {
      const result = await call('setNotesGlobal', { enabled })
      setSnapshot(previous => {
        if (!previous) return previous
        const companion = previous.companion ?? {
          notes: {},
          notesGlobal: false,
          memory: { mode: 'off' as const, books: {} },
          autoApplyNotes: false,
        }
        return { ...previous, companion: { ...companion, notesGlobal: result.enabled } }
      })
    } catch (cause) {
      setError(`${t('noteContextFailed')}${t('errorSeparator')}${messageOf(cause, t)}`)
    } finally {
      setNoteContextBusy(false)
    }
  }, [call, noteContextBusy, setError, setSnapshot, t])

  const noteContext = {
    enabled: noteContextEnabled,
    busy: noteContextBusy,
    global: notesGlobal,
    state: noteBookState,
    setGlobal: setNotesGlobalMode,
    setBookState: setNoteContextState,
  }

  const autoApplyNotes = Boolean(snapshot?.companion?.autoApplyNotes)
  const [autoApplyBusy, setAutoApplyBusy] = React.useState(false)
  const toggleAutoApply = React.useCallback(async () => {
    setAutoApplyBusy(true)
    setError('')
    try {
      const result = await call('setAutoApplyNotes', { enabled: !autoApplyNotes })
      setSnapshot(previous => previous
        ? {
          ...previous,
          companion: { ...previous.companion, autoApplyNotes: result.enabled },
        }
        : previous)
    } catch (cause) {
      setError(`${t('autoApplyNotesFailed')}${t('errorSeparator')}${messageOf(cause, t)}`)
    } finally {
      setAutoApplyBusy(false)
    }
  }, [autoApplyNotes, call, setError, setSnapshot, t])
  const autoApply = {
    enabled: autoApplyNotes,
    busy: autoApplyBusy,
    toggle: toggleAutoApply,
  }

  const [promptPresets, setPromptPresets] = React.useState<PromptPreset[]>([])
  const [presetManagerOpen, setPresetManagerOpen] = React.useState(false)
  const [presetError, setPresetError] = React.useState('')
  const workspaceLanguage = snapshot?.settings?.workspaceLanguage ?? 'zh'
  const refreshPromptPresets = React.useCallback(async () => {
    try {
      const value = await call('prompts', { action: 'list' })
      setPromptPresets(Array.isArray(value.presets) ? value.presets : [])
      setPresetError('')
    } catch (cause) {
      setPresetError(`${t('presetLoadFailed')}${t('errorSeparator')}${messageOf(cause, t)}`)
    }
  }, [call, t])

  React.useEffect(() => {
    void refreshPromptPresets()
  }, [refreshPromptPresets, workspaceLanguage])

  const { savePromptPreset, deletePromptPreset, resetPromptPresets } = usePromptPresetActions({
    call,
    t,
    setPromptPresets,
    setPresetError,
  })

  const openChat = React.useCallback(() => {
    setSelection(null)
    chat.setChatOpen(true)
    chat.setChatTab('chat')
    chat.setChatError('')
  }, [chat, setSelection])

  const prefillComposer = React.useCallback((text: string) => {
    const nativeInput = nativeInputRef.current?.inputActions
    let prefilledNative = false
    if (nativeInput && typeof nativeInput.setDraft === 'function') {
      try {
        nativeInput.setDraft(text)
        if (typeof nativeInput.focus === 'function') nativeInput.focus()
        prefilledNative = true
      } catch {
        prefilledNative = false
      }
    }
    if (!prefilledNative) chat.setDraft(text)
    openChat()
    requestAnimationFrame(() => chat.chatInputRef.current?.focus())
  }, [chat, nativeInputRef, openChat])

  const askCompanion = React.useCallback(() => {
    if (!selection || screen.kind !== 'book') return
    const quote = selection.text.trim()
    if (!quote) return
    window.getSelection()?.removeAllRanges()
    epubFrameRef.current?.contentWindow?.getSelection()?.removeAllRanges()
    const nativeInput = nativeInputRef.current?.inputActions
    if (nativeInput) {
      // 原生 Composer 自带可移除的引用卡片；插入失败（会话忙碌或不允许引用）时退回草稿文本。
      clearQuote()
      let inserted = false
      try {
        inserted = nativeInput.insertQuote?.(quote) === true
      } catch {
        inserted = false
      }
      if (!inserted) {
        try {
          nativeInput.setDraft?.(quoteDraft(quote))
        } catch {
          // 输入框不可用时引用留在选区，用户可重新发起。
        }
      }
      openChat()
      return
    }
    attachQuote(quote)
    openChat()
    requestAnimationFrame(() => chat.chatInputRef.current?.focus())
  }, [chat, epubFrameRef, nativeInputRef, openChat, screen.kind, selection])

  const applyPromptPreset = React.useCallback((preset: PromptPreset) => {
    if (!selection || screen.kind !== 'book') return
    const notesText = annotations.slice(0, 8).map(note => {
      const quote = note.quote.trim()
      const body = (note.note || note.annotation || '').trim()
      return quote && body ? `- ${quote}：${body}` : quote ? `- ${quote}` : body ? `- ${body}` : ''
    }).filter(Boolean).join('\n') || t('presetNoNotes')
    const prompt = renderPrompt(preset.template, {
      selection: selection.text,
      book: screen.detail.book.title,
      chapter: screen.content.title,
      notes: notesText,
    })
    window.getSelection()?.removeAllRanges()
    epubFrameRef.current?.contentWindow?.getSelection()?.removeAllRanges()
    prefillComposer(prompt)
  }, [annotations, epubFrameRef, prefillComposer, screen, selection, t])

  return {
    noteContext,
    autoApply,
    promptPresets,
    presetManagerOpen,
    setPresetManagerOpen,
    presetError,
    savePromptPreset,
    deletePromptPreset,
    resetPromptPresets,
    prefillComposer,
    askCompanion,
    applyPromptPreset,
  }
}
