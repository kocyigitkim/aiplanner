const test = require('node:test'),
  assert = require('node:assert/strict'),
  { Store } = require('../out/store'),
  { call } = require('../out/mcp'),
  { taskDescription } = require('../out/planScope')
test('Page tasks in a sprint and load a complete task', (t) => {
  const s = new Store(':memory:'),
    p = s.project(process.cwd(), 'A'),
    sp = s.create(s.create(p, 'Phase'), 'Sprint')
  t.after(() => s.dispose())
  const criteria = 'The search finds titles|The filter preserves records',
    description = taskDescription(require('./planFixture.cjs'), ' ', criteria)
  const expected = Array.from(
    { length: 25 },
    (_, n) => s.create(sp, 'Task ' + n, description, criteria).id,
  )
  const page = (offset, sprint = sp.id) =>
    call(s, p.id, 'get_plan', { detail: 'summary', offset, sprint, limit: '10' })
  let ids = [],
    offset = '0'
  do {
    const r = page(offset)
    ids.push(...r.items.map((i) => i.id))
    assert.ok(r.items.every((i) => !('description' in i)))
    offset = r.nextOffset
  } while (offset)
  assert.deepEqual(ids, expected)
  assert.deepEqual(page('50').items, [])
  const other = s.project(require('node:os').tmpdir(), 'B')
  assert.throws(() => page('0', s.create(s.create(other, 'Phase'), 'Other').id))
  const item = call(s, p.id, 'get_task', { id: ids[0] })
  assert.equal(item.description.trim().split('\n').length, 17)
  assert.equal(item.criteria, criteria)
})
