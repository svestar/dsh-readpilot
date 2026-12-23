import { React } from '../../runtime.ts'
import { PROGRESS_SYNC_EVENT, readProgressSync } from './progress-sync.ts'
import { openProgressTarget, pdfPageFromProgress, restoreReaderPdfPage } from './screen.ts'
import type { CallRpc, Screen } from '../../lib/types.ts'

interface ReaderSyncOptions {
  runtime: any
  call: CallRpc
  screen: Screen
  selectChapter: (bookId: string, chapterId: string, target?: { offset?: number }) => Promise<boolean>
  setReadingAnchor: (value: { chapterId: string; fraction: number; token: number } | null) => void
  anchorTokenRef: { current: number }
  /** 用户导航/翻页/滚动/换章代次；与 screen 身份无关，用于丢弃在途刷新。 */
  navigationTokenRef: { current: number }
  progressSkipRef: { current: boolean }
  /** 收到合法宿主/侧栏进度后解除未对应锁与提示（保留首次恢复的跳过标记）；只对所属书生效。 */
  acceptHostProgress?: (bookId: string) => void
}

/**
 * Cross-panel progress (the sidebar reader) and the re-read when the main
 * panel becomes active again after switching DSH pages.
 */
export function useReaderSync({
  runtime,
  call,
  screen,
  selectChapter,
  setReadingAnchor,
  anchorTokenRef,
  navigationTokenRef,
  progressSkipRef,
  acceptHostProgress,
}: ReaderSyncOptions): void {
  const screenRef = React.useRef(screen); screenRef.current = screen
  const applyRemoteProgress = React.useCallback(async (detail: { bookId: string; chapterId: string; chapterFraction: number }) => {
    if (screen.kind !== 'book' || screen.detail.book.id !== detail.bookId) return
    acceptHostProgress?.(detail.bookId)
    setReadingAnchor({
      chapterId: detail.chapterId,
      fraction: Math.max(0, Math.min(1, detail.chapterFraction)),
      token: ++anchorTokenRef.current,
    })
    if (detail.chapterId !== screen.content.chapterId) {
      progressSkipRef.current = true
      await selectChapter(detail.bookId, detail.chapterId)
    }
  }, [acceptHostProgress, anchorTokenRef, progressSkipRef, screen, selectChapter, setReadingAnchor])

  React.useEffect(() => {
    const handler = (event: Event) => {
      const detail = readProgressSync(event)
      if (!detail || detail.origin !== 'sidebar') return
      void applyRemoteProgress(detail)
    }
    window.addEventListener(PROGRESS_SYNC_EVENT, handler)
    return () => window.removeEventListener(PROGRESS_SYNC_EVENT, handler)
  }, [applyRemoteProgress])

  const refreshFromHost = React.useCallback(async () => {
    const started = screenRef.current
    if (started.kind !== 'book') return
    const bookId = started.detail.book.id
    const navigation = navigationTokenRef.current
    const stale = () => screenRef.current !== started || navigationTokenRef.current !== navigation
    try {
      const latest = await call('state')
      // 等待期间可能已切书或用户已导航（含同章翻页/滚动）：迟到响应只对发起时的屏幕与导航代次有效。
      if (stale()) return
      const saved = latest?.progress?.[bookId]
      if (!saved?.chapterId) return
      // 未对应的旧进度不还原章节/比例/页码，也不调用 selectChapter（它会解锁并清掉未对应提示）。
      const opened = openProgressTarget({ ...started.detail, progress: saved })
      if (opened.unresolved || !opened.target) return
      const targetChapterId = opened.target.id
      if (targetChapterId !== started.content.chapterId) {
        progressSkipRef.current = true
        const beforeSwitch = navigationTokenRef.current
        const switched = await selectChapter(bookId, targetChapterId)
        // 切章失败或等待期间用户又导航：不得恢复旧章节锚点/页码，也不保留跳过标记。
        if (!switched || navigationTokenRef.current !== beforeSwitch + 1) {
          progressSkipRef.current = false
          return
        }
      }
      acceptHostProgress?.(bookId)
      const fraction = typeof opened.fraction === 'number' ? opened.fraction : 0
      setReadingAnchor({ chapterId: targetChapterId, fraction, token: ++anchorTokenRef.current })
      // 扫描版目录只有一项，章节不变就回不到原页；按已存百分比还原 PDF 原版页码。
      const page = pdfPageFromProgress(saved.percent, started.detail.pageCount)
      if (page !== null) restoreReaderPdfPage(bookId, page)
    } catch {
      // The current page remains usable if the Host cannot refresh progress.
    }
  }, [acceptHostProgress, anchorTokenRef, call, navigationTokenRef, progressSkipRef, selectChapter, setReadingAnchor])

  const panelInfo = runtime.layout?.panelInfo
  const panelSubscribe = React.useCallback((callback: () => void) =>
    panelInfo?.subscribe ? panelInfo.subscribe(callback) : () => {}, [panelInfo])
  const panelSnapshot = React.useCallback(() =>
    panelInfo?.getSnapshot?.().activePanelId ?? null, [panelInfo])
  const activePanelId = React.useSyncExternalStore(panelSubscribe, panelSnapshot)
  const panelWasActiveRef = React.useRef(false)

  React.useEffect(() => {
    const active = activePanelId === 'dsh-readpilot'
    if (active && !panelWasActiveRef.current && screen.kind === 'book') void refreshFromHost()
    panelWasActiveRef.current = active
  }, [activePanelId, refreshFromHost, screen.kind])
}
