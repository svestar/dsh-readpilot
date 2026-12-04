export type ActionState =
  | 'accepted'
  | 'queued'
  | 'executing'
  | 'succeeded'
  | 'failed'
  | 'cancelled'

export interface ActionResultError {
  message: string
  retryable: boolean
}

export interface ActionResult {
  state: ActionState
  write?: 'accepted' | 'succeeded' | 'failed'
  actionId?: string
  receiptId?: string
  bookId?: string
  bookTitle?: string
  chapterId?: string
  chapterTitle?: string
  offset?: number | null
  note?: unknown
  tags?: string[]
  status?: string | null
  queued?: boolean
  retryable?: boolean
  /** String for draft errors; structured for reader action failures. */
  error?: string | ActionResultError
  attempts?: number
  message?: string
}
