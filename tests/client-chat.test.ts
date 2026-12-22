import test from 'node:test'
import assert from 'node:assert/strict'
import { currentReaderScreen, rememberReaderScreen } from '../src/client/modules/reader/screen.ts'
import { isMissingSessionError, reuseExistingSession } from '../src/client/modules/companion/session-recovery.ts'
import { COMPANION_RETAIN_OPTIONS, companionMode, useCompanion } from '../src/client/modules/companion/use-companion.ts'
import { bindRuntime } from '../src/client/runtime.ts'

const globalAny = globalThis as any

globalAny.window = {
  __ModuleLoader__: {
    load(registration: any) {
      globalAny.__readerRegistration = registration
    },
  },
}
globalAny.document = {
  createElement() {
    return { dataset: {}, style: {}, textContent: '' }
  },
  head: { appendChild() {} },
}

// @ts-expect-error client.js is a build artifact without type declarations.
await import('../client.js')

const plugin = globalAny.__readerRegistration.factory(() => ({
  createElement: () => null,
  useEffect: () => {},
}))

function event(type: string, seq: number, data: any) {
  return { type: 'event', event: { type, seq, time: 0, data } }
}

test('fold_transcript_keeps_text', () => {
  const entries = [
    event('user/message', 1, {
      message: { source: { kind: 'user' }, content: [{ type: 'text', text: '你好' }] },
    }),
    event('assistant/message', 2, {
      message: {
        content: [
          { type: 'text', text: '第一段' },
          { type: 'tool-call', id: 'tool-1' },
          { type: 'text', text: '第二段' },
        ],
      },
    }),
    { type: 'transient', event: { type: 'assistant/live-chunk', data: {} } },
  ]

  const messages = plugin.foldTranscript(entries)
  assert.deepEqual(messages.map((message: any) => [message.role, message.text]), [
    ['user', '你好'],
    ['assistant', '第一段\n第二段'],
  ])
  assert.equal(messages[0].key, 'user/message-1')
})

test('fold_transcript_skips_non_text', () => {
  const entries = [
    event('tool/result', 1, { content: 'x' }),
    event('system/notice', 2, { message: { content: [{ type: 'text', text: 'system' }] } }),
    event('assistant/message', 3, { message: { content: [{ type: 'tool-call' }] } }),
    event('user/message', 4, {
      message: { source: { kind: 'user' }, content: [{ type: 'text', text: '   ' }] },
    }),
  ]
  assert.deepEqual(plugin.foldTranscript(entries), [])
})

test('fold_transcript_skips_context_messages', () => {
  const entries = [
    event('user/message', 1, {
      message: { source: { kind: 'runtime-context' }, content: [{ type: 'text', text: 'runtime context' }] },
    }),
    event('user/message', 2, {
      message: { source: { kind: 'skill-catalog' }, content: [{ type: 'text', text: 'skills' }] },
    }),
    event('user/message', 3, {
      message: { source: { kind: 'time-context' }, content: [{ type: 'text', text: 'time' }] },
    }),
    event('user/message', 4, {
      message: { source: { kind: 'user' }, content: [{ type: 'text', text: '真正的问题' }] },
    }),
  ]
  assert.deepEqual(plugin.foldTranscript(entries).map((message: any) => message.text), ['真正的问题'])
})

test('clamp_chat_width_bounds', () => {
  assert.equal(plugin.clampChatWidth(200, 1440), 360)
  assert.equal(plugin.clampChatWidth(640, 1440), 640)
  assert.equal(plugin.clampChatWidth(900, 1440), 850)
  assert.equal(plugin.clampChatWidth(900, 1920), 900)
  assert.equal(plugin.clampChatWidth(400, 900), 360)
  assert.equal(plugin.clampChatWidth(400, 700), 360)
  assert.equal(plugin.clampChatWidth(Number.NaN, 1440), 420)
})

test('parse_markdown_blocks_basic', () => {
  const blocks = plugin.parseMarkdownBlocks([
    '# Title',
    'intro **bold**',
    '- one',
    '- two',
    '1. first',
    '> quote',
    '---',
    '```js',
    'const x = 1',
    '```',
  ].join('\n'))

  assert.deepEqual(blocks.map((block: any) => block.type), ['h', 'p', 'li', 'li', 'li', 'quote', 'hr', 'code'])
  assert.equal(blocks[0].level, 1)
  assert.equal(blocks[2].ordered, undefined)
  assert.equal(blocks[4].ordered, true)
  assert.equal(blocks[4].index, 1)
  assert.equal(blocks[5].text, 'quote')
  assert.equal(blocks[7].text, 'const x = 1')
  assert.equal(blocks[7].lang, 'js')
})

test('parse_markdown_blocks_keeps_newlines', () => {
  const blocks = plugin.parseMarkdownBlocks('line one\nline two\n\nsecond paragraph')
  assert.equal(blocks.length, 2)
  assert.equal(blocks[0].text, 'line one\nline two')
  assert.equal(blocks[1].text, 'second paragraph')
})

