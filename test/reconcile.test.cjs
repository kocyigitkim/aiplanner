const test = require('node:test')
const assert = require('node:assert/strict')
const { evidence } = require('../out/reconcile')
test('VS Code MCP binds only unique successful start result', () => {
  const r = { id: 'run', task: 'task', started: 123, source: 'MCP' }
  const item = {
    type: 'mcpToolCall',
    server: 'plan_manager',
    tool: 'start_task',
    status: 'completed',
    arguments: { id: 'task' },
    result: { content: [{ text: JSON.stringify(r) }] },
  }
  const thread = { source: 'vscode', id: 'session', turns: [{ id: 'turn', items: [item] }] }
  assert.deepEqual(evidence([thread], r), { session: 'session', turn: 'turn' })
  for (const change of [{ id: 'other' }, { task: 'other' }, { started: 124 }])
    assert.equal(evidence([thread], { ...r, ...change }), undefined)
  assert.equal(evidence([thread, thread], r), undefined)
  assert.equal(evidence([{ ...thread, source: 'cli' }], r), undefined)
  item.status = 'failed'
  assert.equal(evidence([thread], r), undefined)
})
