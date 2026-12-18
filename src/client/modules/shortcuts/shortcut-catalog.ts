import type { HostShortcutAction } from '../reader/shortcuts.ts'
import type { HostShortcutFailure } from '../reader/shortcut-bridge.ts'

/** Settings surface that decides whether a command works. */
export type ShortcutSettingsTarget = 'reader'

export interface ShortcutCommand {
  id: string
  labelKey: string
  /** Key labels shown next to the command. */
  keys: string[]
  /** Host command this row stands for; in-plugin keys leave it null. */
  hostAction: HostShortcutAction | null
  /** Settings the command depends on; null when no setting changes it. */
  settings: ShortcutSettingsTarget | null
}

export const SHORTCUT_COMMANDS: readonly ShortcutCommand[] = [
  { id: 'search', labelKey: 'shortcutCmdSearch', keys: ['F'], hostAction: null, settings: null },
  { id: 'bookmark', labelKey: 'shortcutCmdBookmark', keys: ['B'], hostAction: null, settings: null },
  { id: 'immersive', labelKey: 'shortcutCmdImmersive', keys: ['I'], hostAction: null, settings: null },
  { id: 'next', labelKey: 'shortcutCmdNext', keys: ['→', 'PageDown', 'Space'], hostAction: null, settings: 'reader' },
  { id: 'prev', labelKey: 'shortcutCmdPrev', keys: ['←', 'PageUp'], hostAction: null, settings: 'reader' },
  { id: 'close-search', labelKey: 'shortcutCmdCloseSearch', keys: ['Esc'], hostAction: null, settings: null },
  { id: 'clear-selection', labelKey: 'shortcutCmdClearSelection', keys: ['Esc'], hostAction: null, settings: null },
  { id: 'shortcut-panel', labelKey: 'shortcutCmdPanel', keys: ['?'], hostAction: null, settings: null },
  { id: 'host:search', labelKey: 'shortcutCmdHostSearch', keys: ['Ctrl/Cmd + F'], hostAction: 'search', settings: null },
  { id: 'host:bookmark', labelKey: 'shortcutCmdHostBookmark', keys: ['B'], hostAction: 'bookmark', settings: null },
]

export interface ShortcutHostState {
  registered: boolean
  failure: HostShortcutFailure | null
}

export interface ShortcutAvailability {
  scanOnly: boolean
  paged: boolean
  searchOpen: boolean
  hasSelection: boolean
  host: Record<HostShortcutAction, ShortcutHostState>
}

export interface ShortcutCommandState {
  command: ShortcutCommand
  available: boolean
  /** Locale key for the reason or the handling note; null when there is nothing to add. */
  noteKey: string | null
  /** Host error text when a Host command was refused. */
  detail: string
}

interface ShortcutStatus {
  available: boolean
  noteKey: string | null
  detail: string
}

const AVAILABLE: ShortcutStatus = { available: true, noteKey: null, detail: '' }

function inPluginState(command: ShortcutCommand, input: ShortcutAvailability): ShortcutStatus {
  switch (command.id) {
    case 'search':
      return input.scanOnly ? { available: false, noteKey: 'shortcutOffScanOnly', detail: '' } : AVAILABLE
    case 'bookmark':
      if (input.scanOnly) return { available: false, noteKey: 'shortcutOffScanOnly', detail: '' }
      return input.host.bookmark.registered ? { available: true, noteKey: 'shortcutHostTaken', detail: '' } : AVAILABLE
    case 'next':
    case 'prev':
      return input.paged ? AVAILABLE : { available: false, noteKey: 'shortcutOffScroll', detail: '' }
    case 'close-search':
      return input.searchOpen ? AVAILABLE : { available: false, noteKey: 'shortcutOffNoSearch', detail: '' }
    case 'clear-selection':
      return input.hasSelection ? AVAILABLE : { available: false, noteKey: 'shortcutOffNoSelection', detail: '' }
    default:
      // 沉浸阅读与快捷键面板在阅读页始终可用。
      return AVAILABLE
  }
}

function hostState(command: ShortcutCommand, input: ShortcutAvailability): ShortcutStatus {
  if (input.scanOnly) return { available: false, noteKey: 'shortcutOffScanOnly', detail: '' }
  const state = input.host[command.hostAction as HostShortcutAction]
  if (state.registered) return { available: true, noteKey: 'shortcutHostRegistered', detail: '' }
  const reason = state.failure?.reason === 'no-service' ? 'shortcutHostNoService' : 'shortcutHostRejected'
  return { available: false, noteKey: reason, detail: state.failure?.detail ?? '' }
}

/** Every command with what it can do right now; the panel renders this list as is. */
export function shortcutCommandStates(input: ShortcutAvailability): ShortcutCommandState[] {
  return SHORTCUT_COMMANDS.map(command => ({
    command,
    ...(command.hostAction ? hostState(command, input) : inPluginState(command, input)),
  }))
}
