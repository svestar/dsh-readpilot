import { React, h } from '../../runtime.ts'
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
  /** 可见文字；窄屏隐藏但点击区不变。 */
  text?: string
  active?: boolean
  expanded?: boolean
  disabled?: boolean
  /** 跳转类入口（如工作区）会离开当前页面，样式与就地操作区分开。 */
  variant?: 'nav'
}

interface MenuItemOptions {
  label: string
  icon: IconName
  onClick: () => void
  /** 对应面板已打开时高亮，保留整理态与设置抽屉的原入口提示。 */
  active?: boolean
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

/** 「更多」菜单项：图标 + 文字，文字不随窄屏隐藏。 */
function moreMenuItem({ label, icon, onClick, active }: MenuItemOptions) {
  return h('button', {
    key: label,
    type: 'button',
    className: 'dsh-readpilot-more-item',
    'data-active': active ? 'true' : 'false',
    onClick,
  }, h(Icon, { name: icon }), h('span', null, label))
}

/** 指针落在「更多」按钮或它的菜单之外时关闭菜单。 */
export function outsideMoreMenu(target: EventTarget | null): boolean {
  const element = target && typeof (target as Element).closest === 'function'
    ? target as Element
    : null
  return element === null || element.closest('.dsh-readpilot-more') === null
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
  const [moreOpen, setMoreOpen] = React.useState(false)
  React.useEffect(() => {
    if (!moreOpen) return
    const close = () => setMoreOpen(false)
    const onPointerDown = (event: Event) => {
      if (outsideMoreMenu(event.target)) close()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      // 菜单打开时 Esc 只关菜单，不让阅读页按键同时收起搜索或清除选区。
      event.preventDefault()
      close()
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [moreOpen])

  const moreItems: MenuItemOptions[] = [
    { label: t('helpTitle'), icon: 'help', onClick: onHelp },
    { label: t('organizeTitle'), icon: 'notes', onClick: onToggleOrganize, active: organizeOpen },
    { label: t('settings'), icon: 'settings', onClick: onToggleSettings, active: settingsOpen },
  ]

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
      book
        ? h('div', { className: 'dsh-readpilot-more' },
          headerAction({
            label: t('more'),
            icon: 'more',
            text: t('more'),
            active: moreOpen,
            expanded: moreOpen,
            onClick: () => setMoreOpen(open => !open),
          }),
          moreOpen
            ? h('div', { className: 'dsh-readpilot-more-menu' },
              moreItems.map(item => moreMenuItem({
                ...item,
                onClick: () => {
                  setMoreOpen(false)
                  item.onClick()
                },
              })))
            : null)
        : null,
      // 书库页只有帮助与设置两项，直接列出比藏进「更多」更快。
      book ? null : headerAction({ label: t('helpTitle'), icon: 'help', text: t('helpTitle'), onClick: onHelp }),
      book ? null : headerAction({ label: t('settings'), icon: 'settings', text: t('settings'), active: settingsOpen, onClick: onToggleSettings })))
}
