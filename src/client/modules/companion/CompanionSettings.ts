import { React, h } from '../../runtime.ts'
import type { NoteAutoApplyToggle, NoteContextToggle, TextFn } from '../../lib/types.ts'
import type { BookNoteState, MemoryMode } from '../../../shared/contracts/companion.ts'
import type { MemoryState } from './use-memory.ts'
import type { RoleControlState } from './use-role.ts'
import { roleSourceLabel } from './role-source.ts'

interface CompanionSettingsProps {
  t: TextFn
  bookTitle: string
  noteContext: NoteContextToggle
  autoApply: NoteAutoApplyToggle
  memory: MemoryState
  role: RoleControlState
  onOpenTab: (tab: 'long' | 'memory' | 'role') => void
  onClose: () => void
}

interface SegmentOption {
  value: string
  label: string
}

function segmented(
  options: SegmentOption[],
  active: string | null,
  disabled: boolean,
  onSelect: (value: string) => void,
) {
  return h('div', { className: 'dsh-readpilot-segmented' },
    options.map(option => h('button', {
      key: option.value,
      type: 'button',
      className: 'dsh-readpilot-segment',
      'data-active': active === option.value ? 'true' : 'false',
      disabled,
      onClick: () => onSelect(option.value),
    }, option.label)))
}

function controlRow(label: string, control: any) {
  return h('div', { className: 'dsh-readpilot-settings-row' },
    h('span', { className: 'dsh-readpilot-settings-row-label' }, label),
    control)
}

function scopeCard(
  t: TextFn,
  title: string,
  effective: any,
  rows: any,
  hint: string,
  onManage: () => void,
) {
  return h('section', { className: 'dsh-readpilot-scope-card' },
    h('div', { className: 'dsh-readpilot-scope-head' },
      h('span', { className: 'dsh-readpilot-scope-title' }, title),
      effective),
    rows,
    h('div', { className: 'dsh-readpilot-scope-foot' },
      h('span', { className: 'dsh-readpilot-settings-hint' }, hint),
      h('button', {
        type: 'button',
        className: 'dsh-readpilot-note-jump',
        onClick: onManage,
      }, t('featureManage'))))
}

function statePill(label: string | null, on: boolean | null) {
  return h('span', {
    className: 'dsh-readpilot-status-pill',
    'data-state': on ? 'on' : 'off',
  }, label ?? '…')
}

