const test = require('node:test'),
  assert = require('node:assert/strict')
const { chatGuidance: g } = require('../out/chatGuidance')
test('Check success before the progress call', () => {
  assert.match(g, /report each edit in the same call only after success. Stop on error/)
  assert.match(g, /Otherwise use separate calls/)
})

test('Require progress confirmation before validation', () => {
  assert.match(g, /Confirm each report_progress result before tests.*submit_review/)
})
