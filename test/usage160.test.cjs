const test = require('node:test'),
  assert = require('node:assert/strict')
const { sourceLimit, compactWork } = require('../out/workContext')
test('Keep mandatory data outside the source limit', () => {
  assert.equal(sourceLimit('Low', 1), 2048)
  assert.equal(sourceLimit('Medium', 3), 4096)
  assert.equal(sourceLimit('Low', 6), 8192)
  assert.equal(sourceLimit('Unknown', 1), 8192)
  const task = {
    description: 'x'.repeat(9000),
    criteria: 'Keep state',
    design: 'Strict',
    reviewInstructions: 'Wait for approval.',
    impact: { requirements: [], risk: 'High' },
  }
  const original = structuredClone(task)
  compactWork(task)
  assert.deepEqual(task, original)
})
