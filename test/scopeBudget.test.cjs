const test = require('node:test'),
  assert = require('node:assert/strict'),
  { Store } = require('../out/store'),
  { start } = require('../out/tasks'),
  { set, budget } = require('../out/studio'),
  { saveUsage } = require('../out/usage')
test('A project budget applies to both start paths and leaves active runs intact', (t) => {
  const s = new Store(':memory:'),
    p = s.project(process.cwd(), 'Project'),
    ph = s.create(p, 'Phase'),
    sp = s.create(ph, 'Sprint'),
    a = s.create(sp, 'A'),
    b = s.create(sp, 'B'),
    c = s.create(s.create(ph, 'Other'), 'C')
  t.after(() => s.dispose())
  const r = start(s, a, 'App Server')
  saveUsage(s, r, { provider: 'Codex', totalTokens: 100 })
  set(s, p.id, 'tokens', '100')
  assert.equal(budget(s, p).used, 100)
  for (const source of ['MCP', 'App Server'])
    assert.throws(() => start(s, c, source), /Project.*budget/)
  assert.equal(s.all('SELECT id FROM runs').length, 1)
  assert.equal(s.get(p.id, a.id).status, 'running')
  set(s, p.id, 'tokens', '0')
  set(s, sp.id, 'tokens', '100')
  assert.throws(() => start(s, b, 'MCP'), /Sprint.*budget/)
  const ask = (name) =>
    require('../out/mcp').call(s, p.id, name, name === 'get_context' ? {} : { id: c.id })
  ask('get_context')
  ask('get_task')
  ask('analyze_impact')
  assert.ok(ask('start_task').id)
})
