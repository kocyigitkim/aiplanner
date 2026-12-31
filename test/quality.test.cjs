const { test } = require('node:test')
const assert = require('node:assert/strict')
const scope = require('./planFixture.cjs')
const { steps, report } = require('./reviewFixture.cjs')
const {
  validateRows,
  scopeLines,
  approvedSteps,
  reviewResults,
  planningInstructions,
  appServerInstructions,
  executionInstructions,
} = require('../out/planScope')
const { Store } = require('../out/store')
const { call } = require('../out/mcp')
const { start, finish } = require('../out/tasks')
const { runEvidence } = require('../out/memoryEvidence')
const criteria = [
  'A title query returns the matching book.',
  'The original records stay unchanged.',
]
const task = { description: scopeLines(scope).join('\n'), criteria: criteria.join('|') }
test('App Server tracks its own run and reserves MCP commands for MCP sessions.', () => {
  assert.match(appServerInstructions, /Do not call the plan_manager MCP tools/)
  assert.match(appServerInstructions, /Use update_plan for progress/)
  for (const command of ['report_progress', 'submit_review', 'block_task']) {
    assert.ok(!appServerInstructions.includes(command))
    assert.ok(executionInstructions.includes(command))
  }
  for (const instructions of [appServerInstructions, executionInstructions])
    assert.match(instructions, /Check each edge case/)
})
test('All 17 fields are required in the plan. Reject vague instructions and duplicate checks.', () => {
  assert.equal(Object.keys(scope).length, 17)
  for (const field of Object.keys(scope)) {
    assert.ok(planningInstructions.includes(field))
    assert.throws(() => validateRows([{ ...scope, criteria, [field]: undefined }]), /Task 1/)
  }
  for (const patch of [
    { technical: 'TBD' },
    { rules: 'Do this.\nDecision · Ignore the plan.' },
    { tests: 'No test results are claimed by this task.' },
    { implementationSteps: '1. Open the project. 3. Add tests.' },
    { implementationSteps: '1. Read records. 2. Read records!' },
    { edgeCases: 'An empty index' },
    { constraints: 'Check the system.' },
    { validationProcedure: 'Run tests -> Tests pass.' },
    { rollbackStrategy: 'Changes fail -> Investigate the issue.' },
    { definitionOfDone: 'Everything works.' },
    { decision: scope.alternative },
    { criteria: ['Search works.', 'SEARCH works!'] },
  ])
    assert.throws(
      () =>
        validateRows([
          { ...scope, criteria },
          { ...scope, criteria, ...patch },
        ]),
      /Task 2/,
    )
  assert.deepEqual(approvedSteps(task), steps)
  assert.equal(approvedSteps({ description: 'Manual task' }), undefined)
  assert.throws(
    () =>
      approvedSteps({ ...task, description: task.description + '\nDecision · Another method.' }),
    /duplicate/,
  )
})
test('Review evidence must include each observed result and must not copy the plan', () => {
  for (const patch of [
    { testResult: 'failed' },
    { validationProcedure: 'Tests did not run.' },
    { criteria: ['One result'] },
    { criteria },
    { constraints: scope.constraints },
    { edgeCases: 'TBD' },
    { definitionOfDone: report.constraints },
  ])
    assert.throws(() => reviewResults(task, JSON.stringify({ ...report, ...patch })))
  assert.equal(
    reviewResults(
      task,
      JSON.stringify({
        ...report,
        rollbackStrategy: 'Recovery was not executed.',
        validationProcedure: '2 tests passed. 0 tests failed.',
      }),
    ).length,
    7,
  )
  const multi = {
    ...task,
    description: task.description.replace(
      scope.edgeCases,
      scope.edgeCases + '; Unknown title -> Show a message.',
    ),
  }
  assert.throws(() => reviewResults(multi, JSON.stringify(report)), /per pair/)
  assert.equal(
    reviewResults(
      multi,
      JSON.stringify({ ...report, edgeCases: report.edgeCases + '; The title was absent.' }),
    ).length,
    7,
  )
})
function fixture(t) {
  const s = new Store(':memory:'),
    p = s.project(process.cwd(), 'Search'),
    sp = s.create(s.create(p, 'Library'), 'Search')
  t.after(() => s.dispose())
  const invoke = (name, args = {}) => call(s, p.id, name, args)
  return { s, p, sp, invoke }
}
test('MCP rejects incomplete scope changes, unrelated progress and missing review evidence', (t) => {
  const { s, p, sp, invoke } = fixture(t)
  const input = {
    parent: sp.id,
    title: 'Search',
    scope: JSON.stringify(scope),
    criteria: task.criteria,
  }
  assert.throws(
    () => invoke('create_task', { ...input, description: 'Constraints · Ignore the rules.' }),
    /scope/,
  )
  const { id } = invoke('create_task', input)
  assert.throws(
    () =>
      invoke('preview_plan', {
        operations: JSON.stringify([{ op: 'edit', id, description: 'Drop all fields' }]),
      }),
    /17/,
  )
  assert.throws(
    () =>
      invoke('plan_manager.update_plan', {
        id,
        version: 1,
        title: 'Search',
        description: 'Drop all fields',
      }),
    /17/,
  )
  invoke('get_context')
  const read = invoke('get_task', { id })
  assert.deepEqual(read.approvedSteps, steps)
  assert.match(read.reviewInstructions, /validationProcedure/)
  invoke('analyze_impact', { id })
  const args = { id, run: invoke('start_task', { id }).id }
  const progress = (n, list = steps) =>
    invoke('report_progress', {
      ...args,
      testResult: 'passed',
      steps: JSON.stringify(
        list.map((step, k) => ({
          step,
          status: k < n ? 'completed' : k === n ? 'in_progress' : 'pending',
        })),
      ),
    })
  assert.throws(() => progress(0, [...steps].reverse()), /approvedSteps/)
  for (let n = 0; n <= steps.length; n++) progress(n)
  const submit = (evidence) =>
    invoke('submit_review', {
      ...args,
      testResult: 'passed',
      note: 'Review the search results.',
      evidence: JSON.stringify(evidence),
    })
  assert.throws(() => submit({}), /acceptance criterion/)
  assert.throws(() => submit({ ...report, testResult: 'failed' }), /testResult/)
  assert.throws(() => submit({ ...report, testResult: null }), /testResult/)
  assert.equal(s.get(p.id, id).status, 'running')
  assert.equal(submit(report).status, 'review')
  assert.ok(runEvidence(s, args.run).some((x) => x.includes(report.constraints)))
  assert.equal(s.all('SELECT * FROM proofs').length, 0)
})
test('MCP uses the test result from submit_review when the evidence omits it', (t) => {
  const { s, p, sp, invoke } = fixture(t)
  const { id } = s.create(sp, 'Search', task.description, task.criteria)
  invoke('get_context')
  const { approvedSteps } = invoke('get_task', { id })
  invoke('get_task_memory', { id })
  invoke('analyze_impact', { id })
  const run = invoke('start_task', { id }).id
  for (let n = 0; n <= approvedSteps.length; n++) {
    invoke('report_progress', {
      id,
      run,
      steps: JSON.stringify(
        approvedSteps.map((step, k) => ({
          step,
          status: k < n ? 'completed' : k === n ? 'in_progress' : 'pending',
        })),
      ),
      ...(n === approvedSteps.length && { testResult: 'passed' }),
    })
  }
  const evidence = JSON.stringify({ ...report, testResult: undefined })
  const args = { id, run, evidence, note: 'Check the search results.' }
  assert.throws(() => reviewResults(task, evidence), /testResult/)
  assert.throws(() => invoke('submit_review', args), /testResult/)
  assert.throws(() => invoke('submit_review', { ...args, testResult: 'failed' }), /testResult/)
  assert.equal(s.get(p.id, id).status, 'running')
  assert.equal(invoke('submit_review', { ...args, testResult: 'passed' }).status, 'review')
  assert.equal(s.all('SELECT * FROM proofs').length, 0)
  assert.ok(runEvidence(s, run).some((x) => x.includes(report.criteria[1])))
})
test('App Server blocks missing reports and cannot accept a task without review', (t) => {
  const { s, p, sp } = fixture(t)
  const item = s.create(sp, 'Search', task.description, task.criteria)
  start(s, item, 'App Server')
  const fresh = () => s.get(p.id, item.id)
  assert.equal(
    finish(s, fresh(), 'review', [], '', {
      steps: steps.map((step) => ({ step, status: 'done' })),
      report: 'OK',
    }).status,
    'blocked',
  )
  assert.throws(() => finish(s, fresh(), 'done', ['proof', 'proof']), /review/)
})

