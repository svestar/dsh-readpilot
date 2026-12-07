import { React, createPortal, Modal, Tooltip, h } from '../../runtime.ts'
import type { StateSetter } from '../../runtime.ts'
import type { MutableRef, NoteEditor, NoteRef, Selection, TextFn } from '../../lib/types.ts'
import type { PromptPreset } from '../../../shared/contracts/prompts.ts'

const COLORS = ['yellow', 'green', 'blue', 'pink', 'purple']

interface SelectionToolbarProps {
  t: TextFn
  selection: Selection | null
  onAsk?: () => void
  onTranslate?: () => void
  onNote: () => void
  onHighlight: (color: string) => void
  presets?: PromptPreset[]
  onPreset?: (preset: PromptPreset) => void
  onManagePresets?: () => void
}

const EDGE = 8
const GAP = 10

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

/**
 * 预设菜单默认向下展开；工具栏贴近视口底部时改为向上展开。
 * 只有向上放得下才翻转，否则保持向下并由菜单自身滚动。
 */
export function presetMenuOpensAbove(menu: { bottom: number; height: number }, toolbarTop: number, viewportHeight: number): boolean {
  const overflowsBottom = menu.bottom > viewportHeight - EDGE
  const fitsAbove = toolbarTop - EDGE >= menu.height
  return overflowsBottom && fitsAbove
}

/** Format selected text as a Markdown quote draft with a closing blank line. */
export function quoteDraft(text: string): string {
  return `${text.split('\n').map(line => `> ${line}`).join('\n')}\n\n`
}

export function SelectionToolbar({ t, selection, onAsk, onTranslate, onNote, onHighlight, presets, onPreset, onManagePresets }: SelectionToolbarProps) {
  const menuRef = React.useRef<HTMLDivElement | null>(null)
  const [position, setPosition] = React.useState<{ left: number; top: number } | null>(null)
  const [presetOpen, setPresetOpen] = React.useState(false)
  const [presetKey, setPresetKey] = React.useState('')
  const [menuAbove, setMenuAbove] = React.useState(false)
  const selectionKey = selection
    ? `${selection.x}:${selection.y}:${selection.blockIndex ?? ''}:${selection.text}`
    : ''
  const presetVisible = presetOpen && presetKey === selectionKey

  React.useEffect(() => {
    if (!selection) {
      setPosition(null)
      return
    }
    const menu = menuRef.current
    if (!menu) return
    setPosition(null)
    const place = () => {
      const rect = menu.getBoundingClientRect()
      const above = selection.y - rect.height - GAP
      const below = selection.y + 18
      const top = clamp(
        above >= EDGE ? above : below,
        EDGE,
        Math.max(EDGE, window.innerHeight - rect.height - EDGE),
      )
      const left = clamp(
        selection.x - rect.width / 2,
        EDGE,
        Math.max(EDGE, window.innerWidth - rect.width - EDGE),
      )
      setPosition(previous => previous?.left === left && previous.top === top ? previous : { left, top })
    }
    place()
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(place) : null
    observer?.observe(menu)
    window.addEventListener('resize', place)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', place)
    }
  }, [selection?.x, selection?.y])

  React.useEffect(() => {
    // 工具栏消失（点击其他区域）后清掉子菜单状态，下一次选区只显示工具栏。
    if (!selection) {
      setPresetOpen(false)
      setPresetKey('')
    }
  }, [selection])

  React.useEffect(() => {
    if (!presetVisible) {
      setMenuAbove(false)
      return
    }
    const host = menuRef.current
    const menu = host?.querySelector<HTMLElement>('.dsh-readpilot-preset-menu')
    if (!host || !menu) return
    const rect = menu.getBoundingClientRect()
    setMenuAbove(presetMenuOpensAbove({ bottom: rect.bottom, height: rect.height }, host.getBoundingClientRect().top, window.innerHeight))
  }, [presetVisible])

  if (!selection || !document.body) return null
  // 译文选区与不可锚定的选区不能建正文批注/划线，只保留翻译和提问。
  const anchorable = selection.blockIndex != null && selection.translated !== true
  // The menu is fixed to the viewport. Rendering it in place would let any
  // ancestor with a filter/transform (the glass sidebar's backdrop-filter, for
  // one) become its containing block, so viewport coordinates would land off
  // screen; the body portal keeps the initial containing block.
  return createPortal(h('div', {
    ref: menuRef,
    className: 'dsh-readpilot-selection',
    style: position ? { left: position.left, top: position.top } : { visibility: 'hidden' },
    onMouseDown: (event: any) => {
      event.preventDefault()
      event.stopPropagation()
    },
    onPointerUp: (event: any) => event.stopPropagation(),
  },
  anchorable
    ? h('div', { className: 'dsh-readpilot-selection-colors', role: 'group', 'aria-label': t('highlight') },
      COLORS.map(color => h(Tooltip, {
        key: color,
        label: `${t('highlight')}：${t(`highlight${color[0].toUpperCase()}${color.slice(1)}`)}`,
        side: 'top',
        delayMs: 300,
      },
      h('button', {
        type: 'button',
        className: 'dsh-readpilot-color-btn',
        'data-color': color,
        'aria-label': `${t('highlight')}：${t(`highlight${color[0].toUpperCase()}${color.slice(1)}`)}`,
        onClick: () => onHighlight(color),
      }))))
    : null,
  presets && onPreset
    ? h('div', { className: 'dsh-readpilot-preset-picker' },
      h('button', {
        type: 'button',
        'aria-expanded': presetVisible,
        onClick: () => {
          setPresetOpen(!presetVisible)
          setPresetKey(selectionKey)
        },
      }, t('presetAction')),
      presetVisible
        ? h('div', { className: 'dsh-readpilot-preset-menu', 'data-above': menuAbove ? 'true' : 'false' },
          presets.length > 0
            ? presets.map(preset => h('button', {
              key: preset.id,
              type: 'button',
              onClick: () => {
                setPresetOpen(false)
                onPreset(preset)
              },
            }, preset.title))
            : h('div', { className: 'dsh-readpilot-preset-empty' }, t('presetEmpty')),
          onManagePresets
            ? h('button', {
              type: 'button',
              className: 'dsh-readpilot-preset-manage',
              onClick: () => {
                setPresetOpen(false)
                onManagePresets()
              },
            }, t('managePresets'))
            : null)
        : null)
    : null,
  onAsk ? h('button', { type: 'button', onClick: onAsk }, t('askCompanion')) : null,
  onTranslate ? h('button', { type: 'button', onClick: onTranslate }, t('translateAction')) : null,
  anchorable ? h('button', { type: 'button', onClick: () => onNote() }, t('noteAction')) : null), document.body)
}

