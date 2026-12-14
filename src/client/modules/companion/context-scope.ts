import { h } from '../../runtime.ts'
import { Icon } from '../common/icons.ts'
import { controlRow, segmented, statePill } from './scope-control.ts'
import { roleCardsBlank, roleSourceLabel } from './role-source.ts'
import { memoryPresetOf } from '../../../shared/contracts/companion.ts'
import type { NoteContextToggle, TextFn } from '../../lib/types.ts'
import type { BookNoteState, MemoryMode, MemoryPreset } from '../../../shared/contracts/companion.ts'
import type { RoleBookSource } from '../../../shared/contracts/role.ts'
import type { MemoryState } from './use-memory.ts'
import type { RoleControlState } from './use-role.ts'

/** 一种上下文的完整配置：生效状态、面板与设置抽屉的行与说明。 */
export interface ContextScope {
  pill: any
  /** 面板展开后的行；笔记与角色在这里只改本书。 */
  rows: any[]
  /** 设置抽屉里的行，缺省与面板相同；笔记与角色在这里多一行全局默认。 */
  settingsRows?: any[]
  /** 折叠行右侧的只读小字；没有全局只读信息时不渲染。 */
  readout?: { label: string; value: string }
  hint: string
}

function globalRow(t: TextFn) {
  return [
    { value: 'off', label: t('memoryModeOff') },
    { value: 'on', label: t('memoryModeOn') },
  ]
}

function bookRow(t: TextFn) {
  return [
    { value: 'inherit', label: t('memoryBookInherit') },
    { value: 'on', label: t('memoryBookOn') },
    { value: 'off', label: t('memoryBookOff') },
  ]
}

function presetRow(t: TextFn) {
  return [
    { value: 'both', label: t('memoryPresetBoth') },
    { value: 'global', label: t('memoryPresetGlobal') },
    { value: 'book', label: t('memoryPresetBook') },
    { value: 'none', label: t('memoryPresetNone') },
  ]
}

/** 记忆四态在折叠行与展开行共用同一套短标签。 */
export function presetLabel(t: TextFn, preset: MemoryPreset): string {
  return presetRow(t).find(option => option.value === preset)?.label ?? ''
}

function presetHint(t: TextFn, preset: MemoryPreset): string {
  if (preset === 'both') return t('memoryPresetBothHint')
  if (preset === 'global') return t('memoryReaderOnlyHint')
  if (preset === 'book') return t('memoryOverrideHint')
  return t('memoryPresetNoneHint')
}

export function notesScope(t: TextFn, noteContext: NoteContextToggle): ContextScope {
  const on = noteContext.enabled
  return {
    pill: statePill(on ? t('memoryEffectiveOn') : t('memoryEffectiveOff'), on),
    rows: [
      controlRow(t('featureBook'), segmented(bookRow(t), noteContext.state, noteContext.busy, value => {
        if (value !== noteContext.state) void noteContext.setBookState(value as BookNoteState)
      })),
    ],
    settingsRows: [
      // 设置只管全局：本书覆盖全部放在面板里。
      controlRow(t('featureGlobal'), segmented(globalRow(t), noteContext.global ? 'on' : 'off', noteContext.busy, value => {
        if ((value === 'on') !== noteContext.global) void noteContext.setGlobal(value === 'on')
      })),
    ],
    readout: {
      label: t('featureGlobal'),
      value: noteContext.global ? t('memoryModeOn') : t('memoryModeOff'),
    },
    hint: t('featureNotesHint'),
  }
}

export function memoryScope(t: TextFn, memory: MemoryState): ContextScope {
  const status = memory.status
  const preset = status ? memoryPresetOf(status.readerActive, status.bookActive) : null
  const following = !!status && (status.readerBook ?? 'inherit') === 'inherit' && status.book === 'inherit'
  const disabled = memory.busy || !status
  const rows: any[] = [
    controlRow(t('memoryScopeMode'), segmented([
      { value: 'follow', label: t('memoryFollowGlobal') },
      { value: 'custom', label: t('memoryCustom') },
    ], status ? (following ? 'follow' : 'custom') : null, disabled, value => {
      if ((value === 'follow') !== following) void memory.setBookFollow(value === 'follow')
    })),
  ]
  if (following) {
    rows.push(h('p', { className: 'dsh-readpilot-settings-hint dsh-readpilot-scope-follow' },
      t('memoryFollowGlobalHint'),
      preset ? presetLabel(t, preset) : '…'))
  } else {
    // 自定义时才展开两张卡，各自只作用于本书。
    rows.push(
      controlRow(t('featureGlobalMemory'), segmented([
        { value: 'on', label: t('memoryUseOn') },
        { value: 'off', label: t('memoryUseOff') },
      ], status ? (status.readerActive ? 'on' : 'off') : null, disabled, value => {
        if ((value === 'on') !== status?.readerActive) void memory.setBookReader(value === 'on' ? 'on' : 'off')
      })),
      controlRow(t('featureBookMemory'), segmented([
        { value: 'on', label: t('memoryUseOn') },
        { value: 'off', label: t('memoryUseOff') },
      ], status ? (status.bookActive ? 'on' : 'off') : null, disabled, value => {
        if ((value === 'on') !== status?.bookActive) void memory.setBookState(value === 'on' ? 'on' : 'off')
      })),
    )
  }
  return {
    pill: statePill(preset ? (following ? t('memoryFollowGlobal') : presetLabel(t, preset)) : null, preset ? preset !== 'none' : null),
    rows,
    // 设置只管全局：本书覆盖全部放在面板里。
    settingsRows: [
      controlRow(t('featureGlobal'), segmented(globalRow(t), status?.mode ?? null, disabled, value => {
        if (value !== status?.mode) void memory.setMode(value as MemoryMode)
      })),
    ],
    readout: {
      label: t('featureGlobal'),
      value: status ? (status.mode === 'on' ? t('memoryModeOn') : t('memoryModeOff')) : '…',
    },
    hint: preset ? presetHint(t, preset) : t('memoryReaderFollowsGlobal'),
  }
}

