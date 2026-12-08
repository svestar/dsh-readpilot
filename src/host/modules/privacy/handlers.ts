import { PRIVACY_ENDPOINTS } from '../../../shared/contracts/privacy.ts'
import type { RpcHandler } from '../../types.ts'
import type { createPrivacyService } from './service.ts'

export function createPrivacyHandlers(
  service: ReturnType<typeof createPrivacyService>,
): Record<string, RpcHandler> {
  return {
    [PRIVACY_ENDPOINTS.privacyState]: () => service.privacyState(),
    [PRIVACY_ENDPOINTS.privacyConsent]: payload => service.privacyConsent(payload as any),
    [PRIVACY_ENDPOINTS.privacySetSemantic]: payload => service.privacySetSemantic(payload as any),
    [PRIVACY_ENDPOINTS.privacySetSemanticConfig]: payload => service.privacySetSemanticConfig(payload as any),
    [PRIVACY_ENDPOINTS.semanticBuildIndex]: () => service.semanticBuildIndex(),
    [PRIVACY_ENDPOINTS.semanticCancelBuild]: () => service.semanticCancelBuild(),
    [PRIVACY_ENDPOINTS.privacyClear]: payload => service.privacyClear(payload as any),
  }
}