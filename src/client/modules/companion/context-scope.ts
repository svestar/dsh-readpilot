import { controlRow, scopeCard, segmented, statePill } from './scope-control.ts'
import { roleCardsBlank, switchMemory, switchRole } from './context-switch.ts'
import { roleSourceLabel } from './role-source.ts'
import type { NoteContextToggle, TextFn } from '../../lib/types.ts'
import type { BookNoteState, MemoryMode } from '../../../shared/contracts/companion.ts'
import type { MemoryState } from './use-memory.ts'
import type { RoleControlState } from './use-role.ts'

/** 一种上下文的完整配置：生效状态、一键开关、全局默认、本书覆盖与说明。 */
export interface ContextScope {
  pill: any
  rows: any[]
  hint: string
}

function onOff(t: TextFn) {
  return [
    { value: 'on', label: t('memoryEffectiveOn') },
    { value: 'off', label: t('memoryEffectiveOff') },
  ]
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

export function notesScope(t: TextFn, noteContext: NoteContextToggle): ContextScope {
  const on = noteContext.enabled
  return {
    pill: statePill(on ? t('memoryEffectiveOn') : t('memoryEffectiveOff'), on),
    rows: [
      controlRow(t('featureSwitch'), segmented(onOff(t), on ? 'on' : 'off', noteContext.busy, value => {
        if ((value === 'on') !== on) void noteContext.setBookState(value === 'on' ? 'on' : 'off')
      })),
      controlRow(t('featureGlobal'), segmented(globalRow(t), noteContext.global ? 'on' : 'off', noteContext.busy, value => {
        if ((value === 'on') !== noteContext.global) void noteContext.setGlobal(value === 'on')
      })),
      controlRow(t('featureBook'), segmented(bookRow(t), noteContext.state, noteContext.busy, value => {
        if (value !== noteContext.state) void noteContext.setBookState(value as BookNoteState)
      })),
    ],
    hint: t('featureNotesHint'),
  }
}

export function memoryScope(t: TextFn, memory: MemoryState): ContextScope {
  const status = memory.status
  const on = status?.active === true
  const label = status
    ? (!status.active ? t('memoryEffectiveOff') : status.bookActive ? t('memoryEffectiveOn') : t('memoryEffectiveReader'))
    : null
  return {
    pill: statePill(label, status ? status.active : null),
    rows: [
      controlRow(t('featureSwitch'), segmented(onOff(t), on ? 'on' : 'off', memory.busy || !status, value => {
        if ((value === 'on') !== on) void switchMemory(memory, value === 'on')
      })),
      controlRow(t('featureGlobal'), segmented(globalRow(t), status?.mode ?? null, memory.busy || !status, value => {
        if (value !== status?.mode) void memory.setMode(value as MemoryMode)
      })),
      controlRow(t('featureBook'), segmented(bookRow(t), status?.book ?? null, memory.busy || !status, value => {
        if (value !== status?.book) void memory.setBookState(value as BookNoteState)
      })),
    ],
    hint: status && !status.bookActive && status.readerActive
      ? t('memoryReaderOnlyHint')
      : status && !status.readerActive && status.bookActive
        ? t('memoryOverrideHint')
        : t('memoryReaderFollowsGlobal'),
  }
}

export function roleScope(t: TextFn, role: RoleControlState): ContextScope {
  const status = role.status
  const on = status !== null && status.effectiveSource !== 'default'
  const blank = roleCardsBlank(status)
  return {
    pill: statePill(status ? roleSourceLabel(t, status.effectiveSource) : null, status ? on : null),
    rows: [
      controlRow(t('featureSwitch'), segmented(onOff(t), on ? 'on' : 'off', role.busy || !status || blank, value => {
        if ((value === 'on') !== on) void switchRole(role, value === 'on')
      })),
      controlRow(t('featureGlobal'), segmented([
        { value: 'default', label: t('roleModeDefault') },
        { value: 'custom', label: t('roleModeCustom') },
      ], status ? (status.enabled ? 'custom' : 'default') : null, role.busy || !status, value => {
        if ((value === 'custom') !== status?.enabled) void role.setEnabled(value === 'custom')
      })),
      controlRow(t('featureBook'), segmented([
        { value: 'follow', label: t('roleBookFollow') },
        { value: 'book', label: t('roleBookUse') },
      ], status ? (status.bookEnabled ? 'book' : 'follow') : null, role.busy || !status, value => {
        if ((value === 'book') !== status?.bookEnabled) void role.setBookEnabled(value === 'book')
      })),
    ],
    hint: blank ? t('roleCapsuleUnsetHint') : t('roleSettingsHint'),
  }
}

/** 面板顶部的三张配置卡；设置抽屉用同一份数据再加“管理”入口。 */
export function contextScopeCards(
  t: TextFn,
  noteContext: NoteContextToggle,
  memory: MemoryState,
  role: RoleControlState,
): { notes: any; memory: any; role: any } {
  const notes = notesScope(t, noteContext)
  const memoryBlock = memoryScope(t, memory)
  const roleBlock = roleScope(t, role)
  return {
    notes: scopeCard(t, t('featureNotes'), notes.pill, notes.rows, notes.hint),
    memory: scopeCard(t, t('featureMemory'), memoryBlock.pill, memoryBlock.rows, memoryBlock.hint),
    role: scopeCard(t, t('featureRole'), roleBlock.pill, roleBlock.rows, roleBlock.hint),
  }
}
