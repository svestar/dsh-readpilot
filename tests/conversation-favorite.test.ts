import test from 'node:test'
import assert from 'node:assert/strict'
import { createFavoriteHandler, findFavoriteTurn, renderFavoriteNote, renderFavoriteTitle } from '../src/host/modules/notes/favorite.ts'
import { bindRuntime } from '../src/client/runtime.ts'
import { CONVERSATION_FAVORITE_CACHE_MAX_ENTRIES, CONVERSATION_FAVORITE_CACHE_TTL_MS, ConversationFavorite, invalidateConversationFavoriteBinding, invalidateConversationFavoriteBindings } from '../src/client/modules/companion/ConversationFavorite.ts'
import type { CallRpc } from '../src/client/lib/types.ts'

const STAMP = new Date(2026, 10, 16, 21, 40, 12).getTime()

function events(): any[] {
  return [
    { type: 'turn/start', seq: 1, time: 1, data: { turn: 1 } },
    { type: 'user/message', seq: 2, time: 2, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '给我这本书的导读' }] } },
    { type: 'assistant/message', seq: 3, time: STAMP, data: { turn: 1, step: 1, message: { id: 'm1', content: [{ type: 'text', text: '这是一段导读。' }] } } },
  ]
}

test('conversation_favorite_pairs_question_and_answer', () => {
  const turn = findFavoriteTurn(events(), 'm1')
  assert.equal(turn.question, '给我这本书的导读')
  assert.equal(turn.answer, '这是一段导读。')
  assert.equal(turn.time, STAMP)
})

test('conversation_favorite_rejects_missing_message', () => {
  assert.throws(() => findFavoriteTurn(events(), 'missing'), (error: any) => error.code === 'message-not-found')
})

test('conversation_favorite_rejects_empty_answer', () => {
  const input = events()
  input[2].data.message.content = []
  assert.throws(() => findFavoriteTurn(input, 'm1'), (error: any) => error.code === 'favorite-empty')
})

test('conversation_favorite_renders_topic_note', () => {
  const note = renderFavoriteNote({ bookTitle: '三体', question: '给我这本书的导读', answer: '这是一段导读。', time: STAMP })
  assert.equal(note.title, renderFavoriteTitle(STAMP))
  assert.ok(note.title.startsWith('对话收藏 '))
  assert.ok(note.body.includes('> 收藏自《三体》伴读对话'))
  assert.ok(note.body.includes('## 我的问题'))
  assert.ok(note.body.includes('给我这本书的导读'))
  assert.ok(note.body.includes('## 伴读回答'))
  assert.ok(note.body.includes('这是一段导读。'))
})

test('conversation_favorite_handler_creates_long_note', async () => {
  let created: any
  let refreshed = ''
  const handler = createFavoriteHandler({
    ctx: { get: () => ({ readSession: async () => ({ events: events() }) }) },
    sessionBook: async () => ({ bookId: 'b1', title: '三体' }),
    resolveBook: async () => ({ id: 'b1', title: '三体' }) as any,
    store: async () => ({
      create: async (book: any, input: any) => { created = { book, input }; return { note: { id: 'note-1' }, body: input.body, hash: 'hash' } },
    }) as any,
    refreshNotes: async (bookId: string) => { refreshed = bookId },
  })
  const result = await handler.favoriteConversation({ sessionId: 's1', messageId: 'm1' })
  assert.equal(created.book.id, 'b1')
  assert.equal(created.input.kind, 'topic')
  assert.ok(created.input.title.startsWith('对话收藏 '))
  assert.ok(created.input.body.includes('这是一段导读。'))
  assert.equal(refreshed, 'b1')
  assert.equal(result.note.id, 'note-1')
})

interface FavoriteEffect { deps?: readonly unknown[]; run: () => void | (() => void); cleanup?: () => void; mounted: boolean }

