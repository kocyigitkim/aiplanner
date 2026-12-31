const test = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path')
const { Store } = require('../out/store'),
  { call } = require('../out/mcp'),
  { set } = require('../out/studio')
const { addRequirement, decideRequirement } = require('../out/requirements')
const { decisions, resolveDecision } = require('../out/decisions')
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'pm-pick-'))
  const s = new Store(':memory:'),
    p = s.project(dir, 'Project')
  t.after(() => {
    s.dispose()
    fs.rmSync(dir, { recursive: true, force: true })
  })
  const sprint = s.create(s.create(p, 'Phase'), 'Sprint'),
    a = s.create(sprint, 'Review this'),
    b = s.create(sprint, 'Check layout'),
    c = s.create(sprint, 'Read data')
  s.edit(a, { status: 'review' })
  set(s, b.id, 'designBrief', 'Keep the current layout.')
  const req = {
    id: 'REQ',
    statement: 'Which format is necessary?',
    source: 'User request',
    impact: 'Critical',
    owner: 'Project owner',
    status: 'Assumption',
    tasks: [c.id],
  }
  addRequirement(s, p.id, req)
  return { s, p: p.id, a, b, c, req }
}
test('PM-121 Four distinct native choices use the current project', (t) => {
  const { s, p, a, c } = fixture(t)
  call(s, p, 'preview_plan', {
    operations: JSON.stringify([{ op: 'depends', id: c.id, ids: [a.id] }]),
  })
  const items = decisions(s, p)
  assert.deepEqual(items.map((x) => x.command).sort(), [
    'complete',
    'design',
    'requirements',
    'versions',
  ])
  assert.equal(new Set(items.map((x) => x.stamp)).size, 4)
  for (const entry of items)
    assert.ok(entry.label && entry.detail && entry.description && entry.item.project === p)
  assert.ok(
    require('../package.json').contributes.commands.some((c) => c.command === 'pm.decisions'),
  )
})
test('PM-121 Reject stale choices, remove one answer and omit archived work', (t) => {
  const { s, p, a, req } = fixture(t)
  const initial = decisions(s, p),
    pick = initial.find((x) => x.command === 'requirements')
  assert.equal(resolveDecision(s, p, pick).source, pick.source)
  decideRequirement(s, p, req.id, 1, 'Use CSV.')
  const changes = () => s.all('SELECT total_changes() n')[0].n
  const before = changes()
  assert.throws(() => resolveDecision(s, p, pick))
  assert.equal(changes(), before)
  assert.equal(decisions(s, p).length, initial.length - 1)
  s.edit(s.get(p, a.id), { archived: 1 })
  assert.deepEqual(
    decisions(s, p).map((x) => x.command),
    ['design'],
  )
})
