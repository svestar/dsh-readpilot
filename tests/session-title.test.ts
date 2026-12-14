import test from 'node:test'
import assert from 'node:assert/strict'
import { companionSessionTitle, renameCompanionSession } from '../src/client/modules/companion/session-title.ts'

test('companion_session_title_is_stable_and_identifies_book', () => {
  assert.equal(companionSessionTitle('三体'), '《三体》· 伴读')
  assert.equal(companionSessionTitle('  三体  '), '《三体》· 伴读')
  assert.equal(companionSessionTitle(''), '《未命名书籍》· 伴读')
  assert.equal(companionSessionTitle(null), '《未命名书籍》· 伴读')
  assert.equal(companionSessionTitle('三体', 'en'), '三体 · Companion')
  assert.equal(companionSessionTitle('', 'en'), 'Untitled book · Companion')
})

test('companion_rename_uses_supported_session_source', async () => {
  const sources: string[] = []
  const usingRuntime = {
    sessions: {
      async using(_sessionId: string, options: any, operation: any) {
        sources.push(options.source)
        return operation({ binding: { session: { async rename() { return { ok: true } } } } })
      },
    },
  }
  await renameCompanionSession(usingRuntime, 's1', '《书》· 伴读')

  const retainRuntime = {
    sessions: {
      retain(_sessionId: string, options: any) {
        sources.push(options.source)
        return {
          ready: Promise.resolve(),
          binding: { session: { async rename() { return { ok: true } } } },
          release() {},
        }
      },
    },
  }
  await renameCompanionSession(retainRuntime, 's1', '《书》· 伴读')
  assert.deepEqual(sources, ['controllerOperation', 'controllerOperation'])
})
