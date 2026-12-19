import { React } from '../../runtime.ts'
import { messageOf, pdfChapterIdForPage } from '../../lib/helpers.ts'
import { pageStep } from './paging.ts'
import type { PageLayout, ReadingAnchor, ReaderMode } from './paging.ts'
import { useEpubPaging } from './use-epub-paging.ts'
import { pdfViewport, subscribePdfViewport } from './pdf-viewport.ts'
import { adaptivePdfScale, bookContentVersion, clampPdfScale, pdfPageUrl, readPdfScale, savePdfScale } from './screen.ts'
import type { ReaderPalette } from '../../lib/preferences.ts'
import type { StateSetter } from '../../runtime.ts'
import type { CallRpc, PageView, Screen, Selection, SelectChapter, TextFn, Visual } from '../../lib/types.ts'

interface VisualOptions {
  call: CallRpc
  t: TextFn
  screen: Screen
  palette: ReaderPalette
  setSelection: StateSetter<Selection | null>
  selectChapter: SelectChapter
  readingMode?: ReaderMode
  layout?: PageLayout
  anchor?: ReadingAnchor | null
}

/** 页面原始尺寸（scale=1）缓存：预取与正式加载共用同一份请求，失败即丢弃以便重试。 */
type SizeCache = Map<string, Promise<PageView>>

function sizeKey(bookId: string, version: string, page: number): string {
  return `${bookId}\u0000${version}\u0000${page}`
}

/** 尺寸请求只给原始视口；按最终缩放换算后取整，文本项到达时不再改尺寸，避免页面重排。 */
function sizedView(size: PageView, scale: number): PageView {
  return {
    width: Math.ceil(size.width * scale),
    height: Math.ceil(size.height * scale),
    pageCount: size.pageCount,
    textItems: [],
  }
}

