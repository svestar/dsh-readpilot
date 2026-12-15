import { React } from '../../runtime.ts'
import type { StateSetter } from '../../runtime.ts'

interface NewConversationOptions {
  bookId: string | null
  releaseChat: () => void
  setDraft: StateSetter<string>
  setChatError: StateSetter<string>
}

/** A new book conversation exists only as a local draft until its first send. */
export function useNewConversation({
  bookId,
  releaseChat,
  setDraft,
  setChatError,
}: NewConversationOptions) {
  const [newConversation, setNewConversation] = React.useState(false)

  React.useEffect(() => {
    setNewConversation(false)
  }, [bookId])

  const startNewConversation = React.useCallback(() => {
    setNewConversation(true)
    setChatError('')
    setDraft('')
    releaseChat()
  }, [releaseChat, setChatError, setDraft])

  const clearNewConversation = React.useCallback(() => setNewConversation(false), [])

  return { newConversation, startNewConversation, clearNewConversation }
}
