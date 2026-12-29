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
