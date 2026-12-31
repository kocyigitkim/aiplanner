const test = require('node:test'),
  assert = require('node:assert/strict')
const { Store } = require('../out/store'),
  { start } = require('../out/tasks'),
  { call } = require('../out/mcp')
const { record, Live } = require('../out/server'),
  { readUsage } = require('../out/usage')
function setup(t) {
  const s = new Store(':memory:'),
    p = s.project(process.cwd(), 'Project'),
    sp = s.create(s.create(p, 'Phase'), 'Sprint')
  t.after(() => s.dispose())
  return { s, p, sp }
}
test('Show each reported call once. Keep the budget cumulative.', (t) => {
  const { s, sp } = setup(t),
    run = start(s, s.create(sp, 'Count'), 'App Server', 'session', 'turn'),
    live = new Live()
  const send = (totalTokens, cachedInputTokens = 50, turnId = 'turn') =>
    record(s, run, live, 'thread/tokenUsage/updated', {
      threadId: 'session',
      turnId,
      tokenUsage: {
        total: { totalTokens },
        last: { inputTokens: 80, cachedInputTokens, outputTokens: 20, totalTokens: 100 },
      },
    })
  send(100)
  send(100)
  send(200)
  send(300, 90)
  send(400, 10, 'other')
  send(150)
  const rows = s.all("SELECT summary FROM activity WHERE tool='Model call'")
  assert.equal(rows.length, 2)
  assert.match(rows[0].summary, /Uncached · 30/)
  assert.equal(readUsage(s, run.id).totalTokens, 300)
  assert.equal(s.all("SELECT summary FROM activity WHERE tool='Tokens'").length, 1)
})
test('Read a selected task and its checks in one request without starting it', (t) => {
  const { s, p, sp } = setup(t)
  const read = (a) => call(s, p.id, 'get_context', a)
  assert.equal(read({ work: 'next' }).task, null)
  const criteria = 'The search returns one title.|The book count stays at three.'
  const { id } = s.create(
    sp,
    'Search',
    require('../out/planScope').taskDescription(require('./planFixture.cjs'), '', criteria),
    criteria,
  )
  const next = read({ work: 'next' })
  assert.equal(next.task.id, id)
  assert.ok(next.task.impact && next.task.memory && next.task.executionInstructions)
  assert.equal(s.get(p.id, id).status, 'pending')
  assert.throws(() => read({ work: id, detail: 'full' }))
  const other = s.project(__dirname, 'Other')
  assert.throws(() => read({ work: other.id }))
  assert.equal(read({ work: id }).task.id, id)
  assert.ok(call(s, p.id, 'start_task', { id }).id)
  assert.equal(read({ work: 'next' }).task, null)
})
