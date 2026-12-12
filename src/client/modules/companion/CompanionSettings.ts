import { h } from '../../runtime.ts'
import type { NoteAutoApplyToggle, NoteContextToggle, TextFn } from '../../lib/types.ts'
import type { MemoryState } from './use-memory.ts'
import type { RoleControlState } from './use-role.ts'
import { memoryScope, notesScope, roleScope } from './context-scope.ts'
import { controlRow, scopeCard, segmented, statePill } from './scope-control.ts'

interface CompanionSettingsProps {
  t: TextFn
  bookTitle: string
  noteContext: NoteContextToggle
  autoApply: NoteAutoApplyToggle
  memory: MemoryState
  role: RoleControlState
  onOpenTab: (tab: 'long' | 'memory' | 'role') => void
}

/** 设置抽屉「伴读」分区：三张上下文配置卡与自动应用；面板顶部用的是同一份配置。 */
export function CompanionSettings({
  t,
  bookTitle,
  noteContext,
  autoApply,
  memory,
  role,
  onOpenTab,
}: CompanionSettingsProps) {
  const error = memory.error || role.error
  const autoMode = autoApply.enabled ? 'on' : 'off'
  const notes = notesScope(t, noteContext)
  const memoryBlock = memoryScope(t, memory)
  const roleBlock = roleScope(t, role)

  return h('div', { className: 'dsh-readpilot-settings-group' },
    h('p', { className: 'dsh-readpilot-settings-hint' },
      `${t('companionSettingsSubtitle')} · ${bookTitle}`),
    h('p', { className: 'dsh-readpilot-settings-hint' }, t('companionSettingsHint')),
    error ? h('div', { className: 'dsh-readpilot-chat-error' }, error) : null,

    scopeCard(t, t('featureNotes'), notes.pill, notes.settingsRows ?? notes.rows, notes.hint, () => onOpenTab('long')),
    scopeCard(t, t('featureMemory'), memoryBlock.pill, memoryBlock.settingsRows ?? memoryBlock.rows, memoryBlock.hint, () => onOpenTab('memory')),
    scopeCard(t, t('featureRole'), roleBlock.pill, roleBlock.settingsRows ?? roleBlock.rows, roleBlock.hint, () => onOpenTab('role')),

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
        h('span', { className: 'dsh-readpilot-settings-hint' }, t('autoApplyNotesHint')))))
}
