const MAX_TEXTS = 64
const MAX_TEXT_CHARS = 8_000
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024
const DEFAULT_TIMEOUT_MS = 20_000

export interface EmbeddingConfig {
  endpoint: string
  model: string
  /** Environment variable holding the bearer token; empty means anonymous. */
  apiKeyEnv?: string
}

/** Provider failure; `retryable` is true only for transient outages. */
export class EmbeddingError extends Error {
  readonly retryable: boolean

  constructor(message: string, retryable = false) {
    super(message)
    this.name = 'EmbeddingError'
    this.retryable = retryable
  }
}

export interface EmbeddingClient {
  readonly model: string
  embed(texts: string[]): Promise<number[][]>
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function vectorOf(value: unknown, index: number): number[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new EmbeddingError(`embedding[${index}] must be a non-empty array`)
  }
  const vector = value.map((item, at) => {
    if (typeof item !== 'number' || !Number.isFinite(item)) {
      throw new EmbeddingError(`embedding[${index}][${at}] must be a finite number`)
    }
    return item
  })
  return vector
}

/**
 * OpenAI-compatible `/embeddings` client.
 *
 * Only the supplied texts leave this machine; the API key is read from the
 * named environment variable and never stored in the plugin data directory.
 */
export function createEmbeddingClient(
  config: EmbeddingConfig,
  options: { env?: Record<string, string | undefined>; fetch?: typeof fetch; timeoutMs?: number } = {},
): EmbeddingClient {
  const endpoint = config.endpoint.trim()
  const model = config.model.trim()
  if (!endpoint) throw new EmbeddingError('semantic search endpoint is not configured')
  if (!model) throw new EmbeddingError('semantic search model is not configured')
  let url: URL
  try {
    url = new URL(endpoint)
  } catch {
    throw new EmbeddingError('semantic search endpoint is not a valid URL')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new EmbeddingError('semantic search endpoint must use http or https')
  }
  const env = options.env ?? process.env
  const fetchImpl = options.fetch ?? fetch
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS

  return {
    model,
    async embed(texts) {
      const inputs = texts.map((text, index) => {
        if (typeof text !== 'string' || !text.trim()) {
          throw new EmbeddingError(`embedding input[${index}] must be a non-empty string`)
        }
        if (text.length > MAX_TEXT_CHARS) {
          throw new EmbeddingError(`embedding input[${index}] exceeds ${MAX_TEXT_CHARS} characters`)
        }
        return text
      })
      if (inputs.length === 0) return []
      if (inputs.length > MAX_TEXTS) throw new EmbeddingError(`at most ${MAX_TEXTS} texts per request`)
      const headers: Record<string, string> = { 'content-type': 'application/json' }
      const key = config.apiKeyEnv ? env[config.apiKeyEnv]?.trim() : ''
      if (key) headers.authorization = `Bearer ${key}`
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), timeoutMs)
      try {
        let response: Response
        try {
          response = await fetchImpl(endpoint, {
            method: 'POST',
            headers,
            body: JSON.stringify({ model, input: inputs, encoding_format: 'float' }),
            signal: controller.signal,
          })
        } catch (error) {
          throw new EmbeddingError(`embedding request failed: ${describe(error)}`, true)
        }
        const length = Number(response.headers.get('content-length') ?? '')
        if (Number.isFinite(length) && length > MAX_RESPONSE_BYTES) {
          throw new EmbeddingError('embedding response is too large')
        }
        let body: string
        try {
          body = await response.text()
        } catch (error) {
          // Headers arrived but the body stream broke; keep the status-based retry semantics.
          if (!response.ok) {
            throw new EmbeddingError(
              `embedding provider returned HTTP ${response.status}: embedding response read failed`,
              response.status === 429 || response.status >= 500,
            )
          }
          throw new EmbeddingError(`embedding response read failed: ${describe(error)}`, true)
        }
        if (!response.ok) {
          const retryable = response.status === 429 || response.status >= 500
          throw new EmbeddingError(
            `embedding provider returned HTTP ${response.status}: ${body.slice(0, 200)}`,
            retryable,
          )
        }
        if (body.length > MAX_RESPONSE_BYTES) {
          throw new EmbeddingError('embedding response is too large')
        }
        let payload: any
        try {
          payload = JSON.parse(body)
        } catch {
          throw new EmbeddingError('embedding provider returned invalid JSON')
        }
        const data = Array.isArray(payload?.data) ? payload.data : null
        if (!data || data.length !== inputs.length) {
          throw new EmbeddingError('embedding provider returned an unexpected number of vectors')
        }
        const slots: unknown[] = new Array(inputs.length)
        for (const item of data) {
          const index = item?.index
          if (!Number.isInteger(index) || index < 0 || index >= inputs.length) {
            throw new EmbeddingError('embedding provider returned an out-of-range vector index')
          }
          if (slots[index] !== undefined) {
            throw new EmbeddingError('embedding provider returned a duplicate vector index')
          }
          slots[index] = item
        }
        const vectors = slots.map((item: any, index) => vectorOf(item?.embedding, index))
        const dimensions = vectors[0]?.length ?? 0
        if (vectors.some(vector => vector.length !== dimensions)) {
          throw new EmbeddingError('embedding provider returned inconsistent dimensions')
        }
        return vectors
      } finally {
        clearTimeout(timer)
      }
    },
  }
}

/** Origin-only display of a configured endpoint; never echoes credentials. */
export function embeddingEndpointOrigin(endpoint: string): string {
  try {
    const url = new URL(endpoint)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : ''
  } catch {
    return ''
  }
}

/** True when the configured endpoint resolves to this machine. */
export function isLocalEndpoint(endpoint: string): boolean {
  try {
    const host = new URL(endpoint).hostname.toLowerCase()
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]'
  } catch {
    return false
  }
}