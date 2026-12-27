import { React } from '../../runtime.ts'
import { readerShortcut, shortcutBlocked } from './shortcuts.ts'
import { hostShortcutActions, hostShortcutFailures, setReaderShortcutBridge } from './shortcut-bridge.ts'
import {
  getShortcutPanel,
  openShortcutPanel,
  publishShortcutPanel,
} from '../shortcuts/shortcut-panel-store.ts'
import type { ReaderView } from './use-reader-view.ts'
import type { ReaderPreferences } from './use-reader-preferences.ts'
import type { Screen, Selection } from '../../lib/types.ts'
import type { StateSetter } from '../../runtime.ts'

interface ReaderShortcutsOptions {
  screen: Screen
  prefs: ReaderPreferences
  view: ReaderView
  selection: Selection | null
  setSelection: StateSetter<Selection | null>
  searchOpen: boolean
  closeSearch: () => void
  toggleSearch: () => void
  toggleBookmark: () => Promise<void>
  openSettings: () => void
}

/** Page shortcuts plus the Host command bridge (search / bookmark). */
export function useReaderShortcuts({
  screen,
  prefs,
  view,
  selection,
  setSelection,
  searchOpen,
  closeSearch,
  toggleSearch,
  toggleBookmark,
  openSettings,
}: ReaderShortcutsOptions): void {
  React.useEffect(() => {
    if (screen.kind !== 'book') {
      setReaderShortcutBridge(null)
      return
    }
    setReaderShortcutBridge({
      search: () => { if (!prefs.scanOnly) toggleSearch() },
      bookmark: () => { if (!prefs.scanOnly) void toggleBookmark() },
    })
    return () => setReaderShortcutBridge(null)
  }, [prefs.scanOnly, screen.kind, toggleBookmark, toggleSearch])

  // 面板由 shell.overlay 渲染，阅读页只发布当前可用状态与设置入口。
  React.useEffect(() => {
    if (screen.kind !== 'book') {
      publishShortcutPanel(null, null)
      return
    }
    publishShortcutPanel({
      scanOnly: prefs.scanOnly,
      paged: prefs.effectiveMode === 'paged',
      searchOpen,
      hasSelection: Boolean(selection),
      host: {
        search: {
          registered: hostShortcutActions.has('search'),
          failure: hostShortcutFailures.get('search') ?? null,
        },
        bookmark: {
          registered: hostShortcutActions.has('bookmark'),
          failure: hostShortcutFailures.get('bookmark') ?? null,
        },
      },
    }, openSettings)
  }, [openSettings, prefs.effectiveMode, prefs.scanOnly, screen.kind, searchOpen, selection])

  React.useEffect(() => () => publishShortcutPanel(null, null), [])

  React.useEffect(() => {
    if (screen.kind !== 'book') return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      if (getShortcutPanel().open) return
      const target = event.target as HTMLElement | null
      const action = readerShortcut({
        key: event.key,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        altKey: event.altKey,
        isComposing: event.isComposing,
        repeat: event.repeat,
        targetTag: target?.tagName,
        contentEditable: target?.isContentEditable,
        interactive: Boolean(target?.closest?.('button, summary, a, [role="button"]')),
      }, {
        searchOpen,
        hasSelection: Boolean(selection),
        paged: prefs.effectiveMode === 'paged',
      })
      if (!action) return
      if (shortcutBlocked(action, {
        command: event.ctrlKey || event.metaKey,
        scanOnly: prefs.scanOnly,
        hostRegistered: {
          search: hostShortcutActions.has('search'),
          bookmark: hostShortcutActions.has('bookmark'),
        },
      })) return
      event.preventDefault()
      if (action === 'next' || action === 'prev') {
        const delta = action === 'next' ? 1 : -1
        if (view.visual?.kind === 'pdf') view.stepPdfPage(delta)
        else if (view.visual?.kind === 'epub') view.goEpubPage(delta)
        else view.textPager.goPage(delta)
        return
      }
      if (action === 'search') toggleSearch()
      else if (action === 'close-search') closeSearch()
      else if (action === 'clear-selection') setSelection(null)
      else if (action === 'bookmark') void toggleBookmark()
      else if (action === 'immersive') prefs.setImmersive(!prefs.immersive)
      else if (action === 'shortcut-panel') openShortcutPanel()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [closeSearch, prefs.effectiveMode, prefs.immersive, prefs.scanOnly, prefs.setImmersive, screen.kind, searchOpen, selection, setSelection, toggleBookmark, toggleSearch, view])
}
