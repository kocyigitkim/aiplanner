const test = require('node:test'),
  assert = require('node:assert/strict')
const { compactWork } = require('../out/workContext')
test('Keep shared language and distinct limits', () => {
  const data = {
    language: 'Write in English.',
    task: {
      description: 'X',
      criteria: 'Y',
      executionInstructions: 'Write in English. Check scope.',
      design: 'Strict\nKeep labels.',
      impact: {
        requirements: ['Design limits · Keep labels.', 'Design limits · Keep labels and colors.'],
      },
    },
  }
  compactWork(data.task, data.language)
  assert.equal(JSON.stringify(data).split(data.language).length, 2)
  assert.deepEqual(data.task.impact.requirements, ['Design limits · Keep labels and colors.'])
  assert.equal(data.task.executionInstructions, 'Check scope.')
})

test('Remove only complete duplicate lines in a design block', () => {
  const rules = 'Strict\nDesign system revision · abc\n{"version":1}'
  const distinct = ['Design limits · Strict\nDesign system revision · ab', 'Design skills · UI']
  const task = {
    description: 'X',
    criteria: 'Y',
    design: 'Apply limits.\n' + rules,
    impact: { requirements: ['Design limits · ' + rules, ...distinct] },
  }
  compactWork(task)
  assert.deepEqual(task.impact.requirements, distinct)
  assert.ok(task.design.endsWith(rules))
})
