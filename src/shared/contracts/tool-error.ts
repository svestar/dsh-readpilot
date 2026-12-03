/** Failure shape every Agent tool should be able to expose. */
export interface ToolError {
  code: string
  message: string
  retryable: boolean
  details?: Record<string, unknown>
}
