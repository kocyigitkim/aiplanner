const test = require('node:test'),
  assert = require('node:assert/strict')
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os')
const { Store } = require('../out/store')
const { addRequirement, requirements, decideRequirement } = require('../out/requirements')
const { planInput } = require('../out/planInputs')
const { call } = require('../out/mcp')
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-req-'))
  const s = new Store(path.join(root, 'store.db'))
  const p = s.project(root, 'Project').id
  const sprint = s.create(s.create(s.get(p, p), 'Phase'), 'Sprint')
  const a = s.create(sprint, 'First task'),
    b = s.create(sprint, 'Second task')
  const input = {
    id: 'REQ-1',
    status: 'Assumption',
    source: 'User request',
    owner: 'Product team',
    impact: 'Critical',
    statement: 'Which formats can the user export?',
    tasks: [a.id],
  }
  t.after(() => {
    s.dispose()
    fs.rmSync(root, { recursive: true, force: true })
  })
  return { root, s, p, sprint, a, b, input }
}
test('PM-115 Preserve source records and flag missing files', (t) => {
  const { s, p, root, input } = fixture(t)
  fs.writeFileSync(path.join(root, 'config.json'), '{}')
  addRequirement(s, p, input)
  addRequirement(s, p, { ...input, id: 'REQ-2', status: 'Detected', source: 'config.json' })
  addRequirement(s, p, {
    ...input,
    id: 'REQ-3',
    status: 'Needs clarification',
    source: 'Design review',
  })
  addRequirement(s, p, { ...input, id: 'REQ-4', source: 'Project review' })
  decideRequirement(s, p, 'REQ-4', 1, 'Export CSV files.')
  const reopened = new Store(s.path)
  try {
    const data = JSON.parse(planInput(reopened, p)).requirements
    assert.deepEqual(
      data.map((r) => [r.id, r.status, r.source]),
      [
        ['REQ-1', 'Assumption', 'User request'],
        ['REQ-2', 'Detected', 'config.json'],
        ['REQ-3', 'Needs clarification', 'Design review'],
        ['REQ-4', 'Confirmed', 'Project review'],
      ],
    )
    assert.deepEqual(
      call(reopened, p, 'get_context', { detail: 'full' }).planning.requirements,
      data,
    )
    assert.equal(data[3].answer, 'Export CSV files.')
    fs.unlinkSync(path.join(root, 'config.json'))
    assert.equal(requirements(reopened, p)[1].status, 'Needs clarification')
  } finally {
    reopened.dispose()
  }
})
test('PM-115 Reject false confirmations and foreign tasks', (t) => {
  const { s, p, input, root } = fixture(t)
  const other = s.project(fs.mkdtempSync(path.join(root, 'second-')), 'Second').id
  addRequirement(s, p, { ...input, answer: 'Yes' })
  assert.equal(requirements(s, p)[0].answer, undefined)
  assert.throws(() => addRequirement(s, p, input), /already exists/)
  assert.throws(() => addRequirement(s, p, { ...input, id: 'other', status: 'Confirmed' }))
  assert.throws(() => addRequirement(s, other, input))
  assert.throws(() =>
    addRequirement(s, p, { ...input, id: 'bad', status: 'Detected', source: '../other' }),
  )
  assert.throws(() => call(s, p, 'decide_requirement', { id: input.id }))
  assert.deepEqual(requirements(s, other), [])
})
const { ready, start } = require('../out/tasks')
const { next } = require('../out/queue')
test('PM-116 Combine questions and block only linked work in preview, queue and starts', (t) => {
  const { s, p, input, a, b, sprint } = fixture(t)
  const request = { op: 'requirement', ...input }
  const preview = call(s, p, 'preview_plan', {
    operations: JSON.stringify([request, { ...request, id: 'REQ-2' }]),
  })
  assert.equal(preview.changes.filter((x) => x.startsWith('Resolve before start')).length, 1)
  assert.ok(ready(s, a.id))
  call(s, p, 'apply_plan', { id: preview.id })
  const context = call(s, p, 'get_context', { detail: 'full' })
  assert.equal(context.questions.length, 1)
  assert.equal(context.questions[0].refs.length, 2)
  assert.equal(context.continuation.next.id, b.id)
  assert.equal(
    next(s, sprint, { state: 'running', tasks: [a.id, b.id], sprint: sprint.id }).id,
    b.id,
  )
  assert.throws(() => start(s, a, 'Local'), /prerequisites/)
  call(s, p, 'get_task', { id: a.id })
  call(s, p, 'analyze_impact', { id: a.id })
  assert.throws(() => call(s, p, 'start_task', { id: a.id }), /prerequisites/)
  assert.equal(s.get(p, b.id).status, 'pending')
  call(s, p, 'undo_plan', { id: preview.id })
  assert.ok(ready(s, a.id))
})
test('PM-116 Reject stale decisions and recheck reopened questions', (t) => {
  const { s, p, input, a, b } = fixture(t)
  addRequirement(s, p, input)
  assert.throws(() => decideRequirement(s, p, input.id, 0, 'Use CSV.'))
  assert.equal(ready(s, a.id), false)
  decideRequirement(s, p, input.id, 1, 'Use CSV.')
  assert.ok(ready(s, a.id))
  decideRequirement(s, p, input.id, 2)
  assert.throws(() => decideRequirement(s, p, input.id, 1, 'Use XML.'))
  assert.equal(ready(s, a.id), false)
  assert.ok(ready(s, b.id))
  assert.equal(requirements(s, p)[0].revision, 3)
  assert.equal(
    s.all("SELECT value FROM preferences WHERE item=? AND name LIKE 'requirementHistory:%'", p)
      .length,
    2,
  )
})

test('PM-116 Keep critical questions from a provider draft during import', (t) => {
  const { s, p } = fixture(t)
  const { parseDraft, applyDraft } = require('../out/studio')
  const row = {
    phase: 'Release',
    sprint: 'Draft',
    title: 'Export records',
    criteria: ['CSV output'],
    tests: 'Check output',
    minutes: 5,
    after: [],
    openQuestions: ['Which delimiter is necessary?'],
  }
  const [task] = applyDraft(s, s.get(p, p), parseDraft(JSON.stringify([row])))
  assert.equal(ready(s, task.id), false)
  const [question] = call(s, p, 'get_context', { detail: 'full' }).questions
  assert.deepEqual(question.blocked, [task.id])
  const ref = question.refs[0]
  decideRequirement(s, p, ref.id, ref.revision, 'Use a comma.')
  assert.ok(ready(s, task.id))
})
