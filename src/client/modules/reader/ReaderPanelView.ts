import { h } from '../../runtime.ts'
import { Icon } from '../common/icons.ts'
import { FeedbackHost } from '../common/feedback.ts'
import { SkeletonPage } from '../common/Skeleton.ts'
import { useReaderPanel } from './use-reader-panel.ts'
import { Header } from './Header.ts'
import { ReaderSettings } from './ReaderSettings.ts'
import { ReaderBookView } from './ReaderBookView.ts'
import { SelectionToolbar, NoteDialog } from './SelectionNote.ts'
import { SearchPanel } from '../notes/SearchPanelView.ts'
import { DraftNotice } from '../notes/DraftNotice.ts'
import { LongNotesDisplaySettings } from '../notes/LongNotesDisplaySettings.ts'
import { PromptPresetManager } from '../companion/PromptPresetManager.ts'
import { TranslationCard } from '../translation/TranslationCard.ts'
import { TranslationSettings } from '../translation/TranslationSettings.ts'
import { HelpManual } from '../help/HelpManual.ts'
import { CompanionSettings } from '../companion/CompanionSettings.ts'
import { CompanionGlobalSettings } from '../companion/CompanionGlobalSettings.ts'
import { PrivacyPanel } from '../privacy/PrivacyPanel.ts'
import { SettingsDrawer } from '../settings/SettingsDrawer.ts'
import { Library } from '../library/LibraryView.ts'
import { Setup } from '../library/panels.ts'
import type { CallRpc, TextFn } from '../../lib/types.ts'

interface ReaderPanelProps {
  call: CallRpc
  t: TextFn
  runtime: any
  SessionProvider?: any
  renderSlot?: any
  useResource?: any
  NativeChatBoundary: any
}