export function useVisual({
  call,
  t,
  screen,
  palette,
  setSelection,
  selectChapter,
  readingMode = 'paged',
  layout = 'single',
  anchor,
}: VisualOptions) {
  const [visual, setVisual] = React.useState<Visual | null>(null)
  const [pageView, setPageView] = React.useState<PageView | null>(null)
  const [pageViews, setPageViews] = React.useState<PageView[]>([])
  const [loadedView, setLoadedView] = React.useState<{ bookId: string; page: number } | null>(null)
  const [pdfPageCount, setPdfPageCount] = React.useState(0)
  const [pageInput, setPageInput] = React.useState('1')
  const [visualLoading, setVisualLoading] = React.useState(false)
  const [visualError, setVisualError] = React.useState('')
  const [viewportTick, setViewportTick] = React.useState(0)
  const sizeCacheRef = React.useRef<SizeCache | null>(null)
  const prefetchedRef = React.useRef<Set<string> | null>(null)
  const bookKey = screen.kind === 'book' ? `${screen.detail.book.id}\u0000${bookContentVersion(screen.detail.book)}` : ''
  const decidedScaleRef = React.useRef<{ bookKey: string; scale: number } | null>(null)

  const activeChapterId = screen.kind === 'book'
    ? (visual?.kind === 'pdf'
      ? screen.detail.toc.find(item => item.page === visual.page)?.id ?? screen.content.chapterId
      : screen.content.chapterId)
    : ''

  React.useEffect(() => {
    sizeCacheRef.current = null
    prefetchedRef.current = null
  }, [bookKey])

  React.useEffect(() => {
    if (!visual || visual.kind !== 'pdf' || screen.kind !== 'book') {
      setPageView(null)
      setPageViews([])
      setPdfPageCount(0)
      setLoadedView(null)
      return
    }
    let cancelled = false
    let rescaling = false
    setVisualLoading(true)
    setVisualError('')
    const bookId = screen.detail.book.id
    const version = bookContentVersion(screen.detail.book)
    const page = visual.page
    const step = pageStep(layout)
    const double = layout === 'double'
    const cache = sizeCacheRef.current ?? new Map<string, Promise<PageView>>()
    sizeCacheRef.current = cache
    const prefetched = prefetchedRef.current ?? new Set<string>()
    prefetchedRef.current = prefetched

    const pageSize = (target: number): Promise<PageView> => {
      const key = sizeKey(bookId, version, target)
      const hit = cache.get(key)
      if (hit) return hit
      const value = call('pageView', { bookId, page: target, scale: 1, textItems: false })
      cache.set(key, value)
      void value.catch(() => {
        if (cache.get(key) === value) cache.delete(key)
      })
      return value
    }

    const pruneSizes = (from: number, to: number) => {
      for (const key of [...cache.keys()]) {
        const [id, keyVersion, target] = key.split('\u0000')
        if (id !== bookId || keyVersion !== version || Number(target) < from || Number(target) > to) {
          cache.delete(key)
        }
      }
    }

    const warmImage = (url: string) => {
      if (typeof Image !== 'function' || prefetched.has(url)) return
      prefetched.add(url)
      const image = new Image()
      image.onerror = () => {
        prefetched.delete(url)
      }
      image.src = url
    }

    const resolveScale = (size: PageView): number => {
      const stored = readPdfScale()
      if (stored !== null) return stored
      const decided = decidedScaleRef.current
      if (decided && decided.bookKey === bookKey) return decided.scale
      const box = pdfViewport()
      if (!(box.width > 0)) return visual.scale
      const scale = adaptivePdfScale(box, size)
      decidedScaleRef.current = { bookKey, scale }
      return scale
    }

    const loadTextItems = async (target: number, scale: number, index: number) => {
      const full = await call('pageView', { bookId, page: target, scale })
      if (cancelled) return
      setPageViews(previous => previous.map((view, slot) => slot === index
        ? { ...view, textItems: full.textItems }
        : view))
      if (index === 0) {
        setPageView(previous => previous ? { ...previous, textItems: full.textItems } : previous)
      }
    }

    const load = async () => {
      const first = await pageSize(page)
      if (cancelled) return
      const scale = resolveScale(first)
      if (scale !== visual.scale) {
        // 缩放变了就按新缩放重跑，避免用旧缩放白发一次图片与文本请求。
        rescaling = true
        setVisual(previous => previous?.kind === 'pdf' ? { ...previous, scale } : previous)
        return
      }
      const slots = double && page < first.pageCount
        ? [first, await pageSize(page + 1)]
        : [first]
      if (cancelled) return
      const views = slots.map(size => sizedView(size, scale))
      setPageViews(views)
      setPageView(views[0])
      setPdfPageCount(first.pageCount)
      setPageInput(String(page))
      setLoadedView({ bookId, page })
      setVisualLoading(false)
      pruneSizes(page, page + step * 2)
      // 页面已可显示就开始预取下一页，不等本页文本项。
      for (let next = page + step; next < page + step * 2 && next <= first.pageCount; next += 1) {
        void pageSize(next)
          .then(() => {
            if (!cancelled) warmImage(pdfPageUrl(bookId, next, scale, version))
          })
          // 预取失败不影响当前页：翻到那一页时再按需请求。
          .catch(() => {})
      }
      await Promise.all(views.map((_, index) => loadTextItems(page + index, scale, index)))
    }
    void load()
      .catch((cause: unknown) => {
        if (cancelled) return
        setPageView(null)
        setPageViews([])
        setPdfPageCount(0)
        setLoadedView(null)
        setVisualError(`${t('loadFailed')}${t('errorSeparator')}${messageOf(cause, t)}`)
      })
      .finally(() => {
        if (!cancelled && !rescaling) setVisualLoading(false)
      })
    return () => { cancelled = true }
  }, [call, layout, screen, t, visual, viewportTick])

  // 面板恢复时容器尺寸可能晚于首次取尺寸；只等第一次，测到后重跑加载换成自适应缩放。
  React.useEffect(() => {
    if (visual?.kind !== 'pdf' || screen.kind !== 'book') return
    if (readPdfScale() !== null || decidedScaleRef.current?.bookKey === bookKey) return
    if (pdfViewport().width > 0) return
    return subscribePdfViewport(box => {
      if (box.width > 0) setViewportTick(tick => tick + 1)
    })
  }, [screen, visual?.kind, viewportTick])

  React.useEffect(() => {
    if (screen.kind !== 'book' || visual?.kind !== 'pdf' || !pageView) return
    if (!activeChapterId || activeChapterId === screen.content.chapterId) return
    void selectChapter(screen.detail.book.id, activeChapterId)
  }, [activeChapterId, pageView, screen, selectChapter, visual?.kind])

  // 页数未返回时不按假定的 1 页截断，目录和页码跳转仍跳到目标页，待 pageView 到达后校正。
  const detailPageCount = screen.kind === 'book' ? screen.detail.pageCount ?? 0 : 0
  const goPdfPage = React.useCallback((next: number) => {
    const pageCount = pdfPageCount || pageView?.pageCount || detailPageCount
    const target = Math.max(1, next)
    const page = pageCount > 0 ? Math.min(target, pageCount) : target
    setVisual(previous => previous?.kind === 'pdf' && previous.page !== page
      ? { ...previous, page }
      : previous)
  }, [detailPageCount, pageView, pdfPageCount])

  const stepPdfPage = React.useCallback((delta: number) => {
    if (!Number.isFinite(delta) || delta === 0) return
    const pageCount = pdfPageCount || pageView?.pageCount || detailPageCount
    setVisual(previous => {
      if (previous?.kind !== 'pdf') return previous
      const raw = Math.max(1, previous.page + delta * pageStep(layout))
      const page = pageCount > 0 ? Math.min(raw, pageCount) : raw
      return page === previous.page ? previous : { ...previous, page }
    })
  }, [detailPageCount, layout, pageView, pdfPageCount])

  const zoomPdf = React.useCallback((delta: number) => {
    if (visual?.kind !== 'pdf') return
    const scale = clampPdfScale(visual.scale + delta)
    if (scale === visual.scale) return
    // 手动缩放写进偏好，之后不再被自适应覆盖。
    savePdfScale(scale)
    setVisual(previous => previous?.kind === 'pdf' ? { ...previous, scale } : previous)
  }, [visual])

  const onPdfMouseUp = React.useCallback((pageIndex = 0) => {
    const active = window.getSelection()
    if (!active || active.isCollapsed || active.rangeCount === 0) return
    const range = active.getRangeAt(0)
    const node = range.startContainer.nodeType === 1
      ? range.startContainer as Element
      : range.startContainer.parentElement
    const span = node?.closest?.('[data-offset]') as HTMLElement | null
    if (!span) return
    const rawText = active.toString()
    const text = rawText.trim()
    if (!text) return
    const leading = rawText.length - rawText.trimStart().length
    const base = Number(span.getAttribute('data-offset')) || 0
    const before = range.cloneRange()
    before.selectNodeContents(span)
    before.setEnd(range.startContainer, range.startOffset)
    const rect = range.getBoundingClientRect()
    const page = (visual?.kind === 'pdf' ? visual.page : 0) + pageIndex
    const chapterId = screen.kind === 'book'
      ? pdfChapterIdForPage(screen, page, screen.content.chapterId)
      : undefined
    setSelection({
      text: text.slice(0, 2000),
      blockIndex: 0,
      offset: base + before.toString().length + leading,
      x: Math.min(Math.max(rect.left + rect.width / 2, 120), window.innerWidth - 120),
      y: rect.top,
      ...(chapterId ? { chapterId } : {}),
    })
  }, [screen, setSelection, visual])

  const bookId = screen.kind === 'book' ? screen.detail.book.id : ''
  const epub = useEpubPaging({ screen, bookId, visual, readingMode, layout, anchor, selectChapter, palette, setSelection })

  return {
    visual,
    setVisual,
    pageView,
    setPageView,
    pageViews,
    loadedView,
    pdfPageCount,
    pageInput,
    setPageInput,
    visualLoading,
    visualError,
    setVisualError,
    goPdfPage,
    stepPdfPage,
    zoomPdf,
    onPdfMouseUp,
    ...epub,
  }
}
