import { React } from '../../runtime.ts'
import { currentQuote, subscribeQuote } from './conversation-quote.ts'

/** 订阅待发送引用，输入区据此渲染引用卡片。 */
export function useConversationQuote(): string | null {
  return React.useSyncExternalStore(subscribeQuote, currentQuote)
}
