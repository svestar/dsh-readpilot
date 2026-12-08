import type { HostModule } from '../../types.ts'
import { createPrivacyHandlers } from './handlers.ts'
import { createPrivacyService, type PrivacyDependencies } from './service.ts'

export function createPrivacyModule(deps: PrivacyDependencies): {
  module: HostModule
  service: ReturnType<typeof createPrivacyService>
} {
  const service = createPrivacyService(deps)
  return {
    service,
    module: {
      id: 'privacy',
      handlers: createPrivacyHandlers(service),
      tools: [],
    },
  }
}