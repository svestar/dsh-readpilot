import { React, h } from '../../runtime.ts'
import type { TextFn } from '../../lib/types.ts'
import type { PrivacySetSemanticConfigInput, SemanticSearchState } from '../../../shared/contracts/privacy.ts'

export interface PrivacyConfigFormProps {
  t: TextFn
  semantic: SemanticSearchState
  busy: boolean
  onSave(config: PrivacySetSemanticConfigInput): Promise<void>
}

function field(t: TextFn, label: string, value: string, onChange: (value: string) => void, placeholder?: string) {
  return h('label', { className: 'dsh-readpilot-backup-field' },
    h('span', null, label),
    h('input', {
      value,
      placeholder: placeholder ?? '',
      spellCheck: false,
      autoComplete: 'off',
      onChange: (event: any) => onChange(event.target.value),
    }))
}

/** Endpoint/model/key-env editor; saving invalidates consent on any change. */
export function PrivacyConfigForm({ t, semantic, busy, onSave }: PrivacyConfigFormProps) {
  const [endpoint, setEndpoint] = React.useState(semantic.endpointUrl)
  const [model, setModel] = React.useState(semantic.model)
  const [apiKeyEnv, setApiKeyEnv] = React.useState(semantic.apiKeyEnv)

  React.useEffect(() => {
    setEndpoint(semantic.endpointUrl)
    setModel(semantic.model)
    setApiKeyEnv(semantic.apiKeyEnv)
  }, [semantic.endpointUrl, semantic.model, semantic.apiKeyEnv])

  return h('div', { className: 'dsh-readpilot-settings-section' },
    h('div', { className: 'dsh-readpilot-settings-label' }, t('privacyConfigTitle')),
    h('p', { className: 'dsh-readpilot-settings-hint' }, t('privacyConfigHint')),
    field(t, t('privacyConfigEndpoint'), endpoint, setEndpoint, 'https://example.com/v1/embeddings'),
    field(t, t('privacyConfigModel'), model, setModel, 'text-embedding-3-small'),
    field(t, t('privacyConfigApiKeyEnv'), apiKeyEnv, setApiKeyEnv, 'DSH_READPILOT_EMBEDDING_KEY'),
    h('div', { className: 'dsh-readpilot-backup-actions' },
      h('button', {
        type: 'button',
        className: 'dsh-readpilot-secondary',
        disabled: busy,
        onClick: () => void onSave({ endpoint, model, apiKeyEnv }),
      }, t('privacyConfigSave'))))
}