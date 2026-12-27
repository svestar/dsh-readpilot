import { React } from '../../runtime.ts'
import { readPaletteId, readReflowBooks, reflowEnabledFor, resolveReaderPalette } from '../../lib/preferences.ts'
import { parseReaderResource } from '../reader/resource.ts'
import { selectionAnchor, selectionTouchesTranslation } from '../markdown/render.ts'
import { offsetInChapter } from '../reader/anchor.ts'
import { currentReaderScreen, openProgressTarget, pdfPageFromProgress, visualForChapter } from '../reader/screen.ts'
import { chapterFractionForOffset, clearSidebarProgressIntent, markSidebarProgressIntent, sidebarModeFor } from './navigation.ts'
import type { SidebarProgressIntent } from './navigation.ts'
import type { SidebarBook, SidebarMode } from './navigation.ts'
import type { ReadingAnchor } from '../reader/paging.ts'
import type { BookDetail, CallRpc, Screen, SelectTarget, TextFn, Visual } from '../../lib/types.ts'

interface SidebarResourceOptions {
  call: CallRpc
  t: TextFn
  sessionId?: string
  /** 原版 PDF 显式跳章后由侧栏阅读器同步视觉页。 */
  visualRef?: { current: { mode: SidebarMode; setVisual: (value: Visual | null | ((previous: Visual | null) => Visual | null)) => void } | null }
  useTabInfo?: () => {
    tab?: {
      contentId?: string
      navigation?: { revision?: number; params?: { address?: string } }
    }
  } | null
}

function withProgress(detail: BookDetail, progress: BookDetail['progress'] | undefined): BookDetail {
  return progress === undefined ? detail : { ...detail, progress }
}

