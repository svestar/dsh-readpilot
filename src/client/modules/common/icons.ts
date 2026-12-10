import { h } from '../../runtime.ts'

/**
 * Linear icon set drawn on a 24x24 grid with `currentColor`, so icons follow
 * the host theme and the reader palette without per-icon colour rules.
 *
 * `Icon` renders an inline `<svg>` that inherits font size; pass `size` only
 * when an icon must not scale with its label. Icons are decorative by default:
 * the owning button carries `aria-label`.
 */
export type IconName =
  | 'back' | 'help' | 'type' | 'search' | 'companion' | 'bookmark' | 'bookmark-filled'
  | 'toc' | 'chevron-left' | 'chevron-right' | 'chevron-up' | 'chevron-down'
  | 'close' | 'refresh' | 'minus' | 'plus' | 'star' | 'star-filled'
  | 'notes' | 'memory' | 'edit' | 'immersive' | 'settings' | 'more' | 'workspace'

const PATHS: Record<IconName, string> = {
  back: 'M15 5l-7 7 7 7',
  help: 'M9.2 9.3a2.9 2.9 0 1 1 4.3 2.5c-.9.5-1.5 1.1-1.5 2.2M12 17.5v.01',
  type: 'M4 6h16M4 12h16M4 18h10',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14M20 20l-4.5-4.5',
  companion: 'M4 5h16v11H9l-5 4z',
  bookmark: 'M6 4h12v16l-6-4-6 4z',
  'bookmark-filled': 'M6 4h12v16l-6-4-6 4z',
  toc: 'M4 6h16M4 12h16M4 18h10',
  'chevron-left': 'M15 5l-7 7 7 7',
  'chevron-right': 'M9 5l7 7-7 7',
  'chevron-up': 'M5 15l7-7 7 7',
  'chevron-down': 'M5 9l7 7 7-7',
  close: 'M6 6l12 12M18 6L6 18',
  refresh: 'M20 12a8 8 0 1 1-2.6-5.9M20 4v5h-5',
  minus: 'M5 12h14',
  plus: 'M12 5v14M5 12h14',
  star: 'M12 4l2.5 5.3 5.5.7-4 3.9 1 5.6-5-2.7-5 2.7 1-5.6-4-3.9 5.5-.7z',
  'star-filled': 'M12 4l2.5 5.3 5.5.7-4 3.9 1 5.6-5-2.7-5 2.7 1-5.6-4-3.9 5.5-.7z',
  notes: 'M6 3h9l4 4v14H6zM9 12h7M9 16h7',
  memory: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16M12 9v7M9 12h6',
  edit: 'M4 20h4l11-11-4-4L4 16z',
  immersive: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  settings: 'M19.14 12.94a7.07 7.07 0 0 0 0-1.88l2.03-1.58a.5.5 0 0 0 .12-.64l-1.92-3.32a.5.5 0 0 0-.61-.22l-2.39.96a7 7 0 0 0-1.62-.94l-.36-2.54a.5.5 0 0 0-.5-.42H9.11a.5.5 0 0 0-.5.42l-.36 2.54a7 7 0 0 0-1.62.94l-2.39-.96a.5.5 0 0 0-.61.22L1.71 8.8a.5.5 0 0 0 .12.64l2.03 1.58a7.07 7.07 0 0 0 0 1.88L1.83 14.5a.5.5 0 0 0-.12.64l1.92 3.32a.5.5 0 0 0 .61.22l2.39-.96a7 7 0 0 0 1.62.94l.36 2.54a.5.5 0 0 0 .5.42h3.78a.5.5 0 0 0 .5-.42l.36-2.54a7 7 0 0 0 1.62-.94l2.39.96a.5.5 0 0 0 .61-.22l1.92-3.32a.5.5 0 0 0-.12-.64ZM12 15.5A3.5 3.5 0 1 1 15.5 12 3.5 3.5 0 0 1 12 15.5Z',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  workspace: 'M4 6h6l2 2h8v10H4z',
}

const FILLED: IconName[] = ['bookmark-filled', 'star-filled']

export interface IconProps {
  name: IconName
  /** Pixel size; omit to scale with the inherited font size. */
  size?: number
  className?: string
}

export function Icon({ name, size, className }: IconProps) {
  const filled = FILLED.includes(name)
  return h('svg', {
    className: className ? `dsh-readpilot-icon ${className}` : 'dsh-readpilot-icon',
    viewBox: '0 0 24 24',
    width: size,
    height: size,
    fill: filled ? 'currentColor' : 'none',
    stroke: 'currentColor',
    strokeWidth: 1.7,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': 'true',
    focusable: 'false',
  }, h('path', { d: PATHS[name] }))
}