/** 只覆盖收藏按钮用到的 state/effect；每次 mount 都是独立组件实例，可共享同一运行时并发挂载。 */
function createFavoriteHarness() {
  ensureFavoriteRuntime()
  const states: any[] = [], effects: FavoriteEffect[] = []
  let hookIndex = 0, effectIndex = 0, pending: number[] = []
  const instance = {
    state(initial: any) {
      const index = hookIndex++
      if (!(index in states)) states[index] = typeof initial === 'function' ? initial() : initial
      return [states[index], (value: any) => { states[index] = typeof value === 'function' ? value(states[index]) : value }]
    },
    effect(run: () => void | (() => void), deps?: readonly unknown[]) {
      const index = effectIndex++, previous = effects[index]
      const changed = !previous?.mounted || !deps || !previous.deps
        || deps.length !== previous.deps.length
        || deps.some((value, position) => !Object.is(value, previous.deps![position]))
      effects[index] = { deps, run, cleanup: previous?.cleanup, mounted: previous?.mounted ?? false }
      if (changed) pending.push(index)
    },
  }
  return {
    render(call: CallRpc, sessionId: string) {
      hookIndex = 0; effectIndex = 0; pending = []; activeFavorite = instance
      return ConversationFavorite({ t: key => key, call, sessionId, messageId: 'm1' })
    },
    flush() {
      activeFavorite = instance
      const queue = pending; pending = []
      for (const index of queue) {
        const slot = effects[index]
        slot.cleanup?.()
        const cleanup = slot.run()
        slot.cleanup = typeof cleanup === 'function' ? cleanup : undefined
        slot.mounted = true
      }
    },
    unmount() { for (const slot of effects) slot.cleanup?.() },
  }
}

let activeFavorite: { state(initial: any): any; effect(run: () => void | (() => void), deps?: readonly unknown[]): void } | null = null
let favoriteRuntimeBound = false

function ensureFavoriteRuntime() {
  if (favoriteRuntimeBound) return
  favoriteRuntimeBound = true
  bindRuntime((name: string) => {
    if (name === 'react') {
      return {
        createElement: (type: any, props: any, ...children: any[]) => ({ type, props: props ?? {}, children }),
        useState: (initial: any) => activeFavorite!.state(initial),
        useEffect: (run: () => void | (() => void), deps?: readonly unknown[]) => activeFavorite!.effect(run, deps),
      }
    }
    if (name === 'react-dom') return { createPortal: (node: any) => node }
    if (name === '@deepseek-ai/dsh-client-ui-primitives/client') return { Modal: 'Modal', Tooltip: 'Tooltip', Toast: 'Toast' }
    throw new Error(`unexpected require: ${name}`)
  })
}

const settle = () => new Promise(resolve => setImmediate(resolve))

async function mountFavorite(call: CallRpc, sessionId: string) {
  const harness = createFavoriteHarness()
  harness.render(call, sessionId)
  harness.flush()
  await settle()
  return { harness, tree: harness.render(call, sessionId) }
}

test('conversation_favorite_retries_after_unbound_lookup', async () => {
  const sessionId = 'favorite-unbound-session'
  const calls: string[] = []
  let bound = false
  const call: CallRpc = async () => {
    calls.push('sessionBook')
    return bound ? { bookId: 'b1', title: '三体' } : null
  }
  const first = await mountFavorite(call, sessionId)
  assert.equal(first.tree, null)
  assert.equal(calls.length, 1)
  first.harness.unmount()
  bound = true
  const second = await mountFavorite(call, sessionId)
  assert.equal(calls.length, 2, '未绑定结果不缓存，重新挂载后应再次查询')
  assert.equal(second.tree?.type, 'button')
  assert.equal(second.tree?.props.className, 'dsh-readpilot-chat-favorite')
})

test('conversation_favorite_retries_after_failed_lookup', async () => {
  const sessionId = 'favorite-failed-session'
  const calls: string[] = []
  let fail = true
  const call: CallRpc = async () => {
    calls.push('sessionBook')
    if (fail) throw new Error('network')
    return { bookId: 'b1', title: '三体' }
  }
  const first = await mountFavorite(call, sessionId)
  assert.equal(first.tree, null)
  assert.equal(calls.length, 1)
  first.harness.unmount()
  fail = false
  const second = await mountFavorite(call, sessionId)
  assert.equal(calls.length, 2, '失败结果不缓存，重新挂载后应再次查询')
  assert.equal(second.tree?.type, 'button')
})

test('conversation_favorite_refreshes_after_binding_change', async () => {
  const sessionId = 'favorite-rebound-session'
  const calls: string[] = []
  let binding: { bookId: string; title?: string } | null = { bookId: 'b1', title: '三体' }
  const call: CallRpc = async () => {
    calls.push('sessionBook')
    return binding
  }
  const harness = createFavoriteHarness()
  const mountPass = () => {
    harness.render(call, sessionId)
    harness.flush()
    return harness.render(call, sessionId)
  }
  mountPass()
  await settle()
  assert.equal(harness.render(call, sessionId)?.type, 'button')
  binding = null
  invalidateConversationFavoriteBindings()
  assert.equal(mountPass(), null, '解除绑定后挂载中的按钮立刻隐藏')
  await settle()
  assert.equal(harness.render(call, sessionId), null, '解除绑定后重新查询仍隐藏')
  assert.equal(calls.length, 2)
  binding = { bookId: 'b2', title: '球状闪电' }
  invalidateConversationFavoriteBindings()
  assert.equal(mountPass(), null, '改绑后先隐藏等待重新查询')
  await settle()
  assert.equal(harness.render(call, sessionId)?.type, 'button')
  assert.equal(calls.length, 3, '改绑到其他书后重新查询绑定')
  harness.unmount()
})

