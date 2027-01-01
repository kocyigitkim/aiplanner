const test = require('node:test'),
  a = require('node:assert/strict'),
  { inspectFiles, newDependencies } = require('../out/filePolicy')
test('PM-216 preserve user files and keep the approved file set', () => {
  const paths = ['migrations/a.sql', 'tests/a.test.ts', 'package-lock.json']
  const plan = paths.map((path) => ({
    path,
    reason: 'Install the verified schema and tests.',
    owner: 'team',
    existing: false,
  }))
  a.equal(inspectFiles(paths, plan).ok, true)
  a.equal(inspectFiles([...paths, 'debug.dump'], plan).ok, false)
  const user = ['private.txt']
  a.equal(inspectFiles(user, plan, user).ok, false)
  a.deepEqual(user, ['private.txt'])
  a.deepEqual(newDependencies('{}', '{"dependencies":{"new":"1"}}'), ['new'])
})
