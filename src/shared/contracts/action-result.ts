export type ActionState =
  | 'accepted'
  | 'queued'
  | 'executing'
  | 'succeeded'
  | 'failed'
  | 'cancelled'

export interface ActionResult {
  state: ActionState
  actionId?: string
  receiptId?: string
  bookId?: string
  bookTitle?: string
  chapterId?: string
  chapterTitle?: string
  offset?: number | null
  note?: unknown
  queued?: boolean
  message?: string
}