test('conversation_favorite_shares_cached_lookup_across_rows', async () => {
  const sessionId = 'favorite-shared-rows-session'
  const calls: string[] = []
  const call: CallRpc = async () => {
    calls.push('sessionBook')
    return { bookId: 'b1', title: '三体' }
  }
  const rows = [createFavoriteHarness(), createFavoriteHarness(), createFavoriteHarness()]
  for (const row of rows) {
    row.render(call, sessionId)
    row.flush()
    await settle()
    assert.equal(row.render(call, sessionId)?.type, 'button')
  }
  assert.equal(calls.length, 1, '长对话多行同绑定版本共享一次 sessionBook 查询')
  for (const row of rows) row.unmount()
  const later = createFavoriteHarness()
  later.render(call, sessionId)
  later.flush()
  await settle()
  assert.equal(later.render(call, sessionId)?.type, 'button')
  assert.equal(calls.length, 1, '成功结果跨挂载复用')
  later.unmount()
})

test('conversation_favorite_deduplicates_concurrent_lookups', async () => {
  const sessionId = 'favorite-concurrent-session'
  const calls: string[] = []
  let release!: (value: any) => void
  const pending = new Promise(resolve => { release = resolve })
  const call: CallRpc = () => {
    calls.push('sessionBook')
    return pending as Promise<any>
  }
  const first = createFavoriteHarness()
  const second = createFavoriteHarness()
  first.render(call, sessionId)
  first.flush()
  second.render(call, sessionId)
  second.flush()
  await settle()
  assert.equal(calls.length, 1, '同会话并发挂载只查询一次')
  release({ bookId: 'b1', title: '三体' })
  await settle()
  assert.equal(first.render(call, sessionId)?.type, 'button')
  assert.equal(second.render(call, sessionId)?.type, 'button')
  assert.equal(calls.length, 1, '成功后复用缓存')
  first.unmount()
  second.unmount()
})

test('conversation_favorite_expires_cached_lookup', async t => {
  const sessionId = 'favorite-expired-session'
  const calls: string[] = []
  const call: CallRpc = async endpoint => {
    if (endpoint === 'sessionBook') { calls.push('sessionBook'); return { bookId: 'b1', title: '三体' } }
    return null
  }
  const originalNow = Date.now
  let now = 1_000_000
  Date.now = () => now
  t.after(() => { Date.now = originalNow })
  const first = await mountFavorite(call, sessionId)
  assert.equal(first.tree?.type, 'button')
  assert.equal(calls.length, 1)
  first.harness.unmount()
  now += CONVERSATION_FAVORITE_CACHE_TTL_MS + 1
  const second = await mountFavorite(call, sessionId)
  assert.equal(calls.length, 2, '缓存过期后重挂载重新查询')
  assert.equal(second.tree?.type, 'button')
  second.harness.unmount()
})

test('conversation_favorite_clears_cache_when_binding_is_gone', async () => {
  const sessionId = 'favorite-gone-session'
  const calls: string[] = []
  let bound: { bookId: string; title: string } | null = { bookId: 'b1', title: '三体' }
  const call: CallRpc = async endpoint => {
    if (endpoint === 'sessionBook') { calls.push('sessionBook'); return bound }
    if (endpoint === 'favoriteConversation') {
      calls.push('favoriteConversation')
      throw Object.assign(new Error('会话未绑定书籍'), { code: 'not-reading-session' })
    }
    return null
  }
  const first = await mountFavorite(call, sessionId)
  assert.equal(first.tree?.type, 'button')
  assert.equal(calls.filter(item => item === 'sessionBook').length, 1)
  bound = null
  first.tree?.props.onClick()
  for (let round = 0; round < 4; round += 1) await settle()
  first.harness.render(call, sessionId)
  first.harness.flush()
  await settle()
  assert.equal(calls.filter(item => item === 'sessionBook').length, 2, 'not-reading-session 清理缓存并重查')
  assert.equal(first.harness.render(call, sessionId), null, '绑定已消失时隐藏按钮')
  first.harness.unmount()
  const remount = await mountFavorite(call, sessionId)
  assert.equal(calls.filter(item => item === 'sessionBook').length, 3, '失败后不再沿用旧成功缓存')
  assert.equal(remount.tree, null)
  remount.harness.unmount()
})

