const test = require('node:test'),
  assert = require('node:assert/strict')
const { criticalPath } = require('../out/criticalPath')
const item = (id, min) => ({
  id,
  title: id,
  kind: 'task',
  status: 'pending',
  description: min ? 'Estimate · ' + min + ' min' : '',
})
const edges = (...list) => list.map(([prerequisite, task]) => ({ task, prerequisite }))
const rows = [item('A', 20), item('B', 30), item('C', 10)],
  links = edges('AC', 'BC')
test('PM-122 Parallel branches finish after the longest path', () => {
  const plan = criticalPath(rows, links)
  assert.equal(plan.minutes, 40)
  assert.deepEqual(plan.critical, ['B', 'C'])
  assert.equal(plan.nodes.get('A').slack, 10)
  assert.equal(plan.nodes.get('C').start, 30)
})
test('PM-122 Count the shared successor once and identify only cycle members', () => {
  const tasks = [
    ...rows,
    item('D'),
    { ...item('E', 100), archived: 1 },
    { ...item('F', 100), status: 'done' },
  ]
  const plan = criticalPath(tasks, edges('DA', 'DB', 'AC', 'BC'), 5)
  assert.equal(plan.nodes.get('D').downstream, 3)
  assert.equal(plan.nodes.get('D').estimated, true)
  assert.equal(plan.minutes, 45)
  assert.equal(plan.nodes.size, 4)
  const cycle = criticalPath(tasks, edges('AB', 'BA', 'BC'))
  assert.deepEqual(cycle.cycle, ['A', 'B'])
  assert.equal(cycle.minutes, null)
})
const { delayScenario } = require('../out/roadmap')
test('PM-123 Simulate a critical delay and absorb a delay within slack', () => {
  const before = JSON.stringify([rows, links])
  const simulate = (id) => delayScenario(rows, links, 30, 0, { id, minutes: 10 }, 0)
  const critical = simulate('B')
  assert.equal(critical.difference, 10)
  assert.deepEqual(critical.affected, ['B', 'C'])
  assert.deepEqual(critical.parallel, ['A'])
  assert.equal(critical.confidence, 'Low')
  assert.equal(critical.after, '1970-01-01T00:50:00.000Z')
  assert.equal(simulate('A').difference, 0)
  assert.equal(JSON.stringify([rows, links]), before)
})
test('PM-123 Preview does not write dates, status or revisions', (t) => {
  const { Store } = require('../out/store'),
    s = new Store(':memory:')
  t.after(() => s.dispose())
  const p = s.project(process.cwd(), 'Project'),
    sprint = s.create(s.create(p, 'Phase'), 'Sprint')
  const task = s.create(sprint, 'First task', 'Estimate · 12 min')
  require('../out/roadmap').saveDates(s, sprint, '2026-01-01', '2026-01-03', '')
  const state = () =>
    JSON.stringify([
      s.list(p.id),
      s.all('SELECT * FROM preferences'),
      s.all('SELECT total_changes() n'),
    ])
  const before = state()
  const report = require('../out/board').report(s, p, { id: task.id, minutes: 10 })
  assert.match(report, /Change · \+10 min/)
  assert.match(report, /Confidence · Low/)
  assert.equal(state(), before)
})
test('PM-123 Missing plans limit confidence even with historical measurements', () => {
  const result = delayScenario(
    [item('X'), ...Array.from({ length: 9 }, (_, n) => ({ ...item('T' + n), status: 'done' }))],
    [],
    1,
    9,
    { id: 'X', minutes: 10 },
  )
  assert.equal(result.confidence, 'Low')
  assert.equal(result.coverage, 90)
  assert.equal(result.fallbackCount, 1)
})
