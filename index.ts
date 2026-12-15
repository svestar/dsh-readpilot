import z from '@deepseek-ai/schemastery'
import { createApp } from './src/host/app.ts'
import { pluginDataDir, resolveDshHome } from './src/host/home.ts'
import { registerHttp } from './src/host/http.ts'
import { registerTools } from './src/host/register-tools.ts'
import { registerPromptContexts } from './src/host/modules/companion/prompt-contexts.ts'

export const name = 'dsh-readpilot'
export const inject = ['tools']

/**
 * Plugin configuration.
 *
 * Declared as a schema so DSH resolves defaults and rejects bad values before
 * `apply` runs; users override keys in their profile's `cordis.patch.yml`
 * (example in this package's `cordis.patch.yml`).
 */
export interface Config {
  /** Whether the plugin registers its tools, routes and state at all. */
  enabled: boolean
  /** OpenAI-compatible embeddings endpoint; empty disables semantic search. */
  semanticSearchEndpoint: string
  semanticSearchModel: string
  /** Environment variable holding the bearer token for the endpoint. */
  semanticSearchApiKeyEnv: string
}

export const Config = z.object({
  enabled: z.boolean().default(true).description('Enable the plugin.'),
  semanticSearchEndpoint: z.string().default('')
    .description('OpenAI-compatible embeddings endpoint; leave empty to keep literal search.'),
  semanticSearchModel: z.string().default('text-embedding-3-small')
    .description('Embedding model name sent to the endpoint.'),
  semanticSearchApiKeyEnv: z.string().default('DSH_READPILOT_EMBEDDING_KEY')
    .description('Environment variable holding the endpoint bearer token; empty for anonymous.'),
})

export function apply(ctx: any, config: Partial<Config> = {}): void {
  // A disabled plugin registers nothing, so it also writes no state.
  if (config.enabled === false) return

  const app = createApp({
    dataDir: pluginDataDir(resolveDshHome()),
    ctx,
    semanticSearch: {
      endpoint: config.semanticSearchEndpoint ?? '',
      model: config.semanticSearchModel ?? 'text-embedding-3-small',
      apiKeyEnv: config.semanticSearchApiKeyEnv ?? 'DSH_READPILOT_EMBEDDING_KEY',
    },
  })
  void app.api.syncCompanionContexts().catch(() => {})
  void app.api.syncRoleContexts().catch(() => {})
  void app.api.syncPrompt().catch(() => {})
  void app.api.cleanupBlankCompanionSessions().catch(() => {})

  ctx.effect(() => registerTools(ctx, app.modules), 'dsh-readpilot: tools')
  ctx.effect(() => () => app.dispose(), 'dsh-readpilot: dispose')
  if (typeof ctx.on === 'function') {
    ctx.effect(() => ctx.on('session/event', (session: any, event: any) => {
      if (event?.type !== 'turn/start') return
      void app.api.markCompanionSessionStarted(session?.id).catch(() => {})
    }), 'dsh-readpilot: promote companion sessions')
  }

  registerHttp(ctx, app)
  registerPromptContexts(ctx, app.api)
}
