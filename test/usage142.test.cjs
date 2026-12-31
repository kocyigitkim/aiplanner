const test = require('node:test')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { Store } = require('../out/store')
const { call } = require('../out/mcp')
test('Keep the MCP list below 80 percent of the 0.20.0 size and retain the full rules', (t) => {
  const input = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) + '\n'
  const { tools } = JSON.parse(
    execFileSync(process.execPath, [require.resolve('../out/mcp'), ':memory:'], { input }),
  ).result
  assert.ok(Buffer.byteLength(JSON.stringify(tools)) <= 15089 * 0.8)
  assert.match(tools.find((x) => x.name === 'preview_plan').description, /op depends/)
  const s = new Store(':memory:')
  t.after(() => s.dispose())
  const p = s.project(process.cwd(), 'Project')
  const full = call(s, p.id, 'get_context', { detail: 'full' })
  for (const field of Object.keys(require('./planFixture.cjs')))
    assert.ok(full.planningInstructions.includes(field))
})
