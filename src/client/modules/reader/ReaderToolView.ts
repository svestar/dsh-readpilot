import { formatSize } from '../../lib/helpers.ts'
import { buildReaderResource } from './resource.ts'
import { pickSearchRows, searchRowTitle, type ReaderToolRow } from './search-tool-rows.ts'
import { searchTargetLabelKey } from '../notes/search-results.ts'
import { h } from '../../runtime.ts'
import type { SearchTarget, TextFn } from '../../lib/types.ts'

export interface ReaderBookSummary {
  id: string
  title: string
  format: string
  size: number
  progress: string
}

export interface ReaderBooksView {
  books: ReaderBookSummary[]
}

/** First-party tool views read the single text block of a settled result. */
export function readerToolResultText(block: any): string | null {
  if (!block || !Array.isArray(block.content) || block.content.length !== 1) return null
  const only = block.content[0]
  return only?.type === 'text' && typeof only.text === 'string' ? only.text : null
}

export function parseReaderBooksResult(text: string | null | undefined): ReaderBooksView | null {
  if (!text) return null
  let value: any
  try {
    value = JSON.parse(text)
  } catch {
    return null
  }
  if (!value || !Array.isArray(value.books)) return null
  const books = value.books
    .map((book: any): ReaderBookSummary => ({
      id: typeof book?.id === 'string' ? book.id : '',
      title: typeof book?.title === 'string' ? book.title : '',
      format: typeof book?.format === 'string' ? book.format : '',
      size: Number.isFinite(book?.size) ? Number(book.size) : 0,
      progress: typeof book?.progress?.chapterTitle === 'string' ? book.progress.chapterTitle : '',
    }))
    .filter((book: ReaderBookSummary) => book.title)
  return { books }
}

export interface ReaderSearchMatch {
  bookId: string
  bookTitle: string
  chapterId: string
  chapterTitle: string
  offset: number
  snippet: string
}

export interface ReaderSearchAnnotation {
  bookId: string
  bookTitle: string
  chapterId: string
  chapterTitle: string
  offset?: number
  snippet: string
  noteKind: string
}

export interface ReaderSearchNote {
  bookId: string
  bookTitle: string
  title: string
  noteKind: string
  snippet: string
}

export interface ReaderSearchMetadata {
  bookId: string
  bookTitle: string
  field: 'title' | 'author' | 'tag'
  value: string
}

export interface ReaderSearchView {
  matches: ReaderSearchMatch[]
  annotations: ReaderSearchAnnotation[]
  notes: ReaderSearchNote[]
  metadata: ReaderSearchMetadata[]
  truncated: boolean
}

export function parseReaderSearchResult(text: string | null | undefined): ReaderSearchView | null {
  if (!text) return null
  let value: any
  try {
    value = JSON.parse(text)
  } catch {
    return null
  }
  if (!value || !Array.isArray(value.matches)) return null
  const matches: ReaderSearchMatch[] = []
  const annotations: ReaderSearchAnnotation[] = []
  const notes: ReaderSearchNote[] = []
  const metadata: ReaderSearchMetadata[] = []
  for (const match of value.matches) {
    const kind = typeof match?.kind === 'string' ? match.kind : 'text'
    if (kind === 'annotation') {
      const bookId = typeof match?.bookId === 'string' ? match.bookId : ''
      const chapterId = typeof match?.chapterId === 'string' ? match.chapterId : ''
      const noteId = typeof match?.noteId === 'string' ? match.noteId : ''
      if (!bookId || !chapterId || !noteId) continue
      const rawOffset = match?.source?.location?.offset
      annotations.push({
        bookId,
        bookTitle: typeof match?.bookTitle === 'string' ? match.bookTitle : '',
        chapterId,
        chapterTitle: typeof match?.chapterTitle === 'string' ? match.chapterTitle : '',
        ...(Number.isFinite(rawOffset) ? { offset: Number(rawOffset) } : {}),
        snippet: typeof match?.snippet === 'string' ? match.snippet : '',
        noteKind: typeof match?.noteKind === 'string' ? match.noteKind : '',
      })
      continue
    }
    if (kind === 'note') {
      const bookId = typeof match?.bookId === 'string' ? match.bookId : ''
      const noteId = typeof match?.noteId === 'string' ? match.noteId : ''
      if (!bookId || !noteId) continue
      notes.push({
        bookId,
        bookTitle: typeof match?.bookTitle === 'string' ? match.bookTitle : '',
        title: typeof match?.title === 'string' ? match.title : '',
        noteKind: typeof match?.noteKind === 'string' ? match.noteKind : '',
        snippet: typeof match?.snippet === 'string' ? match.snippet : '',
      })
      continue
    }
    if (kind === 'metadata') {
      const bookId = typeof match?.bookId === 'string' ? match.bookId : ''
      const field = match?.field
      if (!bookId || (field !== 'title' && field !== 'author' && field !== 'tag')) continue
      metadata.push({
        bookId,
        bookTitle: typeof match?.bookTitle === 'string' ? match.bookTitle : '',
        field,
        value: typeof match?.value === 'string' ? match.value : '',
      })
      continue
    }
    const textMatch: ReaderSearchMatch = {
      bookId: typeof match?.bookId === 'string' ? match.bookId : '',
      bookTitle: typeof match?.bookTitle === 'string' ? match.bookTitle : '',
      chapterId: typeof match?.chapterId === 'string' ? match.chapterId : '',
      chapterTitle: typeof match?.chapterTitle === 'string' ? match.chapterTitle : '',
      offset: Number.isFinite(match?.offset) ? Number(match.offset) : 0,
      snippet: typeof match?.snippet === 'string' ? match.snippet : '',
    }
    if (textMatch.bookId && textMatch.chapterId) matches.push(textMatch)
  }
  return { matches, annotations, notes, metadata, truncated: value.truncated === true }
}

