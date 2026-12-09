import { h } from '../../runtime.ts'
import type { TextFn } from '../../lib/types.ts'

export interface LongNotesDisplay {
  exportTools: boolean
}

export const DEFAULT_LONG_NOTES_DISPLAY: LongNotesDisplay = {
  exportTools: true,
}

const LONG_NOTES_DISPLAY_KEY = 'dsh-readpilot.long-notes-display'

export function readLongNotesDisplay(): LongNotesDisplay {
  if (typeof window === 'undefined') return { ...DEFAULT_LONG_NOTES_DISPLAY }
  try {
    const value = JSON.parse(window.localStorage.getItem(LONG_NOTES_DISPLAY_KEY) ?? '{}')
    return {
      exportTools: value.exportTools !== false,
    }
  } catch {
    return { ...DEFAULT_LONG_NOTES_DISPLAY }
  }
}

export function writeLongNotesDisplay(value: LongNotesDisplay): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(LONG_NOTES_DISPLAY_KEY, JSON.stringify(value))
  } catch {
    // A disabled storage policy must not break the page.
  }
}

interface LongNotesDisplaySettingsProps {
  t: TextFn
  display: LongNotesDisplay
  onChange: (value: LongNotesDisplay) => void
}

/** 设置抽屉「阅读」分区里的长笔记显示项；抽屉负责标题、关闭与分区切换。 */
export function LongNotesDisplaySettings({ t, display, onChange }: LongNotesDisplaySettingsProps) {
  return h('section', { className: 'dsh-readpilot-settings-section' },
    h('div', { className: 'dsh-readpilot-settings-label' }, t('longNotesShowSections')),
    h('label', { className: 'dsh-readpilot-settings-check' },
      h('input', {
        type: 'checkbox',
        checked: display.exportTools,
        onChange: () => onChange({ ...display, exportTools: !display.exportTools }),
      }),
      t('longNotesShowExport')),
    h('div', { className: 'dsh-readpilot-long-editor-actions' },
      h('button', {
        type: 'button',
        className: 'dsh-readpilot-note-jump',
        onClick: () => onChange({ ...DEFAULT_LONG_NOTES_DISPLAY }),
      }, t('longNotesShowAll'))))
}
