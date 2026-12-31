const test = require('node:test'),
  assert = require('node:assert/strict')
const { compactWork } = require('../out/workContext')
test('Keep unique requirements and the complete scope', () => {
  const description = Array.from({ length: 17 }, (_, i) => 'Field ' + i).join('\n')
  const task = {
    description,
    criteria: 'One|Two',
    design: 'Strict',
    impact: {
      requirements: [
        'Requirements · ' + description,
        'Acceptance criteria · One|Two',
        'Acceptance criteria · One|Three',
      ],
    },
  }
  compactWork(task)
  assert.deepEqual(task.impact.requirements, ['Acceptance criteria · One|Three'])
  assert.equal(task.description, description)
  assert.equal(task.criteria, 'One|Two')
})
