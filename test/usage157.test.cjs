const test = require('node:test'),
  assert = require('node:assert/strict')
const { retain } = require('../out/testEvidence')
test('Retain failures and count successful tests', () => {
  const log =
    'TAP version 13\nok 1 - filter\n1..1\n# tests 1\n# suites 0\n# pass 1\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n# duration_ms 3.4\n'
  const result = retain({}, 'r', log, '0')
  assert.equal(result.passed, 1)
  assert.equal(result.durationMs, 3.4)
  assert.equal(result.evidenceId.length, 64)
  assert.ok(!result.log)
  for (const [v, code] of [
    [log, '1'],
    [log.slice(0, -5), '0'],
    [log.replace('pass 1', 'pass 2'), '0'],
    [log.replace('ok 1', 'not ok 1'), '0'],
  ])
    assert.equal(retain({}, 'r', v, code).log, v)
})

test('Keep the full log if the TAP plan does not match the results', () => {
  const log =
    'TAP version 13\nok 1 - check\n1..1\n# tests 1\n# suites 0\n# pass 1\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n# duration_ms 4\n'
  for (const plan of ['1..2\n', '', '1..1\n1..1\n']) {
    const raw = log.replace('1..1\n', plan)
    assert.equal(retain({}, 'r', raw, '0').log, raw)
  }
  assert.equal(retain({}, 'r', log.replaceAll('\n', '\r\n'), '0').passed, 1)
})