test('conversation_favorite_invalidates_only_affected_session', async () => {
  const makeCall = (state: { bound: any; count: number; fail?: boolean; unbound?: boolean }) => (async (endpoint: string) => {
    if (endpoint === 'sessionBook') {
      state.count += 1
      if (state.fail) throw new Error('network')
      return state.bound
    }
    if (endpoint === 'favoriteConversation' && state.unbound) {
      throw Object.assign(new Error('未绑定'), { code: 'not-reading-session' })
    }
    return null
  }) as CallRpc
  const stateA = { bound: { bookId: 'b1', title: '三体' }, count: 0, unbound: true } as any
  const stateB = { bound: { bookId: 'b2', title: '球状闪电' }, count: 0 } as any
  const sessionA = 'favorite-single-invalid-a', sessionB = 'favorite-single-invalid-b'
  const callA = makeCall(stateA), callB = makeCall(stateB)
  const a = await mountFavorite(callA, sessionA), b = await mountFavorite(callB, sessionB)
  assert.equal(b.tree?.type, 'button')
  stateA.bound = null
  a.tree?.props.onClick()
  for (let round = 0; round < 4; round += 1) await settle()
  a.harness.render(callA, sessionA); a.harness.flush(); await settle()
  assert.equal(stateA.count, 2, '失效会话重查')
  assert.equal(stateB.count, 1, '其他会话不因单会话失效重查')
  assert.equal(a.harness.render(callA, sessionA), null)
  assert.equal(b.harness.render(callB, sessionB)?.type, 'button', '其他会话按钮保持')
  stateA.fail = true
  invalidateConversationFavoriteBinding(sessionA)
  a.harness.render(callA, sessionA); a.harness.flush(); await settle()
  assert.equal(stateA.count, 3)
  assert.equal(stateB.count, 1)
  assert.equal(b.harness.render(callB, sessionB)?.type, 'button', '瞬时失败不隐藏其他会话按钮')
  a.harness.unmount(); b.harness.unmount()
})

test('conversation_favorite_reclaims_expired_and_capped_cache', async t => {
  const originalNow = Date.now
  let now = 1_000_000
  Date.now = () => now
  t.after(() => { Date.now = originalNow })
  const calls: string[] = []
  const call: CallRpc = async (endpoint, payload: any) => {
    if (endpoint === 'sessionBook') { calls.push(payload.sessionId); return { bookId: 'b1', title: '三体' } }
    return null
  }
  const expiredId = 'favorite-prune-expired'
  const first = await mountFavorite(call, expiredId)
  assert.equal(first.tree?.type, 'button')
  first.harness.unmount()
  now += CONVERSATION_FAVORITE_CACHE_TTL_MS + 1
  const trigger = await mountFavorite(call, 'favorite-prune-trigger')
  assert.equal(trigger.tree?.type, 'button')
  trigger.harness.unmount()
  now -= CONVERSATION_FAVORITE_CACHE_TTL_MS + 1
  const revived = await mountFavorite(call, expiredId)
  assert.equal(revived.tree?.type, 'button')
  assert.equal(calls.filter(id => id === expiredId).length, 2, '过期缓存已被清理，不因时钟回拨重新命中')
  revived.harness.unmount()
  const ids = Array.from({ length: CONVERSATION_FAVORITE_CACHE_MAX_ENTRIES + 1 }, (_, index) => `favorite-capacity-${index}`)
  for (const id of ids) {
    const mounted = await mountFavorite(call, id)
    assert.equal(mounted.tree?.type, 'button')
    mounted.harness.unmount()
  }
  assert.equal(calls.filter(id => id.startsWith('favorite-capacity-')).length, ids.length)
  const evicted = await mountFavorite(call, ids[0])
  assert.equal(evicted.tree?.type, 'button')
  assert.equal(calls.filter(id => id === ids[0]).length, 2, '超出容量后最早缓存被淘汰并重新查询')
  evicted.harness.unmount()
  const recent = await mountFavorite(call, ids[ids.length - 1])
  assert.equal(recent.tree?.type, 'button')
  assert.equal(calls.filter(id => id === ids[ids.length - 1]).length, 1, '近期会话仍命中缓存')
  recent.harness.unmount()
})

test('conversation_favorite_requires_reading_session', async () => {
  const handler = createFavoriteHandler({
    ctx: { get: () => ({ readSession: async () => ({ events: events() }) }) },
    sessionBook: async () => null,
    resolveBook: async () => ({ id: 'b1', title: '三体' }) as any,
    store: async () => ({ create: async () => null }) as any,
    refreshNotes: async () => {},
  })
  await assert.rejects(
    handler.favoriteConversation({ sessionId: 's1', messageId: 'm1' }),
    (error: any) => error.code === 'not-reading-session',
  )
})
