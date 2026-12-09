import { h } from '../../runtime.ts'
import { Icon } from '../common/icons.ts'
import type { IconName } from '../common/icons.ts'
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

interface ActionOptions {
  label: string
  icon: IconName
  onClick: () => void
  /** 容易误认的入口额外给可见文字，窄屏隐藏但点击区不变。 */
  text?: string
  className?: string
  active?: boolean
  expanded?: boolean
}

/** 顶栏按钮一律带 title 与 aria-label，可见文字只给最容易被误认的入口。 */
function headerAction({ label, icon, onClick, text, className, active, expanded }: ActionOptions) {
  return h('button', {
    type: 'button',
    className: className ? `dsh-readpilot-icon-btn ${className}` : 'dsh-readpilot-icon-btn',
    title: label,
    'aria-label': label,
    'data-active': active === undefined ? undefined : active ? 'true' : 'false',
    'aria-expanded': expanded === undefined ? undefined : expanded ? 'true' : 'false',
    onClick,
  }, h(Icon, { name: icon }), text ? h('span', { className: 'dsh-readpilot-header-label' }, text) : null)
}

/** 功能相近的按钮归为一组，组间留分隔；整组为空时不渲染，避免留下空分隔线。 */
function actionGroup(...actions: any[]) {
  const visible = actions.filter(Boolean)
  return visible.length > 0 ? h('div', { className: 'dsh-readpilot-header-group' }, ...visible) : null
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
  const book = screen.kind === 'book'
  return h('div', { className: 'dsh-readpilot-header' },
    h('div', { className: 'dsh-readpilot-header-main' },
      screen.kind !== 'library'
        ? headerAction({ label: t('back'), icon: 'back', onClick: onBack })
        : null,
      h('div', { style: { minWidth: 0 } },
        h('div', { className: 'dsh-readpilot-title' }, title),
        subtitle ? h('div', { className: 'dsh-readpilot-subtitle' }, subtitle) : null)),
    book
      ? h('div', { className: 'dsh-readpilot-header-workspace' },
        h('button', {
          type: 'button',
          className: 'dsh-readpilot-secondary dsh-readpilot-workspace-btn',
          disabled: openingWorkspace,
          title: openingWorkspace ? t('openingWorkspace') : t('openWorkspace'),
          'aria-label': openingWorkspace ? t('openingWorkspace') : t('openWorkspace'),
          onClick: onOpenWorkspace,
        }, openingWorkspace ? '…' : t('openWorkspace')))
      : null,
    h('div', { className: 'dsh-readpilot-header-actions' },
      actionGroup(
        headerAction({ label: t('helpTitle'), icon: 'help', onClick: onHelp })),
      actionGroup(
        book
          ? headerAction({
            label: t('organizeTitle'),
            icon: 'notes',
            text: t('organizeTitle'),
            className: 'dsh-readpilot-organize-btn',
            active: organizeOpen,
            expanded: organizeOpen,
            onClick: onToggleOrganize,
          })
          : null,
        headerAction({
          label: t('settings'),
          icon: 'settings',
          text: t('settings'),
          className: 'dsh-readpilot-settings-btn',
          active: settingsOpen,
          expanded: settingsOpen,
          onClick: onToggleSettings,
        })),
      actionGroup(
        book && !scanOnly
          ? headerAction({ label: t('search'), icon: 'search', expanded: searchOpen, onClick: onToggleSearch })
          : null,
        book
          ? headerAction({ label: t('companion'), icon: 'companion', text: t('companion'), onClick: onToggleChat })
          : null,
        book && !scanOnly
          ? headerAction({ label: t('bookmark'), icon: 'bookmark', onClick: onBookmark })
          : null,
        book
          ? headerAction({ label: t('toc'), icon: 'toc', onClick: onToggleToc })
          : null),
      actionGroup(
        book
          ? headerAction({ label: t('immersive'), icon: 'immersive', onClick: onToggleImmersive })
          : null)))
}
