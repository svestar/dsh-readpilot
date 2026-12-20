import type { ToolDefinition } from '../../types.ts'
import type { ReaderUndo } from '../../../shared/contracts/actions.ts'
import type { WorkspaceLanguage } from '../../../shared/contracts/library.ts'
import { ReaderError } from '../../lib/errors.ts'
import { OUTPUT_SCHEMA } from '../tools/shared.ts'
import { defineReaderTool } from '../tools/define.ts'
import type { NotesPort } from '../tools/ports.ts'

function localized(language: WorkspaceLanguage, zh: string, en: string): string {
  return language === 'en' ? en : zh
}

export function createNotesTools(api: NotesPort): ToolDefinition[] {
  return [
    defineReaderTool({
      name: 'reader_note',
      description:
        'Create, list, rewrite or delete passage-anchored annotations for one book. An annotation is a quote plus optional note text; a highlight is the same annotation with empty note text. Use only when the user selects or quotes a passage and wants a brief annotation; do NOT use it for chapter, topic or whole-book write-ups (use reader_notes for those). For add, pass a locator from reader_read or reader_search (or pass book and chapter explicitly); read a visibleRange with reader_read first if you started from reader_context. The locator already carries the book, chapter and character offset, so blockIndex/offset are not needed with it. update/delete operate on noteId returned by add or list; only do them when the user explicitly asks to rewrite or delete that annotation. list also returns recentActions; status "undone_by_user" means the user undid an action and it did not fail. Color is optional and defaults to yellow.',
      parameters: {
        action: { type: 'string', required: true, enum: ['add', 'list', 'update', 'delete'], description: 'add/list/update/delete an annotation or bookmark.' },
        book: { type: 'string', description: 'Book id or title from reader_books. Required unless add uses locator.' },
        chapter: { type: 'string', description: 'Chapter id or title; required for add unless locator is given.' },
        locator: { type: 'string', description: 'bookId:chapterId:offset from reader_read or reader_search. For add it replaces book/chapter/blockIndex/offset.' },
        noteId: { type: 'string', description: 'Note id for update or delete.' },
        blockIndex: { type: 'number', description: '0-based block index inside the chapter; when omitted, offset is a chapter character offset.' },
        offset: { type: 'number', description: '0-based character offset: inside the block text when blockIndex is given, otherwise inside the chapter text.' },
        quote: { type: 'string', description: 'The quoted passage being annotated.' },
        note: { type: 'string', description: 'Annotation text; empty creates a highlight.' },
        color: { type: 'string', enum: ['yellow', 'green', 'blue', 'pink', 'purple'], description: 'Annotation color; defaults to yellow.' },
      },
      outputSchema: OUTPUT_SCHEMA,
      async execute(args, context) {
        const language = await api.language()
        const result = await api.note({ ...(args ?? {}), sessionId: context.sessionId })
        if (args?.action === 'list') return result
        const action = await api.queueRefresh({
          type: 'notesRefresh',
          bookId: result.bookId,
          dedupeKey: `notesRefresh:${result.bookId}`,
        })
        return {
          ...result,
          state: action.state,
          write: 'succeeded' as const,
          actionId: action.id,
          queued: action.state === 'queued',
          message: args?.action === 'delete'
            ? localized(language, '批注已删除，阅读器会在 1 秒内刷新。', 'Annotation deleted; the reader will refresh within a second.')
            : args?.action === 'update'
              ? localized(language, '批注已更新，阅读器会在 1 秒内刷新。', 'Annotation updated; the reader will refresh within a second.')
              : localized(language, '批注已保存，阅读器会在 1 秒内刷新。', 'Annotation saved; the reader will refresh within a second.'),
        }
      },
    }),
    defineReaderTool({
      name: 'reader_bookmark',
      description:
        'Create a bookmark for one book at a chapter position. Pass a locator from reader_read/reader_search, or book plus chapter. label defaults to the chapter title. The bookmark is saved immediately and returns an undoable receipt plus a notes refresh action id.',
      parameters: {
        book: { type: 'string', description: 'Book id or title; omit when locator is given.' },
        chapter: { type: 'string', description: 'Chapter id or title; omit when locator is given.' },
        locator: { type: 'string', description: 'bookId:chapterId:offset from reader_read or reader_search.' },
        offset: { type: 'number', description: '0-based character offset inside the chapter; must be a non-negative integer within the chapter; defaults to 0.' },
        label: { type: 'string', description: 'Bookmark label; defaults to the chapter title.' },
      },
      outputSchema: OUTPUT_SCHEMA,
      async execute(args, context) {
        const language = await api.language()
        if (!args?.locator && !args?.book) {
          throw new ReaderError('invalid-note', localized(language, '需要 book 或 locator', 'book or locator is required'))
        }
        const result = await api.note({
          action: 'add',
          kind: 'bookmark',
          book: args?.book,
          chapter: args?.chapter,
          locator: args?.locator,
          chapterOffset: args?.offset,
          note: args?.label,
          sessionId: context.sessionId,
        })
        const action = await api.queueRefresh({
          type: 'notesRefresh',
          bookId: result.bookId,
          dedupeKey: `notesRefresh:${result.bookId}`,
        })
        return {
          ...result,
          state: action.state,
          write: 'succeeded' as const,
          actionId: action.id,
          queued: action.state === 'queued',
          locator: result.source?.locator,
          jumpUrl: result.source?.jumpUrl,
          message: localized(language, '书签已保存，阅读器会在 1 秒内刷新。', 'Bookmark saved; the reader will refresh within a second.'),
        }
      },
    }),
    defineReaderTool({
      name: 'reader_notes',
      description:
        'Read LONG-FORM markdown notes (chapter, topic or whole-book documents) for one book, create a pending draft, or delete one when the user explicitly asks. Use it when the user asks to organize, write, append, expand, rewrite or delete a long note or document. index/read are read-only. create/write/append never save directly: they create a draft the user must review and apply in the Notes tab. delete removes the note file immediately; only do it on explicit request. Use write actions only when the user explicitly asks to write or edit a long note; never claim it was saved. Pass the final document itself as body/text: never embed status remarks such as "unsaved" or "pending confirmation" in the document; report that only in your reply.',
      parameters: {
        action: {
          type: 'string',
          required: true,
          enum: ['index', 'read', 'create', 'write', 'append', 'delete'],
          description: 'index/read read notes; create/write/append create a pending draft; delete removes an existing long note.',
        },
        book: { type: 'string', required: true, description: 'Book id or title from reader_books or reader_context.' },
        id: { type: 'string', description: 'Note id for read, write, append or delete.' },
        title: { type: 'string', description: 'Note title for create or rename.' },
        kind: { type: 'string', enum: ['book', 'topic'], description: 'create only; defaults to topic.' },
        body: { type: 'string', description: 'Full markdown body for create or write.' },
        text: { type: 'string', description: 'Text to append for append.' },
      },
      outputSchema: OUTPUT_SCHEMA,
      async execute(args, context) {
        const action = args?.action
        if (action === 'index' || action === 'read') return await api.noteFiles(args ?? {})
        const language = await api.language()
        if (action === 'delete') {
          const content = await api.noteFiles({ action: 'read', book: args?.book, id: args?.id })
          const result = await api.noteFiles({ ...args, action: 'remove' })
          if (!result.deleted) {
            throw new ReaderError('note-not-found', localized(language, '长笔记不存在', 'Long note not found'))
          }
          await api.receipt({
            type: 'longNote.delete',
            bookId: result.bookId,
            bookTitle: result.bookTitle,
            sessionId: context.sessionId,
            summary: localized(language, `删除长笔记：${content.note.title}`, `Deleted long note: ${content.note.title}`),
            undo: { kind: 'restoreNoteFile', bookId: result.bookId, note: content.note, body: content.body },
          })
          return { ...result, state: 'succeeded' as const, write: 'succeeded' as const }
        }
        if (action === 'create' || action === 'write' || action === 'append') {
          const target = action === 'create' ? undefined : args?.id
          const previous = target
            ? await api.noteFiles({ action: 'read', book: args?.book, id: target }).catch(() => null)
            : null
          // Only declared fields may reach the draft handler: spreading args would let an
          // undeclared noteId write another note than the one whose old body is restored.
          const result = await api.createDraft({
            action,
            book: args?.book,
            id: args?.id,
            title: args?.title,
            kind: args?.kind,
            body: args?.body,
            text: args?.text,
          })
          if (result.autoApplied && result.note?.id) {
            // Undo may delete a file only when the draft provably created a new note:
            // rewriting an existing note without its old body must never delete it.
            const created = result.draft.action === 'create' && !result.draft.noteId
            // 旧正文只能恢复实际写入的那篇笔记：草稿目标与读取目标不一致时不给恢复动作。
            const restore: ReaderUndo | undefined = previous?.note.id && previous.note.id === result.draft.noteId
              ? { kind: 'restoreNoteFile', bookId: result.draft.bookId, note: previous.note, body: previous.body }
              : undefined
            const undo: ReaderUndo | undefined = created
              ? { kind: 'deleteNoteFile', bookId: result.draft.bookId, noteId: result.note.id }
              : restore
            await api.receipt({
              type: 'longNote.write',
              bookId: result.draft.bookId,
              bookTitle: result.note.title,
              sessionId: context.sessionId,
              summary: localized(language, `自动应用长笔记：${result.note.title}`, `Auto-applied long note: ${result.note.title}`),
              ...(undo ? { undo } : {}),
            })
          }
          return {
            state: result.autoApplied ? 'succeeded' as const : 'accepted' as const,
            write: result.autoApplied ? 'succeeded' as const : 'accepted' as const,
            draft: {
              id: result.draft.id,
              action: result.draft.action,
              title: result.draft.title,
              noteId: result.draft.noteId ?? null,
              characters: result.draft.body.length,
            },
            applied: result.autoApplied === true,
            note: result.note ?? null,
            error: result.error,
            message: result.autoApplied
              ? localized(language, '笔记已自动应用。', 'Note applied automatically.')
              : result.error
                ? localized(
                  language,
                  `草稿已创建，但自动应用失败：${result.error}。请在长笔记页确认。`,
                  `Draft created, but auto-apply failed: ${result.error}. Review it in the long-notes tab.`,
                )
                : localized(language, '草稿已创建，等待用户在笔记面板确认。', 'Draft created; waiting for the user to review it in the notes panel.'),
          }
        }
        throw new ReaderError(
          'invalid-note-action',
          localized(language, `未知操作：${String(action)}`, `Unknown action: ${String(action)}`),
        )
      },
    }),
  ]
}