export function CompanionSettings({
  t,
  bookTitle,
  noteContext,
  autoApply,
  memory,
  role,
  onOpenTab,
  onClose,
}: CompanionSettingsProps) {
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const memoryStatus = memory.status
  const roleStatus = role.status
  const error = memory.error || role.error
  const memoryLabel = memoryStatus
    ? (!memoryStatus.active
      ? t('memoryEffectiveOff')
      : memoryStatus.bookActive ? t('memoryEffectiveOn') : t('memoryEffectiveReader'))
    : null
  const noteMode = noteContext.global ? 'on' : 'off'
  const memoryMode = memoryStatus?.mode ?? null
  const roleMode = roleStatus ? (roleStatus.enabled ? 'custom' : 'default') : null
  const roleBook = roleStatus ? (roleStatus.bookEnabled ? 'book' : 'follow') : null
  const autoMode = autoApply.enabled ? 'on' : 'off'

  return h('div', {
    className: 'dsh-readpilot-settings-backdrop',
    onClick: (event: any) => {
      if (event.target === event.currentTarget) onClose()
    },
  },
  h('section', { className: 'dsh-readpilot-settings dsh-readpilot-companion-settings' },
    h('header', { className: 'dsh-readpilot-settings-head' },
      h('div', null,
        h('h3', null, t('companionSettingsTitle')),
        h('p', { className: 'dsh-readpilot-settings-hint' },
          `${t('companionSettingsSubtitle')} · ${bookTitle}`)),
      h('button', {
        type: 'button',
        className: 'dsh-readpilot-icon-action',
        title: t('close'),
        'aria-label': t('close'),
        onClick: onClose,
      }, '×')),
    h('p', { className: 'dsh-readpilot-settings-hint' }, t('companionSettingsHint')),
    error ? h('div', { className: 'dsh-readpilot-chat-error' }, error) : null,

    scopeCard(t, t('featureNotes'),
      statePill(noteContext.enabled ? t('memoryEffectiveOn') : t('memoryEffectiveOff'), noteContext.enabled),
      [
        controlRow(t('featureGlobal'), segmented([
          { value: 'off', label: t('memoryModeOff') },
          { value: 'on', label: t('memoryModeOn') },
        ], noteMode, noteContext.busy, value => {
          if ((value === 'on') !== noteContext.global) void noteContext.setGlobal(value === 'on')
        })),
        controlRow(t('featureBook'), segmented([
          { value: 'inherit', label: t('memoryBookInherit') },
          { value: 'on', label: t('memoryBookOn') },
          { value: 'off', label: t('memoryBookOff') },
        ], noteContext.state, noteContext.busy, value => {
          if (value !== noteContext.state) void noteContext.setBookState(value as BookNoteState)
        })),
      ],
      t('featureNotesHint'),
      () => onOpenTab('long')),

    scopeCard(t, t('featureMemory'), statePill(memoryLabel, memoryStatus ? memoryStatus.active : null),
      [
        controlRow(t('featureGlobal'), segmented([
          { value: 'off', label: t('memoryModeOff') },
          { value: 'on', label: t('memoryModeOn') },
        ], memoryMode, memory.busy || !memoryStatus, value => {
          if (value !== memoryMode) void memory.setMode(value as MemoryMode)
        })),
        controlRow(t('featureBook'), segmented([
          { value: 'inherit', label: t('memoryBookInherit') },
          { value: 'on', label: t('memoryBookOn') },
          { value: 'off', label: t('memoryBookOff') },
        ], memoryStatus?.book ?? null, memory.busy || !memoryStatus, value => {
          if (value !== memoryStatus?.book) void memory.setBookState(value as BookNoteState)
        })),
      ],
      memoryStatus && !memoryStatus.bookActive && memoryStatus.readerActive
        ? t('memoryReaderOnlyHint')
        : memoryStatus && !memoryStatus.readerActive && memoryStatus.bookActive
          ? t('memoryOverrideHint')
          : t('memoryReaderFollowsGlobal'),
      () => onOpenTab('memory')),

    scopeCard(t, t('featureRole'),
      statePill(roleStatus ? roleSourceLabel(t, roleStatus.effectiveSource) : null,
        roleStatus ? roleStatus.effectiveSource !== 'default' : null),
      [
        controlRow(t('featureGlobal'), segmented([
          { value: 'default', label: t('roleModeDefault') },
          { value: 'custom', label: t('roleModeCustom') },
        ], roleMode, role.busy || !roleStatus, value => {
          if ((value === 'custom') !== roleStatus?.enabled) void role.setEnabled(value === 'custom')
        })),
        controlRow(t('featureBook'), segmented([
          { value: 'follow', label: t('roleBookFollow') },
          { value: 'book', label: t('roleBookUse') },
        ], roleBook, role.busy || !roleStatus, value => {
          if ((value === 'book') !== roleStatus?.bookEnabled) void role.setBookEnabled(value === 'book')
        })),
      ],
      t('roleSettingsHint'),
      () => onOpenTab('role')),

    h('section', { className: 'dsh-readpilot-scope-card' },
      h('div', { className: 'dsh-readpilot-scope-head' },
        h('span', { className: 'dsh-readpilot-scope-title' }, t('featureAutoApply')),
        statePill(autoApply.enabled ? t('memoryEffectiveOn') : t('memoryEffectiveOff'), autoApply.enabled)),
      controlRow(t('featureGlobal'), segmented([
        { value: 'off', label: t('memoryModeOff') },
        { value: 'on', label: t('memoryModeOn') },
      ], autoMode, autoApply.busy, value => {
        if ((value === 'on') !== autoApply.enabled) autoApply.toggle()
      })),
      h('div', { className: 'dsh-readpilot-scope-foot' },
        h('span', { className: 'dsh-readpilot-settings-hint' }, t('autoApplyNotesHint'))))))
}
