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
  scanOnly?: boolean
}

interface ActionOptions {
  label: string
  icon: IconName
  onClick: () => void
  /** 可见文字；窄屏隐藏但点击区不变。 */
  text?: string
  active?: boolean
  expanded?: boolean
  disabled?: boolean
  /** 跳转类入口（如工作区）会离开当前页面，样式与就地操作区分开。 */
  variant?: 'nav'
}

/** 顶栏按钮一律带 title 与 aria-label；除返回外都带可见文字，窄屏只隐藏文字。 */
function headerAction({ label, icon, onClick, text, active, expanded, disabled, variant }: ActionOptions) {
  const nav = variant === 'nav'
  return h('button', {
    type: 'button',
    className: nav ? 'dsh-readpilot-icon-btn dsh-readpilot-header-nav' : 'dsh-readpilot-icon-btn',
    title: label,
    'aria-label': label,
    'data-active': active === undefined ? undefined : active ? 'true' : 'false',
    'aria-expanded': expanded === undefined ? undefined : expanded ? 'true' : 'false',
    disabled,
    onClick,
  },
  h(Icon, { name: icon }),
  text ? h('span', { className: 'dsh-readpilot-header-label' }, text) : null,
  nav ? h(Icon, { name: 'chevron-right', className: 'dsh-readpilot-header-nav-arrow' }) : null)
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
    h('div', { className: 'dsh-readpilot-header-actions' },
      book
        ? headerAction({
          label: openingWorkspace ? t('openingWorkspace') : t('openWorkspace'),
          icon: 'workspace',
          text: t('openWorkspace'),
          disabled: openingWorkspace,
          onClick: onOpenWorkspace,
          variant: 'nav',
        })
        : null,
      book && !scanOnly
        ? headerAction({ label: t('search'), icon: 'search', text: t('search'), expanded: searchOpen, onClick: onToggleSearch })
        : null,
      book
        ? headerAction({ label: t('companion'), icon: 'companion', text: t('companion'), onClick: onToggleChat })
        : null,
      book && !scanOnly
        ? headerAction({ label: t('bookmark'), icon: 'bookmark', text: t('bookmark'), onClick: onBookmark })
        : null,
      book
        ? headerAction({ label: t('toc'), icon: 'toc', text: t('toc'), onClick: onToggleToc })
        : null,
      book
        ? headerAction({ label: t('immersive'), icon: 'immersive', text: t('immersiveShort'), onClick: onToggleImmersive })
        : null,
      // 帮助与设置是常驻入口，两个页面都直接列出，不再藏进「更多」。
      headerAction({ label: t('helpTitle'), icon: 'help', text: t('helpTitle'), onClick: onHelp }),
      headerAction({ label: t('settings'), icon: 'settings', text: t('settings'), active: settingsOpen, onClick: onToggleSettings })))
}