test('native_companion_renders_embedded_conversation', () => {
  const calls: any[] = []
  const openWorkspace = async () => {}
  const element = plugin.NativeCompanion({
    sessionId: 's1',
    renderFactorySlot(name: string, props: any, options: any) {
      calls.push({ name, props, options })
      return 'factory'
    },
    useSession: () => ({ blank: false, awaitingFirstTurn: false, running: false, openState: 'open' }),
    useConversation: () => ({ activeTargets: new Set(['chat']) }),
    useSessions: (selector: any) => selector({ byId: { s1: { blank: false } } }),
    inputActions: {},
    onReady: () => {},
    openWorkspace,
  })
  assert.equal(element, 'factory')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].name, 'conversation.content')
  assert.equal(calls[0].props.variant, 'embedded')
  assert.equal(calls[0].props.phase, 'active')
  assert.equal(calls[0].props.onWorkspaceSelected, openWorkspace)
  assert.equal(typeof calls[0].options.slots.views, 'function')
})

test('native_companion_falls_back_without_factory', () => {
  const element = plugin.NativeCompanion({
    sessionId: 's1',
    useSession: () => ({}),
    useConversation: () => ({ activeTargets: new Set() }),
    useSessions: () => false,
    fallback: 'fallback',
  })
  assert.equal(element, 'fallback')
})

test('native_companion_falls_back_without_workspace_handler', () => {
  const element = plugin.NativeCompanion({
    sessionId: 's1',
    renderFactorySlot: () => 'factory',
    useSession: () => ({}),
    useConversation: () => ({ activeTargets: new Set() }),
    useSessions: () => false,
    fallback: 'fallback',
  })
  assert.equal(element, 'fallback')
})

test('companion_session_retains_conversation_facet', () => {
  assert.deepEqual(COMPANION_RETAIN_OPTIONS, {
    source: 'controllerOperation',
    facets: { conversation: true },
  })
})

test('companion_mode_uses_native_until_failure', () => {
  assert.equal(companionMode(true, true, false), 'native')
  assert.equal(companionMode(true, true, true), 'fallback')
  assert.equal(companionMode(false, true, false), 'fallback')
  assert.equal(companionMode(true, false, false), 'fallback')
})

test('reader_screen_cache_remembers_last_screen', () => {
  rememberReaderScreen({ kind: 'library' })
  assert.deepEqual(currentReaderScreen(), { kind: 'library' })

  const screen = {
    kind: 'book',
    detail: {
      book: { id: 'b1', title: 'Book', format: 'txt' },
      toc: [],
      progress: null,
    },
    content: { chapterId: 'c1', title: 'One', blocks: [] },
  } as any
  rememberReaderScreen(screen)
  assert.equal(currentReaderScreen(), screen)
  rememberReaderScreen({ kind: 'library' })
})

test('diff_lines_add_and_remove', () => {
  const lines = plugin.diffLines('a\nb\nc', 'a\nx\nc')
  assert.deepEqual(lines.map((line: any) => [line.type, line.text]), [
    ['same', 'a'],
    ['del', 'b'],
    ['add', 'x'],
    ['same', 'c'],
  ])
})

test('missing_session_errors_need_structured_codes', () => {
  assert.equal(isMissingSessionError({ code: 'session-not-found', message: 'x' }), true)
  assert.equal(isMissingSessionError({ code: 'invalid-model', message: 'session not found' }), false)
  assert.equal(isMissingSessionError(new Error('session not found')), false)
  assert.equal(isMissingSessionError(new Error('network timeout')), false)
})

/** BUG-280：DSH 用 `session/not-found` 码，retain 则抛没有错误码的普通 Error。 */
test('missing_session_adapts_dsh_error_shapes', () => {
  assert.equal(isMissingSessionError({ code: 'session/not-found' }), true)
  assert.equal(isMissingSessionError({ data: { code: 'session/not-found' } }), true)
  assert.equal(isMissingSessionError({ error: { code: 'session-not-found' } }), true)
  assert.equal(isMissingSessionError(new Error('sessions.retain: unknown session')), true)
  assert.equal(isMissingSessionError(new Error('sessions.retain: unknown session s-1')), true)
  assert.equal(isMissingSessionError({ code: 'invalid-model', message: 'unknown session' }), false)
  assert.equal(isMissingSessionError({ code: 'invalid-provider', message: 'sessions.retain: unknown session' }), false)
  assert.equal(isMissingSessionError(new Error('session closed')), false)
  assert.equal(isMissingSessionError(new Error('unknown session provider')), false)
})

function recoveryHarness(alive: () => Promise<any>, bind: () => unknown) {
  const calls: Array<{ endpoint: string; payload: any }> = []
  const forgotten: string[] = []
  let released = 0
  const call = async (endpoint: string, payload?: any) => {
    calls.push({ endpoint, payload })
    return alive()
  }
  return {
    calls,
    forgotten,
    released: () => released,
    options: {
      sessionId: 's1',
      bookId: 'b1',
      call,
      bind,
      forget: (bookId: string) => forgotten.push(bookId),
      release: () => { released += 1 },
      bindError: 'load failed',
    },
  }
}

