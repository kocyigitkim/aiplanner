const test = require('node:test'),
  a = require('node:assert/strict'),
  { readability } = require('../out/readabilityReview')
test('PM-215 retain guards and accept useful tests', () => {
  const report = readability('+++ b/src/api.ts\n@@ -4,2 +4 @@\n-validate(input)\n return input')
  a.equal(report.ok, false)
  a.equal(report.reports[0].findings[0].line, 4)
  const tests = readability(
    '+++ b/test/test.ts\n@@ -0,0 +1,2 @@\n+assert(valid(1))\n+assert(!valid(null))',
    false,
  )
  a.equal(tests.ok, true)
  a.equal(tests.reports[0].delta, null)
  a.deepEqual(tests.reports[0].findings, [])
})
