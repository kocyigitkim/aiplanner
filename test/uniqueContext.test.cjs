const test = require('node:test'),
  assert = require('node:assert/strict'),
  { selectContext } = require('../out/memoryContext'),
  { fitPlan } = require('../out/planInputs')
test('Only exact copies consume one slot', () => {
  const row = {
    id: 'r',
    state: 'Verified',
    task: 't',
    category: 'Task rules',
    summary: 'Keep the rule.',
    revision: 1,
    files: [],
    evidence: ['a', 'b'],
  }
  const rows = [row, { ...row }, row]
  const selected = selectContext(rows, 'rule', 't')
  assert.equal(selected.length, 1)
  assert.deepEqual(selected[0].evidence, ['a', 'b'])
  const different = selectContext(
    [...rows, { ...row, revision: 2 }, { ...row, id: 'other' }],
    'rule',
    't',
  )
  assert.equal(different.length, 3)
  const data = { lessons: rows, warnings: [], criteria: ['Keep the rule.'] }
  const result = fitPlan(data, 2000)
  assert.ok(Buffer.byteLength(result) < Buffer.byteLength(JSON.stringify(data)))
  assert.deepEqual(JSON.parse(result), { ...data, lessons: [row] })
})
