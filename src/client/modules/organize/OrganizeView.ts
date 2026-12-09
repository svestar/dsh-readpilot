import { h } from '../../runtime.ts'
import { segmented } from '../companion/scope-control.ts'
import type { TextFn } from '../../lib/types.ts'

/** 整理态的顶层页签：批注与书签、长笔记、书库整理。 */
export type OrganizeTab = 'marks' | 'long' | 'library'

export const ORGANIZE_TABS: readonly OrganizeTab[] = ['marks', 'long', 'library']

const TAB_LABEL_KEYS: Record<OrganizeTab, string> = {
  marks: 'notes',
  long: 'longNotes',
  library: 'library',
}

interface OrganizeViewProps {
  t: TextFn
  tab: OrganizeTab
  onTab: (tab: OrganizeTab) => void
  onClose: () => void
  marksBody: any
  longNotesBody: any
  libraryBody: any
}

/**
 * 整理态把笔记与书库升为顶层视图：它只叠在阅读画布之上，正文组件保持挂载，
 * 所以返回阅读态时页码、滚动位置与锚点都不需要恢复。
 */
export function OrganizeView({ t, tab, onTab, onClose, marksBody, longNotesBody, libraryBody }: OrganizeViewProps) {
  return h('div', {
    className: 'dsh-readpilot-organize',
    'data-tab': tab,
    role: 'region',
    'aria-label': t('organizeTitle'),
  },
  h('header', { className: 'dsh-readpilot-organize-head' },
    h('h3', null, t('organizeTitle')),
    segmented(
      ORGANIZE_TABS.map(item => ({ value: item, label: t(TAB_LABEL_KEYS[item]) })),
      tab,
      false,
      value => onTab(value as OrganizeTab),
    ),
    h('button', {
      type: 'button',
      className: 'dsh-readpilot-secondary dsh-readpilot-organize-close',
      onClick: onClose,
    }, t('organizeBackToReading'))),
  h('div', { className: 'dsh-readpilot-organize-body' },
    tab === 'marks' ? marksBody : tab === 'long' ? longNotesBody : libraryBody))
}
