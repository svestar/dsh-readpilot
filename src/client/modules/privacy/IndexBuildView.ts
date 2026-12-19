import { h } from '../../runtime.ts'
import type { TextFn } from '../../lib/types.ts'
import type {
  PrivacyCacheStats,
  SemanticIndexBuildStatus,
  SemanticSearchState,
} from '../../../shared/contracts/privacy.ts'

export interface IndexBuildViewProps {
  t: TextFn
  semantic: SemanticSearchState
  caches: PrivacyCacheStats
  build: SemanticIndexBuildStatus
  busy: boolean
  onStart(): Promise<void>
  onCancel(): Promise<void>
}

/** Map host error codes to localized keys; never render raw error text. */
function buildHintKey(error: string | null): string | null {
  switch (error) {
    case null: return null
    case 'cancelled': return 'privacyBuildCancelled'
    case 'disabled': return 'privacyBuildStopped'
    case 'embedding-failed': return 'privacyBuildEmbeddingFailed'
    case 'book-too-large':
    case 'pdf-too-many-pages':
      return 'privacyBuildBookTooLarge'
    case 'unsupported-format':
    case 'invalid-pdf':
    case 'corrupt-pdf':
    case 'encrypted-pdf':
    case 'invalid-epub':
    case 'invalid-text':
      return 'privacyBuildBookInvalid'
    default: return 'privacyBuildError'
  }
}

/** Explicit library indexing with progress and cancellation. */
export function IndexBuildView({
  t,
  semantic,
  caches,
  build,
  busy,
  onStart,
  onCancel,
}: IndexBuildViewProps) {
  const disabled = busy || build.running || !semantic.enabled || semantic.totalBooks === 0
  const hintKey = buildHintKey(build.error)
  return h('div', { className: 'dsh-readpilot-settings-section' },
    h('div', { className: 'dsh-readpilot-settings-label' }, t('privacyBuildTitle')),
    h('p', { className: 'dsh-readpilot-settings-hint' }, t('privacyBuildHint')),
    h('p', { className: 'dsh-readpilot-settings-hint' },
      `${t('privacyBuildIndexed')} ${caches.semanticBooks}/${semantic.totalBooks}`),
    !semantic.enabled
      ? h('p', { className: 'dsh-readpilot-settings-hint' }, t('privacyBuildDisabled'))
      : semantic.totalBooks === 0
        ? h('p', { className: 'dsh-readpilot-settings-hint' }, t('privacyBuildEmpty'))
        : null,
    build.running
      ? h('p', { className: 'dsh-readpilot-settings-hint' },
        `${t('privacyBuildProgress')} ${build.done}/${build.total} · ${t('privacyBuildIndexed')} ${build.indexed} · ${t('privacyBuildSkipped')} ${build.skipped} · ${t('privacyBuildFailed')} ${build.failed}`)
      : null,
    h('div', { className: 'dsh-readpilot-backup-actions' },
      build.running
        ? h('button', {
          type: 'button',
          className: 'dsh-readpilot-secondary',
          disabled: busy,
          onClick: () => void onCancel(),
        }, t('privacyBuildCancel'))
        : h('button', {
          type: 'button',
          className: 'dsh-readpilot-secondary',
          disabled,
          onClick: () => void onStart(),
        }, t('privacyBuildStart'))),
    hintKey
      ? h('p', { className: 'dsh-readpilot-backup-error' }, t(hintKey))
      : null)
}