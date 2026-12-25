import { React } from '../../runtime.ts'
import { notifyAdded, notifyDeleted, notifyFailed, notifySaved, useNoteFeedback } from './note-feedback.ts'
import { bookmarkTarget, findCurrentBookmark } from './bookmark-current.ts'
import { noteFieldsOf } from './note-fields.ts'
import { messageOf, timestampOf } from '../../lib/helpers.ts'
import { useMarginNotes } from './use-margin-notes.ts'
import { useNoteMarks } from './use-note-marks.ts'
import type { ReaderPalette } from '../../lib/preferences.ts'
import type { PageLayout } from '../reader/paging.ts'
import type { StateSetter } from '../../runtime.ts'
import type {
  CallRpc,
  MutableRef,
  Note,
  NoteEditor,
  NoteRef,
  PageView,
  Screen,
  Selection,
  SelectChapter,
  TextFn,
  Visual,
} from '../../lib/types.ts'

interface NotesOptions {
  call: CallRpc
  t: TextFn
  screen: Screen
  activeBookId: string | null
  activeChapterId: string
  visual: Visual | null
  pageView: PageView | null
  pageViews: PageView[]
  palette: ReaderPalette
  fontSize: number
  paged: boolean
  layout: PageLayout
  contentRef: MutableRef<HTMLDivElement | null>
  epubFrameRef: MutableRef<HTMLIFrameElement | null>
  epubReady: number
  selection: Selection | null
  setSelection: StateSetter<Selection | null>
  selectChapter: SelectChapter
  layoutKey?: string
}

