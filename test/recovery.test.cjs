const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { Store } = require('../out/store')
const { start, active } = require('../out/tasks')
const { queue, save, claimRun } = require('../out/queue')
const { record, Live } = require('../out/server')

function fixture(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pm-recovery-')))
  const db = path.join(root, 'plan.sqlite')
  const s = new Store(db)
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const project = s.project(root, 'Test')
  const sprint = s.create(s.create(project, 'Phase'), 'Sprint')
  const task = s.create(sprint, 'Check the selected filter')
  const run = start(s, task, 'App Server', 'session', 'turn')
  save(s, { sprint: sprint.id, state: 'paused', tasks: [task.id] })
  return { s, db, sprint, task: s.get(project.id, task.id), run }
}

test('A restart restores two completed steps and the original run for one window', (t) => {
  const { s, db, task, run, sprint } = fixture(t)
  const first = claimRun(s, task, run)
  const live = new Live()
  const plan = ['Read the filter', 'Check the titles', 'Check the status'].map((step, n) => ({
    step,
    status: n < 2 ? 'completed' : 'in_progress',
  }))
  record(s, run, live, 'item/completed', {
    threadId: run.session,
    turnId: run.turn,
    item: {
      id: 'steps',
      type: 'dynamicToolCall',
      tool: 'update_plan',
      success: true,
      status: 'completed',
      arguments: { plan },
    },
  })
  assert.equal(live.plan.length, 3)
  first.release()
  s.dispose()
  const a = new Store(db),
    b = new Store(db)
  t.after(() => {
    a.dispose()
    b.dispose()
  })
  const restored = claimRun(a, task, active(a, task))
  assert.deepEqual(restored.steps, live.plan)
  assert.deepEqual(
    restored.steps.map((x) => x.status),
    ['done', 'done', 'running'],
  )
  assert.throws(() => claimRun(b, task, run), /owns this run/)
  assert.throws(() => start(b, task, 'App Server'), /already active/)
  restored.check()
  restored.release()
  const second = claimRun(b, task, run)
  restored.release()
  second.check()
  second.release()
  assert.equal(queue(a, sprint).state, 'paused')
  assert.deepEqual(
    a.all('SELECT id FROM runs').map((r) => r.id),
    [run.id],
  )
  assert.equal(a.get(task.project, task.id).status, 'running')
  assert.equal(a.all('SELECT * FROM proofs').length, 0)
})

test('A change to the task blocks recovery even after the owner disconnects', (t) => {
  const { s, task, run } = fixture(t)
  t.after(() => s.dispose())
  const owner = claimRun(s, task, run)
  s.edit(task, { title: 'Check a different filter' })
  assert.throws(() => owner.check(), /prerequisites changed/)
  owner.release()
  assert.throws(() => claimRun(s, s.get(task.project, task.id), run), /prerequisites changed/)
})

test('A different session or an open prerequisite blocks recovery', (t) => {
  const { s, task, run, sprint } = fixture(t)
  t.after(() => s.dispose())
  for (const field of ['session', 'turn', 'source', 'task', 'id'])
    assert.throws(() => claimRun(s, task, { ...run, [field]: 'other' }), /run changed/)
  s.run('INSERT INTO dependencies VALUES(?,?)', task.id, s.create(sprint, 'Verify the fixture').id)
  assert.throws(() => claimRun(s, task, run), /prerequisites changed/)
})