export function useSidebarResource({ call, t, sessionId, visualRef, useTabInfo }: SidebarResourceOptions) {
  const tab = useTabInfo ? useTabInfo() : null
  const revision = tab?.tab?.navigation?.revision ?? 0
  const resourceAddress = tab?.tab?.contentId
    || tab?.tab?.navigation?.params?.address
    || ''
  const [book, setBook] = React.useState<SidebarBook | null>(null)
  const [screen, setScreen] = React.useState<Screen>({ kind: 'library' })
  const [mode, setMode] = React.useState<SidebarMode>('text')
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState('')
  const [progressWarning, setProgressWarning] = React.useState('')
  const [anchor, setAnchor] = React.useState<ReadingAnchor | null>(null)
  const [selection, setSelection] = React.useState<any>(null)
  const anchorTokenRef = React.useRef(0)
  const chapterTokenRef = React.useRef(0)
  const loadedSessionRef = React.useRef<{ sessionId?: string; bookId: string } | null>(null)
  // 响应返回时按最新 screen 判断书籍，避免回调闭包里的旧 screen。
  const screenRef = React.useRef(screen); screenRef.current = screen
  // 只有用户在侧栏里真的翻页或跳转后才允许写进度；按会话被动打开时保持 false。
  const progressIntentRef = React.useRef<SidebarProgressIntent>({ token: 0, pending: false })
  const pendingBlockRef = React.useRef<{ chapterId: string; blockIndex: number; blockOffset: number } | null>(null)
  const detailRef = React.useRef<{ bookId: string; detail: BookDetail } | null>(null)

  // 同一本书已由主阅读器或本侧栏加载过时复用详情，重新跟随会话或导航刷新不再调用完整 open。
  const cachedDetail = React.useCallback((bookId: string): BookDetail | null => {
    if (detailRef.current?.bookId === bookId) return detailRef.current.detail
    const current = currentReaderScreen()
    if (current.kind === 'book' && current.detail.book.id === bookId) {
      detailRef.current = { bookId, detail: current.detail }
      return current.detail
    }
    return null
  }, [])

  /** 复用详情只缓存静态内容；阅读进度从轻量接口取最新值，失败时回退已有进度。 */
  const latestProgress = React.useCallback(async (bookId: string): Promise<BookDetail['progress'] | undefined> => {
    try {
      const latest = await call('readingProgress', { bookId })
      return latest && typeof latest === 'object' ? latest as BookDetail['progress'] : null
    } catch {
      return undefined
    }
  }, [call])

  const palette = resolveReaderPalette(readPaletteId())
  const contentRef = React.useRef<HTMLDivElement | null>(null)
  const rootRef = React.useRef<HTMLDivElement | null>(null)
  const visualBookRef = React.useRef('')

  const selectChapter = React.useCallback(async (bookId: string, chapterId: string, target?: SelectTarget) => {
    const token = ++chapterTokenRef.current
    const intentToken = progressIntentRef.current.token
    try {
      const content = await call('chapter', { bookId, chapterId })
      if (token !== chapterTokenRef.current) return false
      const current = screenRef.current
      if (current.kind !== 'book' || current.detail.book.id !== bookId) return false
      const hasBlockTarget = Number.isInteger(target?.blockIndex)
      pendingBlockRef.current = hasBlockTarget
        ? {
          chapterId: content.chapterId,
          blockIndex: target!.blockIndex!,
          blockOffset: Number.isInteger(target?.blockOffset) ? target!.blockOffset! : 0,
        }
        : null
      const offset = hasBlockTarget && Number.isInteger(target?.blockOffset)
        ? offsetInChapter(content.blocks, target!.blockIndex!, target!.blockOffset!)
        : typeof target?.offset === 'number' ? target.offset : null
      const fraction = chapterFractionForOffset(content.blocks, offset)
      setAnchor(fraction !== null
        ? { chapterId, fraction, token: ++anchorTokenRef.current }
        : null)
      setScreen(previous => previous.kind === 'book' && previous.detail.book.id === bookId ? { ...previous, content } : previous)
      const visual = visualRef?.current
      if (visual?.mode === 'original' && current.detail.book.format === 'pdf') {
        const page = current.detail.toc.find(item => item.id === chapterId)?.page
        if (Number.isInteger(page)) {
          visual.setVisual(previous => previous?.kind === 'pdf' && previous.page !== page
            ? { ...previous, page: page! }
            : previous)
        }
      }
      return true
    } catch (cause) {
      const intent = progressIntentRef.current
      if (intent.pending && intent.token === intentToken) clearSidebarProgressIntent(intent)
      if (token !== chapterTokenRef.current) return false
      pendingBlockRef.current = null
      setError(`${t('loadFailed')}：${cause instanceof Error ? cause.message : String(cause)}`)
      return false
    }
  }, [call, t, visualRef, progressIntentRef])

  React.useEffect(() => {
    const resource = parseReaderResource(resourceAddress)
    if (!sessionId && !resource) {
      setBook(null)
      setScreen({ kind: 'library' })
      setLoading(false)
      setError('')
      setProgressWarning('')
      clearSidebarProgressIntent(progressIntentRef.current)
      return
    }
    let cancelled = false
    let followedBookId: string | undefined
    const pendingAtStart = progressIntentRef.current.pending ? progressIntentRef.current.target?.bookId : undefined
    const navigation = progressIntentRef.current.navigation ?? 0
    const navigated = () => (progressIntentRef.current.navigation ?? 0) !== navigation
    setLoading(true)
    setError('')
    // 带地址打开是用户显式跳转；按会话打开只是跟随主阅读器位置，不得回写进度。
    if (resource) {
      loadedSessionRef.current = null
      markSidebarProgressIntent(progressIntentRef.current, {
        bookId: resource.bookId,
        chapterId: resource.chapterId ?? '',
      })
    }
    const attemptToken = progressIntentRef.current.token
    const cancelAttempt = () => {
      const intent = progressIntentRef.current
      if (resource && intent.pending && intent.token === attemptToken) clearSidebarProgressIntent(intent)
    }
    void (async () => {
      if (resource) {
        const cached = cachedDetail(resource.bookId)
        const base: BookDetail = cached ?? await call('open', { bookId: resource.bookId })
        if (cancelled) return
        if (!cached) detailRef.current = { bookId: resource.bookId, detail: base }
        const fresh = cached ? await latestProgress(resource.bookId) : undefined
        if (cancelled) return
        const detail = withProgress(base, fresh)
        if (!detail.supported) throw new Error(t('unsupported'))
        const addressTarget = detail.toc.find((item: any) => item.id === resource.chapterId)
        const opened = openProgressTarget(detail)
        const target = addressTarget ?? opened.target
        const unresolved = !addressTarget && opened.unresolved
        if (!target) throw new Error(t('unsupported'))
        setProgressWarning(unresolved ? t('progressChapterMissing') : '')
        // 扫描版目录只有一项，章节就是整本书；仍按保存百分比还原页码。
        const explicitChapter = Boolean(addressTarget) && !detail.scanOnly
        const targetPage = detail.book.format === 'pdf'
          ? ((!explicitChapter && !unresolved ? pdfPageFromProgress(detail.progress?.percent, detail.pageCount) : null)
            ?? (Number.isInteger(target.page) ? target.page : undefined))
          : undefined
        // 显式章节目标优先：屏幕上的进度快照不再参与视觉页码推导。
        const screenDetail = explicitChapter ? { ...detail, progress: null } : detail
        if (detail.scanOnly) {
          setBook({ bookId: resource.bookId, title: detail.book.title, format: detail.book.format })
          setMode('original')
          setAnchor(null)
          markSidebarProgressIntent(progressIntentRef.current, {
            bookId: resource.bookId,
            chapterId: target.id,
            ...(targetPage !== undefined ? { page: targetPage } : {}),
          })
          setScreen({
            kind: 'book',
            detail: screenDetail,
            content: { chapterId: target.id, title: target.title, blocks: [], locator: `${resource.bookId}:${target.id}:0` },
          })
          return
        }
        const content = await call('chapter', { bookId: resource.bookId, chapterId: target.id })
        if (cancelled) return
        setBook({ bookId: resource.bookId, title: detail.book.title, format: detail.book.format })
        const mode = sidebarModeFor(
          reflowEnabledFor(readReflowBooks(), resource.bookId, detail.book.format),
          Boolean(detail.scanOnly),
        )
        setMode(mode)
        // 切换资源时先同步视觉状态：原版显式章对齐页面，非原版则清掉旧 PDF visual，
        // 避免提交后的 visual 同步 effect 仍按旧页回拉章节。
        const currentScreen = screenRef.current
        if (mode === 'original' && detail.book.format === 'pdf' && Number.isInteger(targetPage)) {
          if (currentScreen.kind === 'book' && currentScreen.detail.book.id === resource.bookId) {
            const visual = visualRef?.current
            visual?.setVisual(previous => previous?.kind === 'pdf' && previous.page !== targetPage
              ? { ...previous, page: targetPage! }
              : previous)
          }
        } else if (mode !== 'original') {
          visualRef?.current?.setVisual(previous => previous === null ? previous : null)
        }
        markSidebarProgressIntent(progressIntentRef.current, {
          bookId: resource.bookId,
          chapterId: target.id,
          ...(mode === 'original' && targetPage !== undefined ? { page: targetPage } : {}),
        })
        const offset = typeof resource.offset === 'number' ? resource.offset : null
        const savedFraction = !unresolved && !resource.chapterId && target.id === detail.progress?.chapterId
          ? detail.progress?.chapterFraction
          : undefined
        const fraction = offset !== null
          ? chapterFractionForOffset(content.blocks, offset)
          : typeof savedFraction === 'number' && Number.isFinite(savedFraction)
            ? Math.max(0, Math.min(1, savedFraction))
            : null
        setAnchor(fraction !== null
          ? { chapterId: target.id, fraction, token: ++anchorTokenRef.current }
          : null)
        setScreen({ kind: 'book', detail: screenDetail, content })
        return
      }
      if (!sessionId) return
      const found = await call('sessionBook', { sessionId }) as (SidebarBook & {
        progress?: { chapterId?: string; chapterFraction?: number } | null
      }) | null
      if (cancelled || navigated()) return
      if (!found) {
        loadedSessionRef.current = null
        setBook(null)
        setScreen({ kind: 'library' })
        return
      }
      followedBookId = found.bookId
      // 用户已有待写导航（含等待期间刚被清掉）时，这次会话跟随不得覆盖其目标。
      const pending = progressIntentRef.current
      if (pendingAtStart === found.bookId
        || (pending.pending && pending.target?.bookId === found.bookId)) return
      const nextMode = sidebarModeFor(reflowEnabledFor(readReflowBooks(), found.bookId, found.format), false)
      const cached = cachedDetail(found.bookId)
      const base: BookDetail = cached ?? await call('open', { bookId: found.bookId })
      if (cancelled || navigated()) return
      if (!cached) detailRef.current = { bookId: found.bookId, detail: base }
      // 缓存未命中时 open 刚取到的进度更新；缓存命中时用会话/轻量接口的最新进度，不沿用旧详情。
      let liveProgress = base.progress
      if (cached) {
        if (found.progress !== undefined) liveProgress = found.progress
        else {
          const fresh = await latestProgress(found.bookId)
          if (cancelled || navigated()) return
          if (fresh !== undefined) liveProgress = fresh
        }
      }
      const detail = withProgress(base, liveProgress)
      if (!detail.supported) throw new Error(t('unsupported'))
      const progress = detail.progress
      const opened = openProgressTarget(detail)
      const target = opened.target
      if (!target) throw new Error(t('unsupported'))
      setProgressWarning(opened.unresolved ? t('progressChapterMissing') : '')
      if (detail.scanOnly) {
        setBook(found)
        setMode('original')
        if (nextMode !== 'original') visualRef?.current?.setVisual(previous => previous === null ? previous : null)
        loadedSessionRef.current = { sessionId, bookId: found.bookId }
        setAnchor(null)
        setScreen({
          kind: 'book',
          detail,
          content: { chapterId: target.id, title: target.title, blocks: [], locator: `${found.bookId}:${target.id}:0` },
        })
        return
      }
      const content = await call('chapter', { bookId: found.bookId, chapterId: target.id })
      if (cancelled || navigated()) return
      setBook(found); setMode(nextMode)
      loadedSessionRef.current = { sessionId, bookId: found.bookId }
      if (nextMode !== 'original') visualRef?.current?.setVisual(previous => previous === null ? previous : null)
      if (nextMode === 'original' && detail.book.format === 'pdf') {
        const nextVisual = visualForChapter(detail, target.id, false, detail.progress)
        if (nextVisual?.kind === 'pdf') {
          visualRef?.current?.setVisual(previous => previous?.kind === 'pdf' && previous.page !== nextVisual.page
            ? { ...previous, page: nextVisual.page }
            : previous)
        }
      }
      const fraction = !opened.unresolved && progress?.chapterId === target.id ? progress?.chapterFraction : undefined
      setAnchor(typeof fraction === 'number' && Number.isFinite(fraction)
        ? { chapterId: target.id, fraction: Math.max(0, Math.min(1, fraction)), token: ++anchorTokenRef.current }
        : null)
      setScreen({ kind: 'book', detail, content })
    })().catch((cause: unknown) => {
      if (cancelled) return
      if (!resource) {
        if (navigated()) return
        const pending = progressIntentRef.current
        const loaded = loadedSessionRef.current
        const attemptedBook = followedBookId
          ?? (loaded && loaded.sessionId === sessionId ? loaded.bookId : undefined)
        if (attemptedBook !== undefined && (pendingAtStart === attemptedBook
          || (pending.pending && pending.target?.bookId === attemptedBook))) return
      }
      cancelAttempt()
      setError(`${t('loadFailed')}：${cause instanceof Error ? cause.message : String(cause)}`)
    }).finally(() => {
      if (!cancelled) setLoading(false)
    })
    return () => {
      cancelled = true
      cancelAttempt()
    }
  }, [call, cachedDetail, latestProgress, resourceAddress, revision, sessionId, t])
  React.useEffect(() => () => { chapterTokenRef.current += 1 }, [resourceAddress, sessionId])

  const captureSelection = React.useCallback((target: EventTarget | null) => {
    const targetElement = target instanceof Element ? target : null
    if (targetElement?.closest('.dsh-readpilot-selection, [role="dialog"]')) return
    const root = rootRef.current
    const active = window.getSelection()
    if (!root || !active || active.isCollapsed || active.rangeCount === 0) return
    const range = active.getRangeAt(0)
    if (!root.contains(range.commonAncestorContainer)) return
    const text = active.toString().trim()
    if (!text) return
    const rect = range.getBoundingClientRect()
    const node = range.startContainer.nodeType === 1
      ? range.startContainer as Element
      : range.startContainer.parentElement
    let blockIndex: number | null = null
    let offset = 0
    const container = contentRef.current
    const translated = container ? selectionTouchesTranslation(range, container) : false
    if (container?.contains(range.commonAncestorContainer)) {
      const anchor = selectionAnchor(range, container)
      if (anchor) {
        blockIndex = anchor.blockIndex
        offset = anchor.offset
      }
    } else if (node?.closest?.('.dsh-readpilot-pdf-text')) {
      const span = node?.closest?.('[data-offset]') as HTMLElement | null
      if (span) {
        const raw = active.toString()
        const leading = raw.length - raw.trimStart().length
        const before = range.cloneRange()
        before.selectNodeContents(span)
        before.setEnd(range.startContainer, range.startOffset)
        blockIndex = 0
        offset = (Number(span.getAttribute('data-offset')) || 0) + before.toString().length + leading
      }
    }
    if (blockIndex === null && container) {
      const translation = node?.closest?.('[data-translation-index]') as HTMLElement | null
      if (translation) {
        const index = Number(translation.getAttribute('data-translation-index'))
        if (Number.isInteger(index) && index >= 0) blockIndex = index
      }
    }
    if (blockIndex === null) return
    setSelection({
      text: text.slice(0, 2000),
      x: Math.min(Math.max(rect.left + rect.width / 2, 120), window.innerWidth - 120),
      y: rect.top,
      blockIndex,
      offset,
      translated,
    })
  }, [])

  React.useEffect(() => {
    const onUp = (event: MouseEvent) => {
      window.setTimeout(() => captureSelection(event.target), 10)
    }
    document.addEventListener('mouseup', onUp)
    return () => document.removeEventListener('mouseup', onUp)
  }, [captureSelection])

  return {
    book, screen, setScreen, mode, setMode, loading, error, setError,
    progressWarning, anchor, setAnchor, selection, setSelection,
    anchorTokenRef, progressIntentRef, pendingBlockRef, palette,
    contentRef, rootRef, visualBookRef, selectChapter,
  }
}