export function useNotes({
  call,
  t,
  screen,
  activeBookId,
  activeChapterId,
  visual,
  pageView,
  pageViews,
  palette,
  fontSize,
  paged,
  layout,
  contentRef,
  epubFrameRef,
  epubReady,
  selection,
  setSelection,
  selectChapter,
  layoutKey,
}: NotesOptions) {
  const [notes, setNotes] = React.useState<Note[]>([]); const [notesLoading, setNotesLoading] = React.useState(false)
  const [notesError, setNotesError] = React.useState(''); const [noteDeletingId, setNoteDeletingId] = React.useState<string | null>(null)
  const [noteEditor, setNoteEditor] = React.useState<NoteEditor | null>(null); const [noteDraft, setNoteDraft] = React.useState('')
  const [noteColor, setNoteColor] = React.useState('yellow'); const [noteSaving, setNoteSaving] = React.useState(false)
  const [noteError, setNoteError] = React.useState(''); const [epubJumpToken, setEpubJumpToken] = React.useState(0)
  const noteInputRef = React.useRef<HTMLTextAreaElement | null>(null)
  const noteLayerRef = React.useRef<HTMLDivElement | null>(null)
  const noteLayersRef = React.useRef<Array<HTMLDivElement | null>>([])
  const pendingEpubNoteRef = React.useRef<string | null>(null)
  const notesRequestRef = React.useRef(0); const editorRequestRef = React.useRef(0)
  const activeBookIdRef = React.useRef(activeBookId)
  activeBookIdRef.current = activeBookId
  const loadNotes = React.useCallback(async () => {
    const bookId = activeBookId
    if (activeBookIdRef.current !== bookId) return
    if (!bookId) {
      setNotes([])
      return
    }
    const request = notesRequestRef.current + 1
    notesRequestRef.current = request
    setNotesLoading(true)
    setNotesError('')
    try {
      const value = await call('notes.list', { bookId })
      if (notesRequestRef.current !== request) return
      const list: Note[] = value.notes.slice()
      list.sort((left: Note, right: Note) => timestampOf(right.createdAt) - timestampOf(left.createdAt))
      setNotes(list)
    } catch (cause) {
      if (notesRequestRef.current === request) {
        setNotesError(`${t('notesFailed')}${t('errorSeparator')}${messageOf(cause, t)}`)
      }
    } finally {
      if (notesRequestRef.current === request) setNotesLoading(false)
    }
  }, [activeBookId, call, t])
  const noteFeedback = useNoteFeedback(call, activeBookId, loadNotes)

  React.useEffect(() => {
    editorRequestRef.current += 1; notesRequestRef.current += 1
    setNotes([])
    setNotesLoading(false)
    setNotesError('')
    setNoteDeletingId(null)
    setNoteEditor(null)
    setNoteDraft('')
    setNoteError('')
    return () => { editorRequestRef.current += 1; notesRequestRef.current += 1 }
  }, [activeBookId])

  React.useEffect(() => {
    if (screen.kind !== 'book') return
    void loadNotes()
  }, [screen.kind, activeBookId, loadNotes])

  const openNote = React.useCallback((note: Note) => {
    if (!note || screen.kind !== 'book') return
    setNoteEditor(null); if (note.chapterUnresolved === true) { setNotesError(t('noteChapterUnresolved')); return }
    if (visual?.kind === 'epub') {
      pendingEpubNoteRef.current = note.id
      setEpubJumpToken(previous => previous + 1)
      if (screen.content.chapterId === note.chapterId) return
    }
    void selectChapter(screen.detail.book.id, note.chapterId, {
      blockIndex: note.blockIndex,
      blockOffset: note.offset,
      flash: true,
    })
  }, [screen, selectChapter, visual?.kind])

  const deleteNote = React.useCallback(async (note: NoteRef) => {
    if (!note?.id || noteDeletingId) return
    const bookId = note.bookId ?? activeBookId
    if (!bookId) return
    setNoteDeletingId(note.id)
    setNotesError('')
    const record = note as Note
    const undo = noteFeedback.undo(bookId)
    try {
      await call('notes.delete', {
        bookId,
        noteId: note.id,
      })
      if (undo.isCurrent?.()) noteFeedback.shown(notifyDeleted(t, record, undo))
    } catch (cause) {
      const reason = messageOf(cause, t)
      const prefix = record.kind === 'bookmark' ? t('bookmarkDeleteFailed') : t('noteDeleteFailed')
      setNotesError(`${prefix}${t('errorSeparator')}${reason}`)
      notifyFailed(t, prefix, reason)
      setNoteDeletingId(null)
      return
    }
    setNoteDeletingId(null)
    await loadNotes()
  }, [activeBookId, call, loadNotes, noteDeletingId, noteFeedback, t])

  const closeNoteEditor = React.useCallback(() => {
    setNoteEditor(null)
    setNoteDraft('')
    setNoteColor('yellow')
    setNoteError('')
  }, [])

  const selectionFields = React.useCallback(async () => {
    if (!selection || screen.kind !== 'book') return null
    const chapterId = selection.chapterId || activeChapterId
    let blocks = screen.content.blocks
    if (chapterId !== screen.content.chapterId) {
      try {
        const content = await call('chapter', { bookId: screen.detail.book.id, chapterId })
        blocks = content.blocks
      } catch {
        return null
      }
    }
    return noteFieldsOf(selection, blocks, chapterId)
  }, [activeChapterId, call, screen, selection])

  const addHighlight = React.useCallback(async (color: string) => {
    const fields = await selectionFields()
    if (!fields || screen.kind !== 'book' || noteSaving) return
    window.getSelection()?.removeAllRanges()
    epubFrameRef.current?.contentWindow?.getSelection()?.removeAllRanges()
    setNoteSaving(true)
    setNoteError('')
    const bookId = screen.detail.book.id
    const undo = noteFeedback.undo(bookId)
    try {
      const value = await call('notes.add', {
        bookId,
        kind: 'annotation',
        color,
        annotation: '',
        note: '',
        ...fields,
      })
      const noteId = value?.note?.id
      if (undo.isCurrent?.()) noteFeedback.shown(notifyAdded(t, t('highlightAdded'), noteId, undo))
    } catch (cause) {
      const reason = messageOf(cause, t)
      setNoteError(`${t('noteSaveFailed')}${t('errorSeparator')}${reason}`)
      notifyFailed(t, t('noteSaveFailed'), reason)
      setNoteSaving(false)
      return
    }
    setNoteSaving(false)
    setSelection(null)
    await loadNotes()
    window.getSelection()?.removeAllRanges()
    epubFrameRef.current?.contentWindow?.getSelection()?.removeAllRanges()
  }, [call, epubFrameRef, loadNotes, noteFeedback, noteSaving, screen, selectionFields, setSelection, t])
  const openNoteEditor = React.useCallback(async (note?: Note) => {
    if (screen.kind !== 'book') return
    const bookId = screen.detail.book.id, request = ++editorRequestRef.current
    window.getSelection()?.removeAllRanges()
    epubFrameRef.current?.contentWindow?.getSelection()?.removeAllRanges()
    if (note) {
      setNoteEditor({
        bookId, noteId: note.id, kind: note.kind ?? 'annotation',
        chapterId: note.chapterId, blockIndex: note.blockIndex, offset: note.offset,
        quote: note.quote,
      })
      setNoteDraft(note.note || note.annotation || '')
      setNoteColor(note.color ?? 'yellow')
      setNoteError('')
      setSelection(null)
      requestAnimationFrame(() => noteInputRef.current?.focus())
      return
    }
    const fields = await selectionFields()
    if (!fields || editorRequestRef.current !== request || activeBookIdRef.current !== bookId) return
    setNoteEditor({ kind: 'annotation', bookId, ...fields })
    setNoteDraft('')
    setNoteColor('yellow')
    setNoteError('')
    setSelection(null)
    requestAnimationFrame(() => noteInputRef.current?.focus())
  }, [epubFrameRef, noteInputRef, screen, selectionFields, setSelection])

  const toggleBookmark = React.useCallback(async (label?: string) => {
    if (screen.kind !== 'book' || noteSaving) return
    const target = bookmarkTarget(screen, activeChapterId, contentRef)
    const existing = findCurrentBookmark(notes, target)
    if (existing) return deleteNote(existing)
    setNoteSaving(true)
    setNoteError('')
    const bookId = screen.detail.book.id
    const undo = noteFeedback.undo(bookId)
    try {
      const value = await call('notes.add', {
        bookId,
        kind: 'bookmark',
        color: 'yellow',
        chapterId: target.chapterId,
        blockIndex: target.blockIndex,
        offset: target.offset,
        quote: '',
        note: (typeof label === 'string' && label.trim()) || target.chapterTitle || screen.content.title || t('bookmark'),
        annotation: target.pageLabel,
      })
      const noteId = value?.note?.id
      if (undo.isCurrent?.()) noteFeedback.shown(notifyAdded(t, t('bookmarkAdded'), noteId, undo))
    } catch (cause) {
      const reason = messageOf(cause, t)
      setNoteError(`${t('bookmarkSaveFailed')}${t('errorSeparator')}${reason}`)
      notifyFailed(t, t('bookmarkSaveFailed'), reason)
      setNoteSaving(false)
      return
    }
    setNoteSaving(false)
    await loadNotes()
  }, [activeChapterId, call, contentRef, deleteNote, loadNotes, noteFeedback, noteSaving, notes, screen, t])

  const saveNote = React.useCallback(async () => {
    const editor = noteEditor
    const text = noteDraft.trim()
    if (!editor || noteSaving || screen.kind !== 'book') return
    const bookId = screen.detail.book.id; if (editor.bookId !== bookId) return
    if (editor.kind === 'bookmark' && !text) return
    const noteId = editor.noteId
    setNoteSaving(true)
    setNoteError('')
    try {
      if (noteId) {
        await call('notes.update', {
          bookId,
          noteId,
          note: text,
          ...(editor.kind === 'bookmark' ? {} : { color: noteColor, annotation: '' }),
        })
      } else {
        await call('notes.add', {
          bookId,
          kind: editor.kind === 'bookmark' ? 'bookmark' : 'annotation',
          color: editor.kind === 'bookmark' ? 'yellow' : noteColor,
          chapterId: editor.chapterId,
          blockIndex: editor.blockIndex,
          offset: editor.offset,
          quote: editor.quote,
          quotePrefix: editor.quotePrefix,
          quoteSuffix: editor.quoteSuffix,
          textHash: editor.textHash,
          start: editor.start,
          end: editor.end,
          blockHash: editor.blockHash,
          note: text,
          annotation: '',
        })
      }
    } catch (cause) {
      const reason = messageOf(cause, t)
      setNoteError(`${t('noteSaveFailed')}${t('errorSeparator')}${reason}`)
      notifyFailed(t, t('noteSaveFailed'), reason)
      setNoteSaving(false)
      return
    }
    setNoteSaving(false)
    setNoteEditor(null)
    setNoteDraft('')
    setNoteColor('yellow')
    notifySaved(t)
    void loadNotes()
  }, [call, loadNotes, noteColor, noteDraft, noteEditor, noteSaving, screen, t])


  const margin = useMarginNotes({
    t,
    notes,
    contentRef,
    noteLayerRef,
    openNoteEditor,
    deleteNote,
    enabled: screen.kind === 'book' && visual === null,
  })

  const openMarkedNote = React.useCallback((note?: Note) => {
    if (note && margin.takeHit(note)) return
    openNoteEditor(note)
  }, [margin.takeHit, openNoteEditor])

  useNoteMarks({
    activeChapterId,
    contentRef,
    fontSize,
    layout,
    notes,
    openNoteEditor: openMarkedNote,
    paged,
    pageView,
    pageViews,
    screen,
    visual,
    epubFrameRef,
    epubReady,
    epubJumpToken,
    palette,
    pendingEpubNoteRef,
    noteLayerRef,
    noteLayersRef,
    layoutKey,
  })

  const annotations = notes.filter(note => note.kind !== 'bookmark')
  const bookmarks = notes.filter(note => note.kind === 'bookmark')

  return {
    annotations,
    bookmarks,
    notesLoading,
    notesError,
    noteDeletingId,
    noteEditor,
    noteDraft,
    setNoteDraft,
    noteColor,
    setNoteColor,
    noteSaving,
    noteError,
    noteInputRef,
    noteLayerRef,
    noteLayersRef,
    loadNotes,
    openNote,
    deleteNote,
    closeNoteEditor,
    openNoteEditor,
    addHighlight,
    toggleBookmark,
    saveNote,
  }
}