test('failed_session_check_keeps_the_binding', async () => {
  const harness = recoveryHarness(async () => { throw new Error('network down') }, () => ({}))
  await assert.rejects(reuseExistingSession(harness.options), /network down/)
  assert.deepEqual(harness.calls, [{ endpoint: 'sessionAlive', payload: { sessionId: 's1' } }])
  assert.deepEqual(harness.forgotten, [])
  assert.equal(harness.released(), 0)
})

test('missing_session_unbinds_and_forgets', async () => {
  const harness = recoveryHarness(async () => ({ sessionId: 's1', alive: false }), () => ({}))
  assert.equal(await reuseExistingSession(harness.options), false)
  assert.deepEqual(harness.calls, [
    { endpoint: 'sessionAlive', payload: { sessionId: 's1' } },
    { endpoint: 'session', payload: { bookId: 'b1', sessionId: null, expectedSessionId: 's1' } },
  ])
  assert.deepEqual(harness.forgotten, ['b1'])
  assert.equal(harness.released(), 1)
})

test('failed_session_bind_aborts_without_unbinding', async () => {
  const harness = recoveryHarness(async () => ({ sessionId: 's1', alive: true }), () => null)
  await assert.rejects(reuseExistingSession(harness.options), /load failed/)
  assert.deepEqual(harness.calls, [{ endpoint: 'sessionAlive', payload: { sessionId: 's1' } }])
  assert.deepEqual(harness.forgotten, [])
  assert.equal(harness.released(), 0)
})

/** 最小 React harness：驱动 useCompanion 的 state、ref 与会话绑定。 */
function companionHarness() {
  const slots: any[] = []
  let hookIndex = 0
  globalAny.window = {
    innerWidth: 1440,
    setTimeout: () => 0,
    clearTimeout: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
  }
  const React = {
    createElement: () => null,
    useState(initial: any) {
      const index = hookIndex++
      if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial
      return [slots[index], (value: any) => { slots[index] = typeof value === 'function' ? value(slots[index]) : value }]
    },
    useRef(initial: any) {
      const index = hookIndex++
      slots[index] ??= { current: initial }
      return slots[index]
    },
    useCallback: (callback: any) => callback,
    useMemo: (factory: any) => factory(),
    useEffect: () => {},
    useSyncExternalStore: (_subscribe: any, getSnapshot: any) => getSnapshot(),
  }
  bindRuntime((name: string) => {
    if (name === 'react') return React
    if (name === 'react-dom') return { createPortal: (node: any) => node }
    if (name === '@deepseek-ai/dsh-client-ui-primitives/client') {
      return { Modal: 'Modal', Tooltip: 'Tooltip', Toast: 'Toast', MarkdownText: 'MarkdownText' }
    }
    throw new Error(`unexpected require: ${name}`)
  })
  return {
    render<T>(hook: () => T): T {
      hookIndex = 0
      return hook()
    },
  }
}

/** BUG-281：旧会话被删且 sessionAlive 仍报 alive 时，发送要新建会话重试而不是 re-bind 旧 id。 */
test('companion_send_recreates_a_deleted_session_after_a_failed_prompt', async () => {
  const harness = companionHarness()
  const retained: string[] = []
  const prompts: string[] = []
  const rpc: string[] = []
  const referenceOf = (sessionId: string) => ({
    ready: Promise.resolve(),
    release() {},
    binding: {
      eventSource: { getSnapshot: () => ({ entries: [], hasMore: false }), subscribe: () => () => {} },
      session: {
        getSnapshot: () => ({ running: false }),
        subscribe: () => () => {},
        rename: async () => ({ ok: true }),
        prompt: async () => {
          prompts.push(sessionId)
          if (sessionId === 's-old') throw new Error('sessions.retain: unknown session')
          return { ok: true }
        },
      },
    },
  })
  const runtime = {
    sessions: {
      retain(sessionId: string) {
        retained.push(sessionId)
        return referenceOf(sessionId)
      },
      async create() { return 's-new' },
    },
  }
  const call = async (endpoint: string) => {
    rpc.push(endpoint)
    return endpoint === 'sessionAlive' ? { alive: true } : {}
  }
  const screen: any = {
    kind: 'book',
    detail: { book: { id: 'b1', title: '三体' }, toc: [], progress: null },
    content: { chapterId: 'c001', title: '第一章', blocks: [] },
  }
  const hook = () => useCompanion({
    runtime, call, t: (key: string) => key, screen, workspaceId: 'w1', workspaceLanguage: 'zh' as const,
    activeSessionId: 's-old', nativeMode: false, rememberSession: () => {}, forgetSession: () => {},
  })
  let model = harness.render(hook)
  model.setDraft('继续讲')
  model = harness.render(hook)
  await model.send()
  model = harness.render(hook)

  assert.deepEqual(prompts, ['s-old', 's-new'], '旧会话失败后必须用新会话执行第二次 prompt')
  assert.deepEqual(retained.filter(id => id === 's-old'), ['s-old'], '确认删除后不得再次 bind 旧会话')
  assert.ok(retained.includes('s-new'))
  assert.ok(rpc.includes('sessionAlive'))
  assert.equal(model.draft, '', '重试成功后清空草稿')
  assert.equal(model.chatError, '')
})
