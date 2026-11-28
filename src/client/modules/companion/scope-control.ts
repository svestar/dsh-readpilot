import { h } from '../../runtime.ts'
import type { TextFn } from '../../lib/types.ts'

export interface SegmentOption {
  value: string
  label: string
}

export function segmented(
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

export function controlRow(label: string, control: any) {
  return h('div', { className: 'dsh-readpilot-settings-row' },
    h('span', { className: 'dsh-readpilot-settings-row-label' }, label),
    control)
}

export function scopeCard(
  t: TextFn,
  title: string,
  effective: any,
  rows: any,
  hint: string,
  onManage?: () => void,
) {
  return h('section', { className: 'dsh-readpilot-scope-card' },
    h('div', { className: 'dsh-readpilot-scope-head' },
      h('span', { className: 'dsh-readpilot-scope-title' }, title),
      effective),
    rows,
    h('div', { className: 'dsh-readpilot-scope-foot' },
      h('span', { className: 'dsh-readpilot-settings-hint' }, hint),
      onManage
        ? h('button', {
          type: 'button',
          className: 'dsh-readpilot-note-jump',
          onClick: onManage,
        }, t('featureManage'))
        : null))
}

export function statePill(label: string | null, on: boolean | null) {
  return h('span', {
    className: 'dsh-readpilot-status-pill',
    'data-state': on ? 'on' : 'off',
  }, label ?? '…')
}
