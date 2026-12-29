const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { chatFiles, writeChatFiles } = require('../out/chatGuidance')
const { Store } = require('../out/store')
const { call } = require('../out/mcp')
const { dependencies, start } = require('../out/tasks')

function project(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-chat-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  return root
}
test('New chats use the live plan. Preserve user instructions and the Markdown backlog.', (t) => {
  const root = project(t)
  const text = '# Team\r\n\r\nKeep this text.\r\n'
  for (const name of ['AGENTS.override.md', 'AGENTS.md', 'CLAUDE.md', 'PLAN.md'])
    fs.writeFileSync(path.join(root, name), text)
  writeChatFiles(chatFiles(root))
  const next = chatFiles(root)
  assert.deepEqual(
    next.map((f) => f.name),
    ['AGENTS.override.md', 'CLAUDE.md'],
  )
  for (const f of next) {
    assert.equal(f.before, f.after)
    assert.ok(f.before.endsWith(text))
    assert.ok(f.before.indexOf('get_context') < f.before.indexOf('start_task'))
    assert.match(f.before, /continuation.next/)
    assert.match(f.before, /Do not select work from PLAN.md/)
    assert.match(f.before, /Do not use a local plan/)
  }
  for (const name of ['AGENTS.md', 'PLAN.md'])
    assert.equal(fs.readFileSync(path.join(root, name), 'utf8'), text)
})
test('Do not follow links or replace concurrent edits and broken instruction blocks.', (t) => {
  const root = project(t)
  const files = chatFiles(root)
  fs.writeFileSync(files[1].path, 'User edit')
  assert.throws(() => writeChatFiles(files), /changed/)
  assert.equal(fs.existsSync(files[0].path), false)
  fs.writeFileSync(files[1].path, '<!-- aiplanner:begin -->')
  assert.throws(() => chatFiles(root), /Check/)
  fs.symlinkSync(files[1].path, files[0].path)
  assert.throws(() => chatFiles(root), /regular/)
})
test('Context selects a ready prerequisite, stops on an active run and isolates empty projects.', (t) => {
  const s = new Store(':memory:')
  const projectA = s.project(project(t), 'Shelf')
  const projectB = s.project(project(t), 'Other')
  t.after(() => s.dispose())
  const sprint = s.create(s.create(projectA, 'Phase'), 'Sprint')
  const first = s.create(sprint, 'First')
  const second = s.create(sprint, 'Second')
  const third = s.create(sprint, 'Third')
  dependencies(s, first, [second.id])
  const context = () => call(s, projectA.id, 'get_context', {})
  assert.equal(context().project.id, projectA.id)
  assert.equal(context().continuation.next.id, second.id)
  assert.equal(call(s, projectA.id, 'get_next_task', {}).id, second.id)
  start(s, second, 'App Server')
  assert.equal(context().continuation.next, null)
  assert.equal(context().continuation.active[0].id, second.id)
  assert.equal(call(s, projectA.id, 'get_next_task', {}).id, third.id)
  assert.deepEqual(call(s, projectB.id, 'get_context', {}).continuation, { active: [], next: null })
})

test('A new project starts with the plan and retains the language rules after setup.', (t) => {
  const root = project(t)
  const files = chatFiles(root)
  assert.deepEqual(
    files.map((f) => f.name),
    ['AGENTS.md', 'CLAUDE.md'],
  )
  writeChatFiles(files)
  for (const f of chatFiles(root)) {
    assert.equal(f.before, f.after)
    assert.match(f.before, /ASD-STE100/)
    assert.match(f.before, /preview_plan/)
    assert.match(f.before, /approval before apply_plan/)
    assert.match(f.before, /get_context before you inspect/)
  }
})

test('Check English project records while retaining exact test inputs and prior task data.', (t) => {
  const {
    validateRows,
    reviewResults,
    approvedSteps,
    taskEvidenceInstructions,
    scopeLines,
  } = require('../out/planScope')
  const { checkEnglish } = require('../out/english')
  const scope = require('./planFixture.cjs')
  const { report } = require('./reviewFixture.cjs')
  const criteria = [
    'A title query returns the matching book.',
    'The original records stay unchanged.',
  ]
  const task = { description: scopeLines(scope).join('\n'), criteria: criteria.join('|') }
  const localized = 'Görev başarıyla tamamlandı.'
  assert.throws(() => validateRows([{ ...scope, criteria, objective: localized }]), /STE-100/)
  assert.throws(() => validateRows([{ ...scope, criteria: [localized, criteria[1]] }]), /STE-100/)
  assert.throws(
    () => reviewResults(task, JSON.stringify({ ...report, constraints: localized })),
    /STE-100/,
  )
  assert.equal(approvedSteps({ ...task, criteria: localized + '|' + criteria[1] }).length, 3)
  assert.match(taskEvidenceInstructions(task), /For edgeCases, return exactly 1/)
  assert.doesNotThrow(() => checkEnglish('Enter `İzmir ışığı` in the search field.', 'input'))
  assert.throws(() => checkEnglish('Use the search field '.repeat(7), 'title'), /shorter/)
  const s = new Store(':memory:')
  t.after(() => s.dispose())
  const p = s.project(project(t), 'Okuma Rafı')
  for (const name of ['add_task_note', 'submit_memory', 'block_task']) {
    const fields =
      name === 'submit_memory'
        ? { run: 'test', kind: 'Decision', reason: 'Test reason', alternative: 'Another option' }
        : {}
    assert.throws(
      () => call(s, p.id, name, { id: 'missing', note: localized, ...fields }),
      /STE-100/,
    )
  }
  assert.throws(() => call(s, p.id, 'create_phase', { title: 'Yeni görevler' }), /STE-100/)
  assert.equal(s.list(p.id).length, 1)
})
