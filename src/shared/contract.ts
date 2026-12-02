/**
 * The HTTP envelope both halves speak.
 *
 * Module-specific endpoints and wire shapes live next to their module (for
 * example `src/shared/contracts/ping.ts`); only what every module shares
 * belongs here.
 */
export interface RpcError {
  code: string
  message: string
  /** True when the same request may succeed if retried. */
  retryable: boolean
  details?: Record<string, unknown>
}

export type RpcResponse<T> =
  | { ok: true; value: T }
  | { ok: false; error: RpcError }