export function ReaderSearchToolView({ t, phase, block, onOpen }: {
  t: TextFn
  phase?: string
  block?: any
  onOpen?: (address: string) => void
}) {
  if (phase !== 'result') {
    return h('div', { className: 'dsh-readpilot-tool-card' },
      h('div', { className: 'dsh-readpilot-tool-card-pending' }, t('loading')))
  }
  const text = readerToolResultText(block)
  if (!text) return null
  const data = parseReaderSearchResult(text)
  if (!data) {
    return h('pre', { className: 'dsh-readpilot-tool-card-raw' }, text.slice(0, 4000))
  }
  const textRows = data.matches.map((match, index) => ({
    key: `text:${match.bookId}:${match.chapterId}:${match.offset}:${index}`,
    index,
    target: 'text' as const,
    title: searchRowTitle(t, 'text', match),
    snippet: match.snippet,
    address: buildReaderResource(match.bookId, match.chapterId, match.offset),
  }))
  const annotationRows = data.annotations.map((annotation, index) => ({
    key: `annotation:${annotation.bookId}:${annotation.chapterId}:${index}`,
    index,
    target: 'annotations' as const,
    title: searchRowTitle(t, 'annotation', annotation),
    snippet: annotation.snippet,
    address: annotation.offset === undefined
      ? undefined
      : buildReaderResource(annotation.bookId, annotation.chapterId, annotation.offset),
  }))
  const noteRows = data.notes.map((note, index) => ({
    key: `note:${note.bookId}:${index}`,
    index,
    target: 'notes' as const,
    title: searchRowTitle(t, 'note', note),
    snippet: note.snippet,
    address: undefined,
  }))
  const metadataRows = data.metadata.map((entry, index) => ({
    key: `metadata:${entry.bookId}:${entry.field}:${index}`,
    index,
    target: 'metadata' as const,
    title: searchRowTitle(t, 'metadata', entry),
    snippet: entry.value,
    address: undefined,
  }))
  const allGroups: Array<{ target: SearchTarget; rows: ReaderToolRow[] }> = [
    { target: 'text', rows: textRows },
    { target: 'annotations', rows: annotationRows },
    { target: 'notes', rows: noteRows },
    { target: 'metadata', rows: metadataRows },
  ]
  const groups = allGroups.filter(group => group.rows.length > 0)
  const total = groups.reduce((sum, group) => sum + group.rows.length, 0)
  const rows = pickSearchRows(groups, 6)
  const counts = groups
    .map(group => `${t(searchTargetLabelKey(group.target))} ${group.rows.length}`)
    .join(' · ')
  return h('div', { className: 'dsh-readpilot-tool-card' },
    h('div', { className: 'dsh-readpilot-tool-card-title' },
      `${t('search')} · ${counts || 0}${data.truncated ? '…' : ''}`),
    h('div', { className: 'dsh-readpilot-tool-card-list' },
      rows.map(row => h('div', {
        key: row.key,
        className: 'dsh-readpilot-tool-card-match',
      },
      h('div', { className: 'dsh-readpilot-tool-card-main' },
        h('div', { className: 'dsh-readpilot-tool-card-name' }, row.title),
        h('div', { className: 'dsh-readpilot-tool-card-snippet' }, row.snippet)),
      onOpen && row.address
        ? h('button', {
          type: 'button',
          className: 'dsh-readpilot-tool-card-open',
          onClick: () => onOpen(row.address as string),
        }, t('jump'))
        : null))),
    total > rows.length
      ? h('div', { className: 'dsh-readpilot-tool-card-more' }, `+${total - rows.length}`)
      : null)
}