/** The main reader panel: header, book layout, search and modal dialogs. */
export function ReaderPanelView(props: ReaderPanelProps) {
  const { t, call, runtime } = props
  const model = useReaderPanel({
    call,
    t,
    runtime,
    SessionProvider: props.SessionProvider,
    renderSlot: props.renderSlot,
    useResource: props.useResource,
  })
  const { snapshot, screen, busy, error, prefs, view, notes, companion, composer, find, translation } = model
  const palette = prefs.palette

  return h('div', {
    className: 'dsh-readpilot-panel',
    'data-palette': palette.id,
    'data-immersive': prefs.immersive && screen.kind === 'book' ? 'true' : 'false',
    style: {
      '--reader-bg': palette.bg,
      '--reader-fg': palette.fg,
      '--reader-muted': palette.muted,
      '--reader-border': palette.border,
      '--reader-selection': palette.selection,
      '--reader-highlight': palette.highlight,
      '--reader-glass-blur': `${prefs.glassBlur}px`,
    },
  },
  h(Header, {
    t,
    screen,
    title: model.headerTitle,
    subtitle: model.headerSubtitle,
    onBack: view.backToLibrary,
    searchOpen: find.searchOpen,
    settingsOpen: model.settingsOpen,
    onToggleSettings: () => (model.settingsOpen ? model.closeSettings() : model.openSettings('reader')),
    openingWorkspace: companion.openingWorkspace,
    onOpenWorkspace: companion.openWorkspace,
    onToggleSearch: find.toggleSearch,
    onToggleChat: () => companion.setChatOpen(previous => !previous),
    onToggleToc: () => prefs.setTocOpen(previous => !previous),
    onBookmark: notes.addBookmark,
    onHelp: () => model.setHelpOpen(true),
    onToggleImmersive: () => prefs.setImmersive(previous => !previous),
    organizeOpen: model.organizeOpen,
    onToggleOrganize: () => (model.organizeOpen ? model.closeOrganize() : model.openOrganize('marks')),
    scanOnly: prefs.scanOnly,
  }),
  prefs.reflowWarning
    ? h('div', { className: 'dsh-readpilot-reflow-warning' },
      h('span', null, prefs.reflowWarning),
      h('button', {
        type: 'button',
        className: 'dsh-readpilot-reflow-warning-close',
        title: t('close'),
        'aria-label': t('close'),
        onClick: () => prefs.setReflowWarning(''),
      }, h(Icon, { name: 'close' })))
    : null,
  error ? h('div', { className: 'dsh-readpilot-error' }, error) : null,
  snapshot?.promptSync && !snapshot.promptSync.ok
    ? h('div', {
      className: 'dsh-readpilot-error dsh-readpilot-prompt-sync',
      title: snapshot.promptSync.error ?? '',
    }, t('promptSyncFailed'))
    : null,
  h(SearchPanel, {
    t,
    open: find.searchOpen && !prefs.scanOnly,
    screen,
    call,
    searchInputRef: find.searchInputRef,
    searchQuery: find.searchQuery,
    setSearchQuery: find.setSearchQuery,
    runSearch: find.runSearch,
    searchBusy: find.searchBusy,
    onClose: find.closeSearch,
    searchError: find.searchError,
    searchResults: find.searchResults,
    searchTargets: find.searchTargets,
    toggleSearchTarget: find.toggleSearchTarget,
    semanticAssist: find.semanticAssist,
    toggleSemanticAssist: find.toggleSemanticAssist,
    openSearchHit: find.openSearchHit,
  }),
  !snapshot
    ? busy
      ? h('div', { className: 'dsh-readpilot-panel', 'aria-busy': 'true' }, h(SkeletonPage))
      : h('div', { className: 'dsh-readpilot-muted' },
        h('div', null, error || t('loadFailed')),
        h('button', {
          type: 'button',
          className: 'dsh-readpilot-secondary',
          onClick: () => { void model.refresh() },
        }, t('retry')))
    : screen.kind === 'setup' || !snapshot.settings.libraryDir
      ? h(Setup, {
        t,
        initialPath: snapshot.settings.libraryDir ?? '',
        busy,
        onConfigure: model.configure,
        onPick: model.pickDirectory,
        onBackupExport: model.backupExport,
        onBackupRestore: model.backupRestore,
        onCancel: snapshot.settings.libraryDir
          ? () => model.setScreen({ kind: 'library' })
          : null,
      })
      : screen.kind === 'library'
        ? h(Library, {
          t,
          snapshot,
          busy,
          onOpen: view.openBook,
          onRefresh: model.refresh,
          onSettings: model.openSetup,
          onSetTags: model.setBookTags,
          onSetStatus: model.setBookStatus,
          onSetRating: model.setBookRating,
          onDeleteDuplicate: model.deleteDuplicate,
        })
        : screen.kind === 'unsupported'
          ? h('div', { className: 'dsh-readpilot-empty' },
            h('h2', null, screen.book.title),
            h('p', null, t('unsupportedHint')),
            h('button', {
              type: 'button',
              className: 'dsh-readpilot-secondary',
              onClick: view.backToLibrary,
            }, t('back')))
          : h(ReaderBookView, {
            t,
            model,
            NativeChatBoundary: props.NativeChatBoundary,
          }),
  h(SelectionToolbar, {
    t,
    selection: model.selection,
    onAsk: composer.askCompanion,
    onTranslate: () => void translation.translateSelection(),
    onNote: () => notes.openNoteEditor(),
    onHighlight: (color: string) => void notes.addHighlight(color),
    presets: composer.promptPresets,
    onPreset: composer.applyPromptPreset,
    onManagePresets: () => composer.setPresetManagerOpen(true),
  }),
  h(TranslationCard, {
    t,
    result: translation.selectionResult,
    onClose: translation.closeSelection,
  }),
  h(NoteDialog, {
    t,
    noteEditor: notes.noteEditor,
    noteDraft: notes.noteDraft,
    setNoteDraft: notes.setNoteDraft,
    noteColor: notes.noteColor,
    setNoteColor: notes.setNoteColor,
    noteSaving: notes.noteSaving,
    noteError: notes.noteError,
    noteInputRef: notes.noteInputRef,
    activeBookId: companion.activeBookId,
    deleteNote: notes.deleteNote,
    closeNoteEditor: notes.closeNoteEditor,
    saveNote: notes.saveNote,
  }),
  composer.presetManagerOpen
    ? h(PromptPresetManager, {
      t,
      presets: composer.promptPresets,
      error: composer.presetError,
      onSave: composer.savePromptPreset,
      onDelete: composer.deletePromptPreset,
      onReset: composer.resetPromptPresets,
      onClose: () => composer.setPresetManagerOpen(false),
    })
    : null,
  model.helpOpen ? h(HelpManual, { t, onClose: () => model.setHelpOpen(false) }) : null,
  model.settingsOpen
    ? h(SettingsDrawer, {
      t,
      partition: model.settingsPartition,
      onPartition: model.setSettingsPartition,
      onClose: model.closeSettings,
      readerBody: h('div', { className: 'dsh-readpilot-settings-group' },
        h(ReaderSettings, {
          t,
          format: prefs.supportedFormat ?? 'txt',
          source: prefs.reflowMode,
          flow: prefs.effectiveMode,
          spread: prefs.format === 'pdf' && prefs.reflowMode ? 'single' : prefs.pageLayout,
          fontSize: prefs.fontSize,
          paletteId: prefs.paletteId,
          glassBlur: prefs.glassBlur,
          capabilities: prefs.capabilities,
          onSource: view.applySource,
          onFlow: view.changeFlow,
          onSpread: view.changeSpread,
          onFontSize: view.changeFontSize,
          onPalette: prefs.changePalette,
          onGlassBlur: prefs.setGlassBlur,
        }),
        h(TranslationSettings, { t, state: translation }),
        h(LongNotesDisplaySettings, {
          t,
          display: model.longNotesDisplay,
          onChange: model.setLongNotesDisplay,
        })),
      companionBody: screen.kind === 'book'
        ? h(CompanionSettings, {
          t,
          bookTitle: screen.detail.book.title,
          noteContext: composer.noteContext,
          autoApply: composer.autoApply,
          memory: model.memory,
          role: model.role,
          onOpenTab: (tab: 'long' | 'memory' | 'role') => {
            model.closeSettings()
            if (tab === 'long') {
              model.openOrganize('long')
              return
            }
            // 记忆与角色面板在伴读栏里，整理态盖住正文时先回到阅读态再打开。
            model.closeOrganize()
            companion.setChatOpen(true)
            companion.setChatTab(tab)
          },
        })
        : snapshot
          ? h(CompanionGlobalSettings, {
            t,
            settings: snapshot.companion,
            busy: model.companionGlobal.busy,
            error: model.companionGlobal.error,
            onNotesGlobal: model.companionGlobal.setNotesGlobal,
            onMemoryMode: model.companionGlobal.setMemoryMode,
            onRoleEnabled: model.companionGlobal.setRoleEnabled,
            onAutoApply: model.companionGlobal.toggleAutoApply,
          })
          : null,
      privacyBody: h(PrivacyPanel, {
        t,
        privacy: model.privacy,
        translation: {
          consented: translation.consented,
          enabled: translation.enabled,
          bookOpen: screen.kind === 'book',
          setEnabled: translation.setEnabled,
          grantConsent: translation.grantConsent,
          revoke: translation.revokeConsent,
        },
      }),
    })
    : null,
  h(DraftNotice, { t, state: model.longNotes }),
  h(FeedbackHost, { t }))
}
