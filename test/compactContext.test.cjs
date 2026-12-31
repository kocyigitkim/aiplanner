const test = require('node:test'),
  assert = require('node:assert/strict'),
  { Store } = require('../out/store'),
  { call } = require('../out/mcp')
test('The compact view preserves task selection and omits history', (t) => {
  const s = new Store(':memory:'),
    p = s.project(process.cwd(), 'Fixture'),
    sp = s.create(s.create(p, 'Phase'), 'Sprint')
  t.after(() => s.dispose())
  const read = (a = {}) => call(s, p.id, 'get_context', a)
  assert.equal(read().continuation.next, null)
  for (let n = 0; n < 130; n++)
    s.create(sp, 'Task ' + n, 'private scope '.repeat(120), 'Check A|Check B')
  const c = read(),
    raw = JSON.stringify(c)
  console.log('Compact bytes', Buffer.byteLength(raw))
  assert.ok(Buffer.byteLength(raw) <= 5120)
  assert.doesNotMatch(raw, /private scope|chats|session|description/)
  assert.deepEqual(c.continuation, read({ detail: 'full' }).continuation)
  const id = c.continuation.next.id
  call(s, p.id, 'get_task', { id })
  call(s, p.id, 'analyze_impact', { id })
  call(s, p.id, 'start_task', { id })
  const active = read().continuation
  assert.equal(active.next, null)
  assert.equal(active.active[0].id, id)
  assert.deepEqual(active, read({ detail: 'full' }).continuation)
})
