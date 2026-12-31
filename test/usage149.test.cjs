const test = require('node:test'),
  assert = require('node:assert/strict')
const { chatGuidance: g } = require('../out/chatGuidance')
test('Check the run before grouped reads', () =>
  assert.match(
    g,
    /Call start_task.*Check the run ID. Stop if absent. Group independent reads in the start script after success/,
  ))
