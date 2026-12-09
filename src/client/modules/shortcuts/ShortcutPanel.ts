import { Modal, React, h } from '../../runtime.ts'
import { Icon } from '../common/icons.ts'
import { shortcutCommandStates } from './shortcut-catalog.ts'
import { closeShortcutPanel, getShortcutPanel, subscribeShortcutPanel } from './shortcut-panel-store.ts'
import type { TextFn } from '../../lib/types.ts'

interface ShortcutPanelProps {
  t: TextFn
}

/**
 * Every reader command with its keys and current availability. Mounted once in
 * the shell overlay so `?` can open it from the reader without the reader view
 * owning another modal.
 */
export function ShortcutPanel({ t }: ShortcutPanelProps) {
  const [, force] = React.useState(0)
  React.useEffect(() => subscribeShortcutPanel(() => force(value => value + 1)), [])
  const snapshot = getShortcutPanel()
  if (!snapshot.open || !snapshot.availability) return null
  const openSettings = snapshot.openReaderSettings
  const jumpToSettings = () => {
    closeShortcutPanel()
    openSettings?.()
  }
  return h(Modal, {
    open: true,
    onClose: closeShortcutPanel,
    closeLabel: t('close'),
    title: t('shortcutPanelTitle'),
    headless: true,
    className: 'dsh-readpilot-shortcuts',
  },
  h('header', { className: 'dsh-readpilot-shortcuts-head' },
    h('div', null,
      h('h3', null, t('shortcutPanelTitle')),
      h('p', null, t('shortcutPanelIntro'))),
    h('button', {
      type: 'button',
      className: 'dsh-readpilot-icon-btn',
      'aria-label': t('close'),
      onClick: closeShortcutPanel,
    }, h(Icon, { name: 'close' }))),
  h('div', { className: 'dsh-readpilot-shortcuts-list' },
    shortcutCommandStates(snapshot.availability).map(row => h('div', {
      key: row.command.id,
      className: 'dsh-readpilot-shortcut-row',
      'data-available': row.available ? 'true' : 'false',
    },
    h('div', { className: 'dsh-readpilot-shortcut-keys' },
      row.command.keys.map(key => h('kbd', { key, className: 'dsh-readpilot-shortcut-key' }, key))),
    h('div', { className: 'dsh-readpilot-shortcut-main' },
      h('div', { className: 'dsh-readpilot-shortcut-label' }, t(row.command.labelKey)),
      row.noteKey
        ? h('div', { className: 'dsh-readpilot-shortcut-note' },
          row.detail ? `${t(row.noteKey)}（${row.detail}）` : t(row.noteKey))
        : null),
    h('span', {
      className: 'dsh-readpilot-status-pill',
      'data-state': row.available ? 'on' : 'ask',
    }, t(row.available ? 'shortcutAvailable' : 'shortcutUnavailable')),
    row.command.settings && openSettings
      ? h('button', {
        type: 'button',
        className: 'dsh-readpilot-shortcut-settings',
        onClick: jumpToSettings,
      }, t('shortcutOpenSettings'))
      : null))),
  h('footer', { className: 'dsh-readpilot-shortcuts-footer' },
    openSettings
      ? h('button', { type: 'button', className: 'dsh-readpilot-secondary', onClick: jumpToSettings }, t('readerSettings'))
      : null,
    h('button', { type: 'button', className: 'dsh-readpilot-secondary', onClick: closeShortcutPanel }, t('close'))))
}
