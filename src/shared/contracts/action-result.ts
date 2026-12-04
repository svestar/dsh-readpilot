export type ActionState =
  | 'accepted'
  | 'queued'
  | 'executing'
  | 'succeeded'
  | 'failed'
  | 'cancelled'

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
  error?: string
  attempts?: number
  message?: string
}