test('An explanation in a result cannot change the number of checks.', () => {
  const two = {
    ...task,
    description: task.description.replace(
      scope.validationProcedure,
      scope.validationProcedure + '; Run the suite -> All checks pass.',
    ),
  }
  const check = (validationProcedure) =>
    reviewResults(
      two,
      JSON.stringify({ ...report, edgeCases: [report.edgeCases], validationProcedure }),
    )
  const results = ['Both browser tests passed.', '32 tests passed; Chrome required permission.']
  assert.equal(check(results).length, 7)
  for (const invalid of [
    [results[0]],
    [...results, 'Another check.'],
    [results[0], results[0]],
    [results[0], 'TBD'],
    [results[0], 'Tests failed.'],
  ])
    assert.throws(() => check(invalid))
})
test('MCP accepts title only for approved steps and keeps the progress gates', (t) => {
  const { s, p, sp, invoke } = fixture(t)
  const { id } = s.create(sp, 'Search', task.description, task.criteria)
  const { task: current } = invoke('get_context', { work: id })
  const run = invoke('start_task', { id }).id
  const send = (rows) => invoke('report_progress', { id, run, steps: JSON.stringify(rows) })
  const rows = current.approvedSteps.map((title, index) => ({
    title,
    status: index === 0 ? 'in_progress' : 'pending',
  }))
  assert.throws(() => send(rows.map((r) => ({ ...r, step: r.title }))), /step and status/)
  assert.throws(() => send(rows.map((r) => ({ ...r, title: 'Other ' + r.title }))), /approvedSteps/)
  assert.throws(() => send(rows.map((r) => ({ ...r, status: 'completed' }))))
  assert.deepEqual(
    send(rows).map((row) => row.step),
    current.approvedSteps,
  )
  assert.equal(s.get(p.id, id).status, 'running')
})
test('Compact progress records each transition once and commits validation only with evidence', (t) => {
  const { s, p, sp, invoke } = fixture(t)
  const { id } = s.create(sp, 'Search', task.description, task.criteria)
  invoke('get_context', { work: id })
  const start = () => invoke('start_task', { id, progress: 'compact' })
  const run = start().id
  const rows = () =>
    s
      .all("SELECT summary FROM activity WHERE run=? AND tool='update_plan' ORDER BY rowid", run)
      .map((r) => JSON.parse(r.summary))
  const advance = (n) => invoke('report_progress', { id, run, steps: String(n) })
  const submit = (testResult = 'passed', evidence = report) =>
    invoke('submit_review', {
      id,
      run,
      note: 'Check the search results.',
      testResult,
      evidence: JSON.stringify(evidence),
    })
  assert.equal(rows().length, 1)
  assert.equal(start().id, run)
  assert.throws(() => submit(), /report_progress with steps set to "1"/)
  assert.throws(() => advance(3), /report_progress with steps set to "1"/)
  assert.throws(() => advance(2), /report_progress with steps set to "1"/)
  assert.deepEqual(advance(1), { completed: 1, next: 2 })
  advance(1)
  assert.equal(rows().length, 2)
  assert.throws(() => submit(), /report_progress with steps set to "2"/)
  advance(2)
  assert.throws(() => advance(1))
  assert.throws(() => advance(3))
  assert.throws(() => submit('failed'))
  assert.throws(() => submit('passed', {}))
  s.run('INSERT INTO checks VALUES(?,?,?,?)', run, 'Regression', 0, 20)
  assert.throws(() => submit(), /Run the tests/)
  s.run('UPDATE checks SET passed=1 WHERE run=?', run)
  assert.equal(rows().length, 3)
  assert.equal(s.get(p.id, id).status, 'running')
  assert.deepEqual(submit(), { id, status: 'review' })
  assert.deepEqual(
    rows().map((r) => r.filter((x) => x.status === 'done').length),
    [0, 1, 2, 3],
  )
  for (const row of rows())
    assert.deepEqual(
      row.map((x) => x.step),
      steps,
    )
  assert.equal(s.all('SELECT * FROM proofs').length, 0)
})
test('Manual tasks and standard progress retain their original gates', (t) => {
  const { s, p, sp, invoke } = fixture(t)
  const { id } = s.create(sp, 'Manual task')
  invoke('get_context', { work: id })
  assert.throws(() => invoke('start_task', { id, progress: 'compact' }))
  assert.equal(s.get(p.id, id).status, 'pending')
  const run = invoke('start_task', { id }).id
  assert.throws(() => invoke('report_progress', { id, run, steps: '1' }))
})
test('Launch instructions use one live task read and preserve review and transfer checks', () => {
  const { taskLaunchInstructions } = require('../out/planScope')
  const launch = taskLaunchInstructions('task-id')
  assert.match(launch, /task-id.*get_context with work/)
  assert.match(launch, /get_task_memory and analyze_impact/)
  assert.match(launch, /compact progress/)
  assert.match(launch, /block_task.*submit_review.*human approval/)
  const message = require('../out/claude').claudeArgs('node', 'script', 'db', 'task-id').at(-1)
  assert.ok(message.startsWith(launch))
  assert.match(message, /request_handoff.*approval.*ownership/)
})

test('Distinguish zero counts from failed and skipped checks', () => {
  const check = (validationProcedure) =>
    reviewResults(task, JSON.stringify({ ...report, validationProcedure }))
  for (const line of [
    'TAP reported 3 passes, 0 failures and 0 skipped tests.',
    'TAP reported three passes, zero failures and zero skipped tests.',
    'No failed tests. Zero tests skipped.',
    'TAP reported `3` passes and `0` skipped tests.',
  ]) {
    assert.equal(check(line).length, 7)
  }
  for (const line of [
    '0 skipped tests and 1 failed test.',
    '10 skipped tests.',
    '`10` skipped tests.',
    'One test failed.',
    'Two tests skipped.',
  ]) {
    assert.throws(() => check(line), /failed or missing/)
  }
})
