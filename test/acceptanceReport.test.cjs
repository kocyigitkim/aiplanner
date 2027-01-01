const test = require('node:test'),
  a = require('node:assert/strict'),
  { acceptance, explain } = require('../out/acceptanceReport')
test('PM-217 bind the report to one revision and keep both review reasons', () => {
  const checks = ['Tests', 'Independent review'].map((name) => ({
    name,
    revision: 'a',
    ok: true,
    reason: 'Passed',
  }))
  const check = (rev, rows) =>
    acceptance(
      rev,
      ['Keep data'],
      [{ revision: 'a', criterion: 1, result: 'Two records remained.' }],
      ['Tests'],
      rows,
    )
  const r = check('a', checks)
  a.equal(r.ok, true)
  a.match(explain('Fix', 'Preserve data', ['a.ts'], 'low', r).join(' '), /Revision · a/)
  a.equal(check('b', checks).ok, false)
  a.deepEqual(check('a', checks.slice(1)).reasons, ['Missing check: Tests'])
  const conflict = check('a', [...checks, { ...checks[1], ok: false, reason: 'Rejected' }])
  a.equal(conflict.ok, false)
  a.equal(conflict.reasons.length, 2)
})
