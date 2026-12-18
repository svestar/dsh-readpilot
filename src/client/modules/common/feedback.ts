import { React, createPortal, h } from '../../runtime.ts'
import { messageOf } from '../../lib/helpers.ts'
import { Icon } from './icons.ts'
import type { TextFn } from '../../lib/types.ts'

/**
 * Non-blocking feedback for write operations.
 *
 * Every mutating action reports through `notify` so a success is confirmed and a
 * failure is retryable without leaving the reading surface. This is a local
 * layer rather than the host `Toast` primitive: the host does not document a
 * Toast contract for this runtime, and a write needs an inline action (undo or
 * retry) that outlives a plain message.
 */

export type FeedbackTone = 'success' | 'error'

export interface FeedbackAction {
  label: string
  run: () => void | Promise<void>
}

export interface FeedbackInput {
  tone: FeedbackTone
  message: string
  action?: FeedbackAction
  /** Milliseconds before auto-dismiss; omit to keep the item until dismissed. */
  duration?: number
}

export interface FeedbackItem extends FeedbackInput {
  id: number
}

type Listener = () => void

const DEFAULT_DURATION = 5000
const MAX_ITEMS = 4

let items: FeedbackItem[] = []
let nextId = 1
const listeners = new Set<Listener>()
const timers = new Map<number, ReturnType<typeof setTimeout>>()

function publish(): void {
  for (const listener of [...listeners]) listener()
}

export function dismissFeedback(id: number): void {
  const timer = timers.get(id)
  if (timer !== undefined) {
    clearTimeout(timer)
    timers.delete(id)
  }
  if (!items.some(item => item.id === id)) return
  items = items.filter(item => item.id !== id)
  publish()
}

export function clearFeedback(): void {
  for (const timer of timers.values()) clearTimeout(timer)
  timers.clear()
  items = []
  publish()
}

export function notify(input: FeedbackInput): number {
  const id = nextId++
  items = [...items.slice(-(MAX_ITEMS - 1)), { ...input, id }]
  if (input.duration !== undefined || input.tone === 'success') {
    const duration = input.duration ?? DEFAULT_DURATION
    if (duration > 0 && typeof setTimeout === 'function') {
      timers.set(id, setTimeout(() => dismissFeedback(id), duration))
    }
  }
  publish()
  return id
}

export function subscribeFeedback(listener: Listener): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function getFeedback(): FeedbackItem[] {
  return items
}

export interface FeedbackHostProps {
  t: TextFn
}

/** Renders queued feedback; mount once inside the reader panel. */
export function FeedbackHost({ t }: FeedbackHostProps) {
  const [, force] = React.useState(0)
  React.useEffect(() => subscribeFeedback(() => force(value => value + 1)), [])
  const current = getFeedback()
  if (!current.length || typeof document === 'undefined' || !document.body) return null
  return createPortal(
    h('div', {
      className: 'dsh-readpilot-feedback',
      role: 'status',
      'aria-live': 'polite',
    },
    current.map(item => h('div', {
      key: item.id,
      className: 'dsh-readpilot-feedback-item',
      'data-tone': item.tone,
    },
    h('span', { className: 'dsh-readpilot-feedback-message' }, item.message),
    item.action
      ? h('button', {
        type: 'button',
        className: 'dsh-readpilot-feedback-action',
        onClick: () => {
          dismissFeedback(item.id)
          void Promise.resolve()
            .then(() => item.action?.run())
            .catch(cause => {
              notify({
                tone: 'error',
                message: `${t('error.undo-failed')}${t('errorSeparator')}${messageOf(cause, t)}`,
              })
            })
        },
      }, item.action.label)
      : null,
    h('button', {
      type: 'button',
      className: 'dsh-readpilot-feedback-close',
      'aria-label': t('close'),
      onClick: () => dismissFeedback(item.id),
    }, h(Icon, { name: 'close' }))))),
    document.body)
}
