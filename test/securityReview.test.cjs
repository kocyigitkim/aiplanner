const test = require('node:test'),
  a = require('node:assert/strict'),
  { inspectSecurity, redact } = require('../out/securityReview')
test('PM-214 do not ignore or log a credential', () => {
  const sample = 'example-value-123',
    diff = '+++ b/src/a.ts\n@@ -1 +4 @@\n+const password = "' + sample + '"'
  const report = inspectSecurity(diff, ['src/a.ts'], {}, ['Sensitive data'])
  a.equal(report.ok, false)
  a.equal(report.findings[0].line, 4)
  a.match(report.review, /expiry/)
  a.equal((JSON.stringify(report) + redact(diff)).includes(sample), false)
  a.equal(inspectSecurity('', ['auth.ts']).ok, false)
  a.equal(inspectSecurity('', ['auth.ts'], { 'Access control': true }).ok, true)
})
