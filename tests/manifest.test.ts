import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const TESTED_DSH_VERSION = '0.3.0-rc.2'

test('dsh_engine_declares_tested_runtime', async () => {
  const raw = await readFile(new URL('../package.json', import.meta.url), 'utf8')
  const pkg = JSON.parse(raw)
  assert.equal(pkg.engines.node, '^24.22.3 || >=26.13.1')
  assert.equal(pkg.engines.dsh, '^0.3.0-rc.2')
  assert.ok(pkg.engines.dsh.includes(TESTED_DSH_VERSION))
  assert.equal(pkg.dependencies['@deepseek-ai/dsh-home-paths'], TESTED_DSH_VERSION)
  assert.equal(pkg.dependencies['@deepseek-ai/dsh-tools'], TESTED_DSH_VERSION)
})

test('dsh_client_detects_shared_primitives_through_external', async () => {
  const raw = await readFile(new URL('../package.json', import.meta.url), 'utf8')
  const pkg = JSON.parse(raw)
  assert.deepEqual(pkg.dsh.client.external, ['@deepseek-ai/dsh-client-ui-primitives/client'])
})
