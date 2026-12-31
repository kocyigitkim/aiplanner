const test = require('node:test'),
  assert = require('node:assert/strict')
const { Store } = require('../out/store'),
  { call } = require('../out/mcp'),
  { taskDescription } = require('../out/planScope')
test('The work bundle replaces two reads and keeps the context and impact gates', (t) => {
  const s = new Store(':memory:'),
    p = s.project(process.cwd(), 'Project'),
    sp = s.create(s.create(p, 'Phase'), 'Sprint')
  t.after(() => s.dispose())
  const criteria = 'The search returns one title.|The book count stays at three.'
  const { id } = s.create(
    sp,
    'Search',
    taskDescription(require('./planFixture.cjs'), '', criteria),
    criteria,
  )
  const read = (name, a = {}) => call(s, p.id, name, { id, ...a })
  const bundle = () => read('get_task', { bundle: 'work' })
  bundle()
  assert.throws(() => read('start_task'), /get_context/)
  call(s, p.id, 'get_context', {})
  assert.throws(() => read('get_task', { bundle: 'unknown' }), /work bundle/)
  assert.throws(() => read('start_task'), /get_context/)
  assert.ok(!('memory' in read('get_task')))
  assert.throws(() => read('start_task'), /analyze_impact/)
  const result = bundle()
  assert.deepEqual(result.memory, read('get_task_memory'))
  assert.deepEqual(result.impact, read('analyze_impact'))
  call(s, p.id, 'get_context', {})
  bundle()
  assert.ok(read('start_task').id)
})
