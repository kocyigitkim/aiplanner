const test = require('node:test'),
  assert = require('node:assert/strict'),
  { Store } = require('../out/store'),
  { start } = require('../out/tasks'),
  { readUsage } = require('../out/usage'),
  { record, Live } = require('../out/server'),
  { call } = require('../out/mcp')
test('Codex reports cumulative totals. External usage requires the current run.', (t) => {
  const s = new Store(':memory:'),
    p = s.project(process.cwd(), 'Project'),
    sp = s.create(s.create(p, 'Phase'), 'Sprint')
  t.after(() => s.dispose())
  const r = start(s, s.create(sp, 'Measure'), 'App Server', 'a', 'b')
  assert.equal(readUsage(s, r.id), undefined)
  for (const totalTokens of [120, 120, 50])
    record(s, r, new Live(), 'thread/tokenUsage/updated', {
      threadId: 'a',
      turnId: 'b',
      tokenUsage: { total: { totalTokens } },
    })
  assert.equal(readUsage(s, r.id).totalTokens, 120)
  assert.equal(s.all("SELECT summary FROM activity WHERE tool='Tokens'").length, 1)
  const { id } = s.create(sp, 'Other')
  const ask = (n, a = {}) => call(s, p.id, n, a)
  ask('get_context')
  ask('get_task', { id })
  ask('analyze_impact', { id })
  const run = ask('start_task', { id }).id
  const usage = { provider: 'Claude Code', totalTokens: 100, cachedInputTokens: 0 }
  const progress = (run) =>
    ask('report_progress', {
      id,
      run,
      usage: JSON.stringify(usage),
      steps: JSON.stringify([
        { step: 'Check inputs.', status: 'in_progress' },
        { step: 'Test output.', status: 'pending' },
      ]),
    })
  assert.throws(() => progress(r.id))
  progress(run)
  assert.deepEqual(readUsage(s, run), usage)
})
test('An incomplete duplicate preserves the model and measured counts', (t) => {
  const { saveUsage } = require('../out/usage')
  const s = new Store(':memory:'),
    p = s.project(process.cwd(), 'Example'),
    i = s.create(s.create(s.create(p, 'Phase'), 'Sprint'), 'Task')
  t.after(() => s.dispose())
  const r = start(s, i, 'App Server'),
    event = { provider: 'Codex', totalTokens: 80 }
  const full = {
    ...event,
    model: 'example',
    inputTokens: 60,
    cachedInputTokens: 0,
    outputTokens: 20,
  }
  saveUsage(s, r, full)
  saveUsage(s, r, event)
  assert.deepEqual(readUsage(s, r.id), full)
})
