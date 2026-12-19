import { React, h } from '../../runtime.ts'
import { blockIndexAtOffset } from '../../lib/helpers.ts'
import { renderBlocks, renderBlocksWithTranslations } from '../markdown/render.ts'
import { tailTranslationBlocksOf, translationBlocksOf } from '../translation/blocks.ts'
import { TranslationControl } from '../translation/TranslationControl.ts'
import { visibleBlockIndices } from './block-visibility.ts'
import { ReaderBar } from './ReaderBar.ts'
import { VisualReader } from './VisualReader.ts'
import { pageSpanWidth, readerBarSource } from './paging.ts'
import { applySearchHighlight, clearSearchHighlight } from './search-highlight.ts'
import { visiblePdfPageEnd } from './use-reading-progress.ts'
import { bookmarkTarget, findCurrentBookmark } from '../notes/bookmark-current.ts'
import type { ReaderPanelModel } from './use-reader-panel.ts'
import type { TextFn } from '../../lib/types.ts'

interface ReaderBodyProps {
  t: TextFn
  model: ReaderPanelModel
  onHistory: () => void
}

/** Reader bar, visual page and the reflow text pager for an open book. */
export function ReaderBodyView({ t, model, onHistory }: ReaderBodyProps) {
  const { prefs, view, notes } = model
  const screen = model.screen
  if (screen.kind !== 'book') return null
  const format = prefs.supportedFormat
  const effectiveMode = prefs.effectiveMode
  const textLayout = prefs.textLayout
  const pdfPage = view.visual?.kind === 'pdf' ? view.visual.page : 1
  const translation = model.translation
  const searchHighlight = model.find.searchHighlight
  const inlineAvailable = !screen.detail.scanOnly && view.visual === null
  const translationBlocks = React.useMemo(
    () => inlineAvailable && translation.enabled ? translationBlocksOf(screen.content) : [],
    [inlineAvailable, translation.enabled, screen.content],
  )
  const tailBlocks = React.useMemo(
    () => inlineAvailable && translation.enabled && effectiveMode === 'paged' && view.textPager.boundary === 'end'
      ? tailTranslationBlocksOf(screen.content)
      : [],
    [effectiveMode, inlineAvailable, screen.content, translation.enabled, view.textPager.boundary],
  )
  const [visibilityTick, setVisibilityTick] = React.useState(0)
  const [currentBookmark, setCurrentBookmark] = React.useState<ReturnType<typeof findCurrentBookmark>>(undefined)
  const viewKey = inlineAvailable && translation.enabled
    ? `${screen.detail.book.id}\u0000${screen.content.chapterId}`
    : ''
  translation.setViewKey(viewKey)

  // 译文节点的增删都会改变多栏布局，通知分页器按锚点重算页码。
  React.useEffect(() => {
    view.textPager.notifyLayout()
  }, [translation.blocks, translation.enabled, view.textPager.notifyLayout, viewKey])

  React.useEffect(() => {
    if (screen.detail.scanOnly) {
      setCurrentBookmark(undefined)
      return
    }
    const target = bookmarkTarget(screen, view.activeChapterId, view.contentRef)
    setCurrentBookmark(findCurrentBookmark(notes.bookmarks, target))
  }, [effectiveMode, notes.bookmarks, screen, view.activeChapterId, view.contentRef,
    view.pageView, view.pageViews, view.textPager.layoutReady, view.textPager.page,
    view.readingViewKey, view.visual])

  React.useEffect(() => {
    if (!inlineAvailable || !translation.enabled || effectiveMode === 'paged') return
    const container = view.contentRef.current
    if (!container) return
    let frame = 0
    const bump = () => {
      if (frame) return
      frame = (typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame
        : (fn: () => void) => { fn(); return 0 })(() => {
        frame = 0
        setVisibilityTick(value => value + 1)
      })
    }
    container.addEventListener('scroll', bump, { passive: true })
    return () => {
      container.removeEventListener('scroll', bump)
      if (frame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame)
    }
  }, [effectiveMode, inlineAvailable, translation.enabled, view.contentRef])

  React.useEffect(() => {
    if (!inlineAvailable || !translation.enabled) return
    // 分页器还在测量/重排时，可见块属于旧布局，等落定后再取。
    if (effectiveMode === 'paged' && !view.textPager.layoutReady) return
    const run = () => {
      const container = view.contentRef.current
      const visible = visibleBlockIndices(container)
      const candidates = translationBlocks.filter(block => visible.has(block.index))
      const missing = candidates.filter(block => !translation.blocks[block.index])
      const tail = tailBlocks.filter(block => !translation.blocks[block.index])
      const batch = [...tail]
      for (const block of missing) {
        if (!batch.some(item => item.index === block.index)) batch.push(block)
      }
      if (batch.length === 0) return
      void translation.translateAll(batch, viewKey)
    }
    let first = 0
    let second = 0
    if (typeof requestAnimationFrame === 'function') {
      first = requestAnimationFrame(() => {
        second = requestAnimationFrame(run)
      })
    } else {
      run()
    }
    return () => {
      if (typeof cancelAnimationFrame === 'function') {
        if (first) cancelAnimationFrame(first)
        if (second) cancelAnimationFrame(second)
      }
    }
  }, [
    effectiveMode,
    inlineAvailable,
    translation.blocks,
    translation.enabled,
    translation.provider,
    translation.targetLanguage,
    tailBlocks,
    translation.translateAll,
    translationBlocks,
    view.contentRef,
    view.textPager.boundary,
    view.textPager.layoutReady,
    view.textPager.page,
    viewKey,
    visibilityTick,
  ])

  // 搜索命中高亮只作用于可标注的正文 DOM；译文的增删会替换文本节点，需要重标。
  React.useEffect(() => {
    if (!inlineAvailable || !searchHighlight || searchHighlight.chapterId !== screen.content.chapterId) {
      clearSearchHighlight()
      return
    }
    const container = view.contentRef.current
    if (!container) return
    const activeBlockIndex = typeof searchHighlight.offset === 'number'
      ? blockIndexAtOffset(screen.content.blocks, searchHighlight.offset)
      : null
    const apply = () => applySearchHighlight(container, searchHighlight.query, activeBlockIndex)
    apply()
    if (typeof MutationObserver !== 'function') return () => clearSearchHighlight()
    let frame = 0
    const schedule = () => {
      if (frame) return
      frame = (typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame
        : (fn: () => void) => { fn(); return 0 })(() => {
        frame = 0
        apply()
      })
    }
    const observer = new MutationObserver(schedule)
    observer.observe(container, { childList: true, subtree: true, characterData: true })
    return () => {
      observer.disconnect()
      if (frame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame)
      clearSearchHighlight()
    }
  }, [inlineAvailable, screen.content.blocks, screen.content.chapterId, searchHighlight, view.contentRef])

  const contentBlocks = inlineAvailable && translation.enabled
    ? renderBlocksWithTranslations(
      screen.content.blocks,
      screen.content.chapterId,
      translation.blocks,
      t('translating'),
      effectiveMode !== 'paged',
    )
    : renderBlocks(screen.content.blocks, screen.content.chapterId)

  const barSource = readerBarSource(format, prefs.isTextFormat, effectiveMode)
  const barProps = barSource === 'pdf'
    ? {
      pageStart: pdfPage,
      pageEnd: visiblePdfPageEnd(pdfPage, prefs.pageLayout, view.pdfPageCount || pdfPage),
      pageTotal: view.pdfPageCount || 1,
      percent: view.readingPercent,
      canPrev: pdfPage > 1,
      canNext: pdfPage < view.pdfPageCount,
      onPrev: () => view.stepPdfPage(-1),
      onNext: () => view.stepPdfPage(1),
      pageInput: view.pageInput,
      setPageInput: view.setPageInput,
      onPageCommit: view.goPdfPage,
      zoom: view.visual?.kind === 'pdf' ? view.visual.scale : 1,
      onZoom: view.zoomPdf,
    }
    : barSource === 'epub-paged'
      ? {
        pageStart: view.epubPage + 1,
        pageEnd: view.epubPage + 1,
        pageTotal: view.epubPageCount,
        percent: view.readingPercent,
        canPrev: view.epubPage > 0 || view.chapterIndex > 0,
        canNext: view.epubPage < view.epubPageCount - 1 || view.chapterIndex < view.chapterTotal - 1,
        onPrev: () => view.goEpubPage(-1),
        onNext: () => view.goEpubPage(1),
        pageInput: view.epubPageInput,
        setPageInput: view.setEpubPageInput,
        onPageCommit: view.goToEpubPage,
      }
      : barSource === 'epub-scroll'
        ? {
          pageStart: 1,
          pageEnd: 1,
          pageTotal: 1,
          percent: view.readingPercent,
          canPrev: view.chapterIndex > 0,
          canNext: view.chapterIndex >= 0 && view.chapterIndex < view.chapterTotal - 1,
          onPrev: () => view.goEpubChapter(-1),
          onNext: () => view.goEpubChapter(1),
        }
        : barSource === 'text-paged'
          ? {
            pageStart: view.textPager.pageStart,
            pageEnd: view.textPager.pageEnd,
            pageTotal: view.textPager.pageTotal,
            percent: view.readingPercent,
            reflow: prefs.reflowMode,
            canPrev: view.textPager.canPrev,
            canNext: view.textPager.canNext,
            onPrev: () => view.textPager.goPage(-1),
            onNext: () => view.textPager.goPage(1),
            pageInput: view.textPager.pageInput,
            setPageInput: view.textPager.setPageInput,
            onPageCommit: view.textPager.goToPage,
          }
          : {
            pageStart: 1,
            pageEnd: 1,
            pageTotal: 1,
            percent: view.readingPercent,
            canPrev: view.chapterIndex > 0,
            canNext: view.chapterIndex >= 0 && view.chapterIndex < view.chapterTotal - 1,
            onPrev: () => view.goChapter(-1),
            onNext: () => view.goChapter(1),
          }

  const readerBar = h(ReaderBar, {
    t,
    format: format ?? 'txt',
    mode: effectiveMode,
    layout: textLayout,
    chapterIndex: view.chapterIndex,
    chapterTotal: view.chapterTotal,
    ...barProps,
    reflow: prefs.reflowMode,
    onHistory,
    onBookmark: screen.detail.scanOnly ? undefined : notes.toggleBookmark,
    bookmarkActive: Boolean(currentBookmark),
    translationControl: h(TranslationControl, {
      t,
      state: translation,
      settingsOnly: !inlineAvailable,
      onOpenSettings: () => model.openSettings('reader'),
    }),
  })

  const visualReader = view.visual ? h(VisualReader, {
    t,
    visual: view.visual,
    screen,
    pageViews: view.pageViews,
    loadedView: view.loadedView,
    layout: prefs.pageLayout,
    readingMode: effectiveMode,
    stepPdfPage: view.stepPdfPage,
    visualLoading: view.visualLoading,
    visualError: view.visualError,
    onPdfMouseUp: view.onPdfMouseUp,
    noteLayerRef: notes.noteLayerRef,
    noteLayersRef: notes.noteLayersRef,
    onEpubLoad: view.onEpubLoad,
    epubFrameRef: view.epubFrameRef,
    epubError: view.epubError,
    onEpubRetry: view.retryEpub,
    epubRetryKey: view.epubRetryKey,
  }) : null

  const pageSpan = pageSpanWidth(view.textPageWidth, textLayout)
  const pageFrameStyle = pageSpan > 0
    ? { width: `${pageSpan}px`, maxWidth: '100%', margin: '0 auto' }
    : undefined
  const textColumnStyle = view.textPageWidth > 0
    ? { width: `${view.textPageWidth}px`, maxWidth: '100%', margin: '0 auto' }
    : undefined
  const textReader = effectiveMode === 'paged'
    ? h('div', {
      className: 'dsh-readpilot-reader',
      'data-paged': 'true',
      ref: view.contentRef,
      style: { fontSize: prefs.fontSize },
      onMouseUp: model.find.onContentMouseUp,
    },
    h('div', { className: 'dsh-readpilot-page-frame', ref: view.textPager.frameRef, style: pageFrameStyle },
      h('div', {
        className: 'dsh-readpilot-reader-inner dsh-readpilot-paged-inner',
        ref: view.textPager.innerRef,
        style: view.textPager.innerStyle,
      },
      h('h1', { className: 'dsh-readpilot-chapter-title' }, screen.content.title),
      contentBlocks,
      h('div', { className: 'dsh-readpilot-note-layer', ref: notes.noteLayerRef }),
      // 双页布局末尾留一空栏，奇数栏的最后一页才能对齐到自身起始栏而不重复上一栏。
      textLayout === 'double'
        ? h('div', {
          className: 'dsh-readpilot-page-tail',
          'aria-hidden': 'true',
          style: { height: '100%', breakBefore: 'column' },
        })
        : null)))
    : h('div', {
      className: 'dsh-readpilot-reader',
      'data-paged': 'false',
      ref: view.contentRef,
      style: { fontSize: prefs.fontSize },
      onMouseUp: model.find.onContentMouseUp,
    },
    h('div', { className: 'dsh-readpilot-reader-inner', style: textColumnStyle },
      h('h1', { className: 'dsh-readpilot-chapter-title' }, screen.content.title),
      contentBlocks,
      h('div', { className: 'dsh-readpilot-note-layer', ref: notes.noteLayerRef })))

  return h('div', {
    className: 'dsh-readpilot-main',
    'data-immersive': model.prefs.immersive ? 'true' : 'false',
  },
  readerBar,
  visualReader ?? textReader)
}
