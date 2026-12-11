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

function buildHint(build: SemanticIndexBuildStatus): string | null {
  if (build.error === 'cancelled') return 'privacyBuildCancelled'
  if (build.error === 'disabled') return 'privacyBuildStopped'
  return build.error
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
  const hint = buildHint(build)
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
    hint
      ? h('p', { className: 'dsh-readpilot-backup-error' },
        hint === 'privacyBuildCancelled' || hint === 'privacyBuildStopped' ? t(hint) : hint)
      : null)
}