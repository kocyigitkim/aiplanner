const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { Store } = require('../out/store'),
  { call } = require('../out/mcp')
function setup(t) {
  const s = new Store(':memory:'),
    p = s.project(process.cwd(), 'Raf')
  t.after(() => s.dispose())
  const run = (name, a = {}) => call(s, p.id, name, a)
  const preview = (ops) => run('preview_plan', { operations: JSON.stringify(ops) })
  const ops = [
    { op: 'add', title: 'F', ref: '@p' },
    { op: 'add', parent: '@p', ref: '@s', title: 'S' },
    { op: 'add', parent: '@s', title: 'T', ref: '@a', criteria: 'test' },
    { op: 'add', parent: '@s', title: 'B', ref: '@b' },
    { op: 'depends', id: '@b', ids: ['@a'] },
  ]
  return { s, p, run, preview, ops }
}
test('atomic plan, preview, merge, history, cycles and undo', (t) => {
  const { run, preview, ops } = setup(t)
  const draft = preview(ops)
  assert.equal(run('get_plan').length, 1)
  run('apply_plan', { id: draft.id })
  assert.equal(run('get_context').dependencies.length, 1)
  assert.equal(preview(ops).changes[0].startsWith('='), true)
  assert.throws(() => preview([...ops, { op: 'depends', id: '@a', ids: ['@b'] }]))
  assert.equal(run('get_plan').length, 5)
  assert.equal(run('plan_history').length, 2)
  run('undo_plan', { id: draft.id })
  assert.equal(run('get_plan').length, 1)
})
test('planning, queued approval, stale scope and movement', (t) => {
  const { run, preview, ops } = setup(t)
  run('apply_plan', { id: preview(ops).id })
  const [, , b, a, c] = run('get_plan')
  run('set_mode', { mode: 'Planning' })
  assert.throws(() => run('start_task', { id: a.id }))
  const old = preview([{ op: 'edit', id: a.id, title: 'yeni' }])
  run('apply_plan', { id: preview([{ op: 'move', id: c.id, target: a.id }]).id })
  assert.equal(run('get_plan')[3].id, c.id)
  assert.throws(() => run('apply_plan', { id: old.id }))
  run('set_mode', { mode: 'Autopilot' })
  run('sprint_control', { id: b.id, action: 'start' })
  assert.equal(run('get_context').requests.length, 1)
  run('sprint_control', { id: b.id, action: 'pause' })
  assert.equal(run('get_context').requests.length, 0)
  assert.match(run('sprint_report', { id: b.id }), /0\/2/)
})

test('Read the work mode from version 0.9.0 without changing the saved value', (t) => {
  const { s, p, run } = setup(t)
  run('get_context')
  for (const [saved, label] of [['Planlama', 'Planning'], ['Geliştirme', 'Development'], ['Otomatik pilot', 'Autopilot']]) {
    s.run('INSERT OR REPLACE INTO pm_modes VALUES(?,?)', p.id, saved)
    assert.equal(run('get_context').mode, label)
    assert.equal(s.all('SELECT mode FROM pm_modes WHERE project=?', p.id)[0].mode, saved)
  }
})