interface NoteDialogProps {
  t: TextFn
  noteEditor: NoteEditor | null
  noteDraft: string
  setNoteDraft: StateSetter<string>
  noteColor: string
  setNoteColor: StateSetter<string>
  noteSaving: boolean
  noteError: string
  noteInputRef: MutableRef<HTMLTextAreaElement | null>
  activeBookId: string | null
  deleteNote: (note: NoteRef) => Promise<void> | void
  closeNoteEditor: () => void
  saveNote: () => Promise<void> | void
}

export function NoteDialog({
  t,
  noteEditor,
  noteDraft,
  setNoteDraft,
  noteColor,
  setNoteColor,
  noteSaving,
  noteError,
  noteInputRef,
  activeBookId,
  deleteNote,
  closeNoteEditor,
  saveNote,
}: NoteDialogProps) {
  if (!noteEditor) return null
  const isBookmark = noteEditor.kind === 'bookmark'
  const title = isBookmark ? t('bookmark') : t('annotationTitle')
  return h(Modal, {
    open: true,
    onClose: closeNoteEditor,
    closeLabel: t('close'),
    title,
    headless: true,
    className: 'dsh-readpilot-note-dialog',
  },
  h('h3', null, title),
  h('div', { className: 'dsh-readpilot-note-dialog-quote' }, noteEditor.quote),
  isBookmark
    ? null
    : h('div', { className: 'dsh-readpilot-note-colors', role: 'group', 'aria-label': t('annotationTitle') },
      COLORS.map(color => h('button', {
        key: color,
        type: 'button',
        className: 'dsh-readpilot-color-btn',
        'data-color': color,
        'data-active': noteColor === color ? 'true' : 'false',
        title: t(`highlight${color[0].toUpperCase()}${color.slice(1)}`),
        'aria-label': t(`highlight${color[0].toUpperCase()}${color.slice(1)}`),
        onClick: () => setNoteColor(color),
      }))),
  h('textarea', {
    ref: noteInputRef,
    value: noteDraft,
    rows: 4,
    placeholder: isBookmark ? t('notePlaceholder') : t('annotationPlaceholder'),
    disabled: noteSaving,
    onChange: (event: any) => setNoteDraft(event.target.value),
  }),
  noteError ? h('div', { className: 'dsh-readpilot-note-dialog-error' }, noteError) : null,
  h('div', { className: 'dsh-readpilot-note-dialog-actions' },
    noteEditor.noteId
      ? h('button', {
        type: 'button',
        className: 'dsh-readpilot-secondary',
        disabled: noteSaving,
        onClick: async () => {
          await deleteNote({ id: noteEditor.noteId!, bookId: activeBookId })
          closeNoteEditor()
        },
      }, t('delete'))
      : null,
    h('button', {
      type: 'button',
      className: 'dsh-readpilot-secondary',
      disabled: noteSaving,
      onClick: closeNoteEditor,
    }, t('cancel')),
    h('button', {
      type: 'button',
      className: 'dsh-readpilot-primary',
      disabled: noteSaving || (isBookmark && !noteDraft.trim()),
      onClick: () => void saveNote(),
    }, noteSaving ? t('noteSaving') : t('save'))))
}
