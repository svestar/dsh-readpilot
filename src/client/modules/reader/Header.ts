import { Tooltip, h } from '../../runtime.ts'
import { Icon } from '../common/icons.ts'
import type { Screen, TextFn } from '../../lib/types.ts'

interface HeaderProps {
  t: TextFn
  screen: Screen
  title: string
  subtitle: string
  onBack: () => void
  searchOpen: boolean
  settingsOpen: boolean
  onToggleSettings: () => void
  openingWorkspace: boolean
  onOpenWorkspace: () => void
  onToggleSearch: () => void
  onToggleChat: () => void
  onToggleToc: () => void
  onBookmark: () => void
  onHelp: () => void
  onToggleImmersive: () => void
  organizeOpen: boolean
  onToggleOrganize: () => void
  scanOnly?: boolean
}

export function Header({
  t,
  screen,
  title,
  subtitle,
  onBack,
  searchOpen,
  settingsOpen,
  onToggleSettings,
  openingWorkspace,
  onOpenWorkspace,
  onToggleSearch,
  onToggleChat,
  onToggleToc,
  onBookmark,
  onHelp,
  onToggleImmersive,
  organizeOpen,
  onToggleOrganize,
  scanOnly = false,
}: HeaderProps) {
  return h('div', { className: 'dsh-readpilot-header' },
    h('div', { className: 'dsh-readpilot-header-main' },
      screen.kind !== 'library'
        ? h(Tooltip, { label: t('back'), side: 'bottom', delayMs: 300 },
          h('button', {
            type: 'button',
            className: 'dsh-readpilot-icon-btn',
            'aria-label': t('back'),
            onClick: onBack,
          }, h(Icon, { name: 'back' })))
        : null,
      h('div', { style: { minWidth: 0 } },
        h('div', { className: 'dsh-readpilot-title' }, title),
        subtitle ? h('div', { className: 'dsh-readpilot-subtitle' }, subtitle) : null)),
    screen.kind === 'book'
      ? h('div', { className: 'dsh-readpilot-header-workspace' },
        h('button', {
          type: 'button',
          className: 'dsh-readpilot-secondary dsh-readpilot-workspace-btn',
          disabled: openingWorkspace,
          title: openingWorkspace ? t('openingWorkspace') : t('openWorkspace'),
          onClick: onOpenWorkspace,
        }, openingWorkspace ? '…' : t('openWorkspace')))
      : null,
    h('div', { className: 'dsh-readpilot-header-actions' },
      h(Tooltip, { label: t('helpTitle'), side: 'bottom', delayMs: 300 },
        h('button', {
          type: 'button',
          className: 'dsh-readpilot-icon-btn',
          'aria-label': t('helpTitle'),
          onClick: onHelp,
        }, h(Icon, { name: 'help' }))),
      screen.kind === 'book'
        ? h(Tooltip, { label: t('organizeTitle'), side: 'bottom', delayMs: 300 },
          h('button', {
            type: 'button',
            className: 'dsh-readpilot-icon-btn dsh-readpilot-organize-btn',
            'data-active': organizeOpen ? 'true' : 'false',
            'aria-label': t('organizeTitle'),
            'aria-expanded': organizeOpen ? 'true' : 'false',
            onClick: onToggleOrganize,
          }, h(Icon, { name: 'notes' })))
        : null,
      screen.kind === 'book'
        ? h(Tooltip, { label: t('readerSettings'), side: 'bottom', delayMs: 300 },
          h('button', {
            type: 'button',
            className: 'dsh-readpilot-icon-btn dsh-readpilot-settings-btn',
            'data-active': settingsOpen ? 'true' : 'false',
            'aria-label': t('readerSettings'),
            'aria-expanded': settingsOpen ? 'true' : 'false',
            onClick: onToggleSettings,
          }, h(Icon, { name: 'type' })))
        : null,
      screen.kind === 'book' && !scanOnly
        ? h(Tooltip, { label: t('search'), side: 'bottom', delayMs: 300 },
          h('button', {
            type: 'button',
            className: 'dsh-readpilot-icon-btn',
            'aria-label': t('search'),
            'aria-expanded': searchOpen ? 'true' : 'false',
            onClick: onToggleSearch,
          }, h(Icon, { name: 'search' })))
        : null,
      screen.kind === 'book'
        ? h(Tooltip, { label: t('companion'), side: 'bottom', delayMs: 300 },
          h('button', {
            type: 'button',
            className: 'dsh-readpilot-icon-btn',
            'aria-label': t('companion'),
            onClick: onToggleChat,
          }, h(Icon, { name: 'companion' })))
        : null,
      screen.kind === 'book' && !scanOnly
        ? h(Tooltip, { label: t('bookmark'), side: 'bottom', delayMs: 300 },
          h('button', {
            type: 'button',
            className: 'dsh-readpilot-icon-btn',
            'aria-label': t('bookmark'),
            onClick: onBookmark,
          }, h(Icon, { name: 'bookmark' })))
        : null,
      screen.kind === 'book'
        ? h(Tooltip, { label: t('toc'), side: 'bottom', delayMs: 300 },
          h('button', {
            type: 'button',
            className: 'dsh-readpilot-icon-btn',
            'aria-label': t('toc'),
            onClick: onToggleToc,
          }, h(Icon, { name: 'toc' })))
        : null,
      screen.kind === 'book'
        ? h(Tooltip, { label: t('immersive'), side: 'bottom', delayMs: 300 },
          h('button', {
            type: 'button',
            className: 'dsh-readpilot-icon-btn',
            'aria-label': t('immersive'),
            onClick: onToggleImmersive,
          }, h(Icon, { name: 'immersive' })))
        : null))
}
