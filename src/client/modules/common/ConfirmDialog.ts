import { Modal, h } from '../../runtime.ts'
import type { TextFn } from '../../lib/types.ts'

interface ConfirmDialogProps {
  t: TextFn
  message: string
  onConfirm: () => void
  onCancel: () => void
  /** 动作语义不是普通确认时覆盖文案，例如隐私同意要写明“同意”。 */
  title?: string
  confirmLabel?: string
}

/** Host Modal based confirmation used by long-note destructive actions. */
export function ConfirmDialog({ t, message, onConfirm, onCancel, title, confirmLabel }: ConfirmDialogProps) {
  if (!message) return null
  return h(Modal, {
    open: true,
    onClose: onCancel,
    closeLabel: t('cancel'),
    title: title ?? t('confirmTitle'),
    description: message,
    footer: h('div', { className: 'dsh-readpilot-confirm-actions' },
      h('button', { type: 'button', className: 'dsh-readpilot-secondary',
        onClick: onCancel,
      }, t('cancel')),
      h('button', { type: 'button', className: 'dsh-readpilot-primary',
        onClick: onConfirm,
      }, confirmLabel ?? t('confirmAction'))),
  })
}
