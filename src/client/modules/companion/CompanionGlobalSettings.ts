import { h } from '../../runtime.ts'
import type { TextFn } from '../../lib/types.ts'
import type { CompanionSettings, MemoryMode } from '../../../shared/contracts/companion.ts'
import { controlRow, scopeCard, segmented, statePill } from './scope-control.ts'

interface CompanionGlobalSettingsProps {
  t: TextFn
  settings: CompanionSettings
  busy: boolean
  error: string
  onNotesGlobal: (enabled: boolean) => void
  onMemoryMode: (mode: MemoryMode) => void
  onRoleEnabled: (enabled: boolean) => void
  onRolePlayPrompt: (enabled: boolean) => void
  onAutoApply: () => void
}

/** 设置抽屉「伴读」分区里没有打开书时的全局默认；抽屉负责标题、关闭与分区切换。 */
export function CompanionGlobalSettings({
  t,
  settings,
  busy,
  error,
  onNotesGlobal,
  onMemoryMode,
  onRoleEnabled,
  onRolePlayPrompt,
  onAutoApply,
}: CompanionGlobalSettingsProps) {
  const notesOn = settings.notesGlobal === true
  const memoryOn = settings.memory.mode === 'on'
  const roleOn = settings.roles.enabled

  return h('div', { className: 'dsh-readpilot-settings-group' },
    h('p', { className: 'dsh-readpilot-settings-hint' }, t('companionGlobalSubtitle')),
    h('p', { className: 'dsh-readpilot-settings-hint' }, t('companionGlobalNoBook')),
    error ? h('div', { className: 'dsh-readpilot-chat-error' }, error) : null,

    scopeCard(t, t('featureNotes'),
      statePill(notesOn ? t('memoryEffectiveOn') : t('memoryEffectiveOff'), notesOn),
      [controlRow(t('featureGlobal'), segmented([
        { value: 'off', label: t('memoryModeOff') },
        { value: 'on', label: t('memoryModeOn') },
      ], notesOn ? 'on' : 'off', busy, value => {
        if ((value === 'on') !== notesOn) onNotesGlobal(value === 'on')
      }))],
      t('featureNotesHint')),

    scopeCard(t, t('featureMemory'),
      statePill(memoryOn ? t('memoryEffectiveOn') : t('memoryEffectiveOff'), memoryOn),
      [controlRow(t('featureGlobal'), segmented([
        { value: 'off', label: t('memoryModeOff') },
        { value: 'on', label: t('memoryModeOn') },
      ], memoryOn ? 'on' : 'off', busy, value => {
        if ((value === 'on') !== memoryOn) onMemoryMode(value as MemoryMode)
      }))],
      t('memoryReaderFollowsGlobal')),

    scopeCard(t, t('featureRole'),
      statePill(roleOn ? t('roleModeCustom') : t('roleModeDefault'), roleOn),
      [
        controlRow(t('featureGlobal'), segmented([
          { value: 'default', label: t('roleModeDefault') },
          { value: 'custom', label: t('roleModeCustom') },
        ], roleOn ? 'custom' : 'default', busy, value => {
          if ((value === 'custom') !== roleOn) onRoleEnabled(value === 'custom')
        })),
        controlRow(t('rolePlayPrompt'), segmented([
          { value: 'on', label: t('memoryModeOn') },
          { value: 'off', label: t('memoryModeOff') },
        ], settings.roles.playPrompt ? 'on' : 'off', busy, value => {
          if ((value === 'on') !== settings.roles.playPrompt) onRolePlayPrompt(value === 'on')
        })),
      ],
      t('roleGlobalSettingsHint')),

    h('section', { className: 'dsh-readpilot-scope-card' },
      h('div', { className: 'dsh-readpilot-scope-head' },
        h('span', { className: 'dsh-readpilot-scope-title' }, t('featureAutoApply')),
        statePill(settings.autoApplyNotes ? t('memoryEffectiveOn') : t('memoryEffectiveOff'), settings.autoApplyNotes)),
      controlRow(t('featureGlobal'), segmented([
        { value: 'off', label: t('memoryModeOff') },
        { value: 'on', label: t('memoryModeOn') },
      ], settings.autoApplyNotes ? 'on' : 'off', busy, value => {
        if ((value === 'on') !== settings.autoApplyNotes) onAutoApply()
      })),
      h('div', { className: 'dsh-readpilot-scope-foot' },
        h('span', { className: 'dsh-readpilot-settings-hint' }, t('autoApplyNotesHint')))))
}
