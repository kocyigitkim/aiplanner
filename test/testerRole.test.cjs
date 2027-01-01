const test = require('node:test'),
  a = require('node:assert/strict'),
  { spawnSync } = require('node:child_process'),
  { matrix, verifyMatrix, skipped } = require('../out/testerRole')
test('PM-213 verify an independent regression, a skip and an unstable retry', () => {
  const plan = matrix(['Return two'], ['test'], ['test/t.js'])
  function run(value, revision) {
    const x = spawnSync(process.execPath, [
      '-e',
      'require("node:assert/strict").equal(' + value + ',2)',
    ])
    return { revision, exit: x.status, name: 'test', skipped: false, ms: 1 }
  }
  const bad = run(1, 'base'),
    good = run(2, 'fix')
  a.equal(verifyMatrix(plan, 'base', [bad]).ok, false)
  a.equal(verifyMatrix(plan, 'fix', [bad]).ok, false)
  a.equal(verifyMatrix(plan, 'fix', [good]).ok, true)
  a.equal(verifyMatrix(plan, 'fix', [{ ...good, skipped: skipped('# skipped 1') }]).ok, false)
  a.equal(verifyMatrix(plan, 'fix', [{ ...bad, revision: 'fix' }, good]).ok, false)
})
