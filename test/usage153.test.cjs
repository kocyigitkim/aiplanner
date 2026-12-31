const test = require('node:test'),
  assert = require('node:assert/strict')
const { transferInstructions: f } = require('../out/workContext')
test('Keep ownership rules for active or unknown states', () => {
  const rule = 'Check ownership.'
  assert.equal(f({ status: 'pending' }, rule), '')
  for (const t of [
    { status: 'running' },
    { status: 'pending', activeRun: 'r' },
    { status: 'unknown' },
  ])
    assert.equal(f(t, rule), rule)
})