export interface ReaderOpenView {
  bookId: string
  title: string
  author: string
  toc: Array<{ id: string; title: string }>
  tocTruncated: boolean
}

export function parseReaderOpenResult(text: string | null | undefined): ReaderOpenView | null {
  if (!text) return null
  let value: any
  try {
    value = JSON.parse(text)
  } catch {
    return null
  }
  if (!value || typeof value.bookId !== 'string' || !Array.isArray(value.toc)) return null
  return {
    bookId: value.bookId,
    title: typeof value.title === 'string' ? value.title : '',
    author: typeof value.author === 'string' ? value.author : '',
    toc: value.toc
      .filter((item: any) => typeof item?.id === 'string' && typeof item?.title === 'string')
      .map((item: any) => ({ id: item.id, title: item.title })),
    tocTruncated: value.tocTruncated === true,
  }
}

export function ReaderOpenToolView({ t, phase, block, onOpen }: {
  t: TextFn
  phase?: string
  block?: any
  onOpen?: (address: string) => void
}) {
  if (phase !== 'result') {
    return h('div', { className: 'dsh-readpilot-tool-card' },
      h('div', { className: 'dsh-readpilot-tool-card-pending' }, t('loading')))
  }
  const text = readerToolResultText(block)
  if (!text) return null
  const data = parseReaderOpenResult(text)
  if (!data) {
    return h('pre', { className: 'dsh-readpilot-tool-card-raw' }, text.slice(0, 4000))
  }
  return h('div', { className: 'dsh-readpilot-tool-card' },
    h('div', { className: 'dsh-readpilot-tool-card-match' },
      h('div', { className: 'dsh-readpilot-tool-card-main' },
        h('div', { className: 'dsh-readpilot-tool-card-name' }, data.title || data.bookId),
        h('div', { className: 'dsh-readpilot-tool-card-snippet' },
          [data.author, `${data.toc.length}${data.tocTruncated ? '+' : ''}`].filter(Boolean).join(' · '))),
      onOpen
        ? h('button', {
          type: 'button',
          className: 'dsh-readpilot-tool-card-open',
          onClick: () => onOpen(buildReaderResource(data.bookId, data.toc[0]?.id)),
        }, t('jump'))
        : null),
    data.toc.length > 0
      ? h('div', { className: 'dsh-readpilot-tool-card-list' },
        data.toc.slice(0, 6).map((chapter, index) => h('div', {
          key: `${chapter.id}:${index}`,
          className: 'dsh-readpilot-tool-card-row',
        },
        h('span', { className: 'dsh-readpilot-tool-card-name', title: chapter.title }, chapter.title))))
      : null,
    data.toc.length > 6
      ? h('div', { className: 'dsh-readpilot-tool-card-more' }, `+${data.toc.length - 6}`)
      : null)
}

export function ReaderBooksToolView({ t, phase, block }: { t: TextFn; phase?: string; block?: any }) {
  if (phase !== 'result') {
    return h('div', { className: 'dsh-readpilot-tool-card' },
      h('div', { className: 'dsh-readpilot-tool-card-pending' }, t('loading')))
  }
  const text = readerToolResultText(block)
  if (!text) return null
  const data = parseReaderBooksResult(text)
  if (!data) {
    return h('pre', { className: 'dsh-readpilot-tool-card-raw' }, text.slice(0, 4000))
  }
  return h('div', { className: 'dsh-readpilot-tool-card' },
    h('div', { className: 'dsh-readpilot-tool-card-title' }, `${t('library')} · ${data.books.length}`),
    h('div', { className: 'dsh-readpilot-tool-card-list' },
      data.books.slice(0, 8).map((book, index) => h('div', {
        key: `${book.id}:${index}`,
        className: 'dsh-readpilot-tool-card-row',
      },
      h('span', { className: 'dsh-readpilot-tool-card-name', title: book.title }, book.title),
      h('span', { className: 'dsh-readpilot-tool-card-meta' },
        [book.format.toUpperCase(), book.size ? formatSize(book.size) : '', book.progress].filter(Boolean).join(' · '))))),
    data.books.length > 8
      ? h('div', { className: 'dsh-readpilot-tool-card-more' }, `+${data.books.length - 8}`)
      : null)
}
