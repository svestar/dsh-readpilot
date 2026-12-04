import { randomBytes } from 'node:crypto'
import type {
  ReaderAction,
  ReaderActionAck,
  ReaderActionFilter,
  ReaderActionInput,
  ReaderActionReceipt,
  ReaderReceiptFilter,
  ReaderReceiptInput,
} from '../../../shared/contracts/actions.ts'
import type { ActionState } from '../../../shared/contracts/action-result.ts'

export interface ReaderActionStore {
  push(action: ReaderActionInput): ReaderAction
  take(filter?: ReaderActionFilter): ReaderAction[]
  ack(input: ReaderActionAck): ReaderAction | null
  getAction(id: string): ReaderAction | null
  retryAction(id: string): ReaderAction | null
  cancelAction(id: string): ReaderAction | null
  addReceipt(input: ReaderReceiptInput): ReaderActionReceipt
  listReceipts(filter?: ReaderReceiptFilter): ReaderActionReceipt[]
  getReceipt(id: string): ReaderActionReceipt | null
  markUndone(id: string): ReaderActionReceipt | null
}

const ACTIVE_TTL_MS = 120_000
const LEASE_MS = 15_000
const TERMINAL_TTL_MS = 600_000
const MAX_ATTEMPTS = 3
const RECEIPT_TTL_MS = 600_000
const MAX_ACTIONS = 100
const MAX_RECEIPTS = 100

function isActive(state: ActionState): boolean {
  return state === 'accepted' || state === 'queued' || state === 'executing'
}

function snapshot(action: ReaderAction): ReaderAction {
  return { ...action, ...(action.error ? { error: { ...action.error } } : {}) }
}

export function createReaderActionStore(clock: () => number = Date.now): ReaderActionStore {
  let actions: ReaderAction[] = []
  let receipts: ReaderActionReceipt[] = []
  const prune = () => {
    const now = clock()
    for (const action of actions) {
      if (action.state === 'executing' && action.leaseUntil !== undefined && action.leaseUntil <= now) {
        if (action.attempts >= MAX_ATTEMPTS) {
          action.state = 'failed'
          action.error = { message: 'reader did not acknowledge the action', retryable: true }
          action.leaseUntil = undefined
          action.updatedAt = now
        } else {
          action.state = 'queued'
          action.error = { message: 'reader disconnected before acknowledging; retrying', retryable: true }
          action.leaseUntil = undefined
          action.updatedAt = now
        }
      }
      if (isActive(action.state) && now - action.updatedAt > ACTIVE_TTL_MS) {
        action.state = 'failed'
        action.error = { message: 'action expired before a reader executed it', retryable: true }
        action.leaseUntil = undefined
        action.updatedAt = now
      }
    }
    actions = actions
      .filter(action => isActive(action.state) || now - action.updatedAt <= TERMINAL_TTL_MS)
      .slice(-MAX_ACTIONS)
    receipts = receipts.filter(receipt => now - receipt.createdAt <= RECEIPT_TTL_MS).slice(-MAX_RECEIPTS)
  }
  return {
    push(action) {
      prune()
      if (action.dedupeKey) {
        const existing = actions.find(item => item.dedupeKey === action.dedupeKey && isActive(item.state))
        if (existing) return snapshot(existing)
      }
      const now = clock()
      const entry: ReaderAction = {
        ...action,
        id: `action-${randomBytes(5).toString('hex')}`,
        state: 'queued',
        attempts: 0,
        createdAt: now,
        updatedAt: now,
      }
      actions.push(entry)
      return snapshot(entry)
    },
    take(filter = {}) {
      prune()
      const now = clock()
      const taken: ReaderAction[] = []
      for (const action of actions) {
        if (action.state !== 'queued') continue
        if (filter.types && !filter.types.includes(action.type)) continue
        if (action.type === 'notesRefresh' && filter.bookId && action.bookId && action.bookId !== filter.bookId) continue
        action.state = 'executing'
        action.attempts += 1
        action.updatedAt = now
        action.leaseUntil = now + LEASE_MS
        taken.push(snapshot(action))
      }
      return taken
    },
    ack(input) {
      prune()
      const action = actions.find(item => item.id === input.actionId)
      if (!action) return null
      if (action.state === 'executing' && input.attempt === undefined) return snapshot(action)
      if (input.attempt !== undefined && action.attempts !== input.attempt) return snapshot(action)
      if (!isActive(action.state)) return snapshot(action)
      const now = clock()
      action.updatedAt = now
      action.leaseUntil = undefined
      if (input.state === 'succeeded') {
        action.state = 'succeeded'
        action.error = undefined
      } else if (input.state === 'cancelled') {
        action.state = 'cancelled'
        action.error = undefined
      } else {
        const retryable = input.retryable !== false
        const error = { message: input.error ?? 'reader action failed', retryable }
        action.error = error
        if (retryable && action.attempts < MAX_ATTEMPTS) {
          action.state = 'queued'
        } else {
          action.state = 'failed'
        }
      }
      return snapshot(action)
    },
    getAction(id) {
      prune()
      const action = actions.find(item => item.id === id)
      return action ? snapshot(action) : null
    },
    retryAction(id) {
      prune()
      const action = actions.find(item => item.id === id)
      if (!action) return null
      if (action.state !== 'failed') return snapshot(action)
      if (action.error && !action.error.retryable) return snapshot(action)
      action.state = 'queued'
      action.attempts = 0
      action.error = undefined
      action.leaseUntil = undefined
      action.updatedAt = clock()
      return snapshot(action)
    },
    cancelAction(id) {
      prune()
      const action = actions.find(item => item.id === id)
      if (!action) return null
      if (!isActive(action.state)) return snapshot(action)
      action.state = 'cancelled'
      action.error = undefined
      action.leaseUntil = undefined
      action.updatedAt = clock()
      return snapshot(action)
    },
    addReceipt(input) {
      prune()
      const receipt: ReaderActionReceipt = {
        ...input,
        id: `receipt-${randomBytes(5).toString('hex')}`,
        createdAt: clock(),
        undoable: Boolean(input.undo),
      }
      receipts.push(receipt)
      return receipt
    },
    listReceipts(filter = {}) {
      prune()
      const limit = Math.min(Math.max(filter.limit ?? 20, 1), 100)
      return receipts
        .filter(receipt => !filter.bookId || receipt.bookId === filter.bookId)
        .slice()
        .sort((left, right) => right.createdAt - left.createdAt)
        .slice(0, limit)
    },
    getReceipt(id) {
      prune()
      return receipts.find(receipt => receipt.id === id) ?? null
    },
    markUndone(id) {
      prune()
      const receipt = receipts.find(item => item.id === id)
      if (!receipt) return null
      receipt.undoneAt = clock()
      return receipt
    },
  }
}
