const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { Store } = require('../out/store'),
  { call } = require('../out/mcp'),
  { details } = require('../out/details'),
  { report, snapshot } = require('../out/board'),
  { check } = require('../out/review'),
  { finish, dependencies, start } = require('../out/tasks'),
  { record, Live } = require('../out/server')
function setup(t) {
  const s = new Store(':memory:')
  t.after(() => s.dispose())
  const p = s.project(process.cwd(), 'Raf'),
    b = s.create(s.create(p, 'Faz'), 'Sprint'),
    a = s.create(b, '<Arama>', '', 'Tek sonuç')
  const get = () => s.get(p.id, a.id)
  const invoke = (name, args = {}) => call(s, p.id, name, { id: a.id, ...args })
  return { s, p, b, a, get, invoke }
}
test('IDE progress stays scoped to the MCP run and review needs acceptance', (t) => {
  const { s, p, b, a, get, invoke } = setup(t)
  assert.throws(() => invoke('start_task'), /get_context/)
  require('../out/mcp').call(s, p.id, 'get_context', {})
  assert.throws(() => invoke('start_task'), /get_task/)
  assert.equal(invoke('get_task').title, a.title)
  const r = invoke('start_task', { session: 'abc', turn: 't' })
  assert.throws(() => invoke('start_task', { session: 'other' }))
  assert.throws(() => start(s, get(), 'App Server'))
  const steps = JSON.stringify([
    { step: 'Read', status: 'completed' },
    { step: 'Write', status: 'in_progress' },
  ])
  assert.throws(() => invoke('report_progress', { run: 'another', steps }))
  assert.throws(() => invoke('report_progress', { run: r.id, steps: '[]' }))
  const progress = (x) => invoke('report_progress', { run: r.id, steps: x })
  const review = () => invoke('submit_review', { run: r.id, note: 'test' })
  const final = steps.replace('in_progress', 'completed')
  assert.throws(review)
  assert.throws(() => progress(final))
  progress(steps.replace('in_progress', 'pending').replace('completed', 'in_progress'))
  assert.throws(() => progress(final))
  assert.throws(() => progress(steps.replace('Write', 'Test')))
  progress(steps)
  assert.throws(review)
  assert.doesNotMatch(details(s, get()), /data-action="complete"/)
  assert.match(details(s, get()), /1\/2 steps/)
  assert.match(details(s, p), /&lt;Arama&gt;/)
  progress(final)
  assert.throws(() => invoke('submit_review', { run: r.id, note: 'Hazır' }), /STE-100/)
  invoke('submit_review', { run: r.id, note: 'Ready for review.' })
  assert.throws(() => invoke('complete_task', { evidence: ['ok'] }), /human/i)
  assert.match(details(s, get()), /data-action="complete"/)
  assert.equal(get().status, 'review')
  assert.throws(() => invoke('report_progress', { run: r.id, steps }))
  check(s, r, 'Arama testi', 0, 26)
  assert.throws(() => finish(s, get(), 'done', ['otomatik']), /human/i)
  assert.equal(get().status, 'review')
  require('../out/store').permitted(s, a.id, 'accept', () =>
    finish(s, get(), 'done', ['Tek sonuç geldi']),
  )
  assert.equal(get().status, 'done')
  assert.equal(s.all('SELECT * FROM pm_permit').length, 0)
  assert.match(details(s, b), /Sprint report/)
  assert.match(report(s, b), /Arama testi/)
  assert.equal(snapshot(s, p).eta, 0)
})
test('Latest usage, dependency graph and separate output channels', (t) => {
  const { s, b, a, get } = setup(t)
  const other = s.create(b, 'Filtre')
  dependencies(s, other, [a.id])
  assert.match(details(s, b), /→ Filtre/)
  const r = start(s, get(), 'App Server', 'A', 'B'),
    live = new Live()
  for (const totalTokens of [20, 50])
    record(s, r, live, 'thread/tokenUsage/updated', {
      threadId: 'A',
      turnId: 'B',
      tokenUsage: { total: { totalTokens } },
    })
  assert.equal(snapshot(s, b).tokens, 50)
  live.update('item/agentMessage/delta', { delta: 'Mesaj' })
  live.update('item/commandExecution/outputDelta', { delta: 'x'.repeat(20000) })
  assert.equal(live.output, 'Mesaj')
  assert.equal(live.commands.length, 16384)
})
test('failed turn explains model errors without storing raw server diagnostics', (t) => {
  const { s, a, b } = setup(t)
  const r = start(s, a, 'App Server', 'A', 'B')
  for (let i = 0; i < 2; i++)
    record(s, r, new Live(), 'turn/completed', {
      threadId: 'A',
      turn: {
        id: 'B',
        status: 'failed',
        error: { message: 'model not supported private-payload' },
      },
    })
  const events = s.all("SELECT summary FROM activity WHERE result='failed'")
  assert.equal(events.length, 1)
  assert.match(events[0].summary, /planManager.codexModel/)
  assert.doesNotMatch(events[0].summary, /private-payload/)
  assert.match(details(s, b), /laneCount/)
  assert.match(details(s, b), /noResults/)
})
