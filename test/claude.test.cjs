const { test } = require('node:test')
const assert = require('node:assert/strict')
const { planningArgs, claudePlan } = require('../out/claude')
test('Claude planning disables tools and skips cancelled requests', async () => {
  assert.equal(planningArgs[planningArgs.indexOf('--tools') + 1], '')
  assert.ok(planningArgs.includes('--strict-mcp-config'))
  assert.equal(
    await claudePlan('missing', process.cwd(), 'private', { isCancellationRequested: true }),
    '',
  )
})