export function roleScope(t: TextFn, role: RoleControlState): ContextScope {
  const status = role.status
  const on = status !== null && status.effectiveSource !== 'default'
  const disabled = role.busy || !status
  const rows: any[] = [
    controlRow(t('featureBook'), segmented([
      { value: 'inherit', label: t('memoryFollowGlobal') },
      { value: 'default', label: t('roleSourceDefault') },
      { value: 'book', label: t('roleSourceBook') },
    ], status ? status.bookSource : null, disabled, value => {
      if (value !== status?.bookSource) void role.setBookSource(value as RoleBookSource)
    })),
  ]
  if (status?.bookSource === 'book' && !status.bookText.trim()) {
    // 本书卡为空时按跟随全局解析，折叠行显示的状态与实际一致，这里说明原因。
    rows.push(h('p', { className: 'dsh-readpilot-settings-hint dsh-readpilot-scope-follow' },
      t('roleBookEmptyFallsBack'),
      roleSourceLabel(t, status.effectiveSource)))
  }
  rows.push(controlRow(t('rolePlayPrompt'), segmented([
    { value: 'on', label: t('memoryModeOn') },
    { value: 'off', label: t('memoryModeOff') },
  ], status ? (status.playPrompt ? 'on' : 'off') : null, disabled, value => {
    if ((value === 'on') !== status?.playPrompt) void role.setPlayPrompt(value === 'on')
  })))
  const playOff = !!status && !status.playPrompt
  rows.push(h('p', {
    // 关闭边界提示后模型会自认角色且没有护栏，必须用警示样式把风险说清楚。
    className: playOff ? 'dsh-readpilot-backup-warning' : 'dsh-readpilot-settings-hint dsh-readpilot-scope-follow',
  }, playOff ? t('rolePlayPromptOffHint') : t('rolePlayPromptHint')))
  return {
    pill: statePill(status ? roleSourceLabel(t, status.effectiveSource) : null, status ? on : null),
    rows,
    // 设置只管全局：本书覆盖全部放在面板里。
    settingsRows: [
      controlRow(t('featureGlobal'), segmented([
        { value: 'default', label: t('roleModeDefault') },
        { value: 'custom', label: t('roleModeCustom') },
      ], status ? (status.enabled ? 'custom' : 'default') : null, role.busy || !status, value => {
        if ((value === 'custom') !== status?.enabled) void role.setEnabled(value === 'custom')
      })),
      controlRow(t('rolePlayPrompt'), segmented([
        { value: 'on', label: t('memoryModeOn') },
        { value: 'off', label: t('memoryModeOff') },
      ], status ? (status.globalPlayPrompt ? 'on' : 'off') : null, disabled, value => {
        if ((value === 'on') !== status?.globalPlayPrompt) void role.setGlobalPlayPrompt(value === 'on')
      })),
    ],
    readout: {
      label: t('featureGlobal'),
      value: status ? (status.enabled ? t('roleModeCustom') : t('roleModeDefault')) : '…',
    },
    hint: roleCardsBlank(status) ? t('roleCapsuleUnsetHint') : t('roleSettingsHint'),
  }
}

/** 面板里笔记与角色只改本书：全局默认只读成折叠行右侧的一行小字，展开时才出现；说明文字退到悬停提示里。 */
function scopeDetails(t: TextFn, scope: ContextScope, onOpenSettings: () => void) {
  return h('details', { className: 'dsh-readpilot-scope-details' },
    h('summary', { title: scope.hint },
      // 标题与状态合成左组占满余量，右侧的只读信息才贴住箭头、不会悬在中间。
      h('span', { className: 'dsh-readpilot-scope-lead' },
        h('span', { className: 'dsh-readpilot-scope-title' }, t('featureScope')),
        scope.pill),
      scope.readout
        ? h('span', { className: 'dsh-readpilot-scope-global' },
          h('span', null, scope.readout.label),
          h('span', null, scope.readout.value),
          h('button', {
            type: 'button',
            className: 'dsh-readpilot-scope-global-link',
            onClick: (event: Event) => {
              // 入口在折叠行里：不拦默认行为会顺带展开或收起这一行。
              event.preventDefault()
              onOpenSettings()
            },
          }, t('scopeEditInSettings')))
        : null,
      h(Icon, { name: 'chevron-down', className: 'dsh-readpilot-scope-chevron' })),
    h('div', { className: 'dsh-readpilot-scope-rows' }, scope.rows))
}

/** 面板顶部的三份配置；设置抽屉用同一份数据排成带边框的卡片再加“管理”入口。 */
export function contextScopeCards(
  t: TextFn,
  noteContext: NoteContextToggle,
  memory: MemoryState,
  role: RoleControlState,
  onOpenSettings: () => void,
): { notes: any; memory: any; role: any } {
  return {
    notes: scopeDetails(t, notesScope(t, noteContext), onOpenSettings),
    memory: scopeDetails(t, memoryScope(t, memory), onOpenSettings),
    role: scopeDetails(t, roleScope(t, role), onOpenSettings),
  }
}
